import os
import secrets

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

os.environ.setdefault("SESSION_SECRET", secrets.token_urlsafe(32))

from backend.app.database import engine  # noqa: E402
from backend.app.main import app  # noqa: E402
from backend.app.models import (  # noqa: E402
    Business,
    BusinessStore,
    StoreMembership,
    StoreState,
    User,
)
from backend.app.security import _rate_buckets, _revoked_tokens  # noqa: E402

PHONE_OWNER = "+2348095551122"
PHONE_OTHER = "+2348095553344"


def _cleanup_users() -> None:
    _rate_buckets.clear()
    _revoked_tokens.clear()
    with Session(bind=engine) as session:
        for phone in (PHONE_OWNER, PHONE_OTHER):
            user = session.scalar(select(User).where(User.phone == phone))
            if user:
                session.execute(
                    delete(StoreMembership).where(
                        (StoreMembership.owner_user_id == user.id)
                        | (StoreMembership.member_user_id == user.id)
                    )
                )
                session.execute(delete(BusinessStore).where(BusinessStore.user_id == user.id))
                session.execute(delete(StoreState).where(StoreState.user_id == user.id))
                session.execute(delete(Business).where(Business.user_id == user.id))
                session.execute(delete(User).where(User.id == user.id))
        session.commit()


def _register(client: TestClient, phone: str, first: str) -> dict:
    resp = client.post(
        "/api/auth/register",
        json={
            "phone": phone,
            "firstName": first,
            "lastName": "Merchant",
            "otherName": "",
            "pin": "2468",
            "securityQuestion": "What is your mother's first name?",
            "securityAnswer": "Ngozi",
            "preferredLanguage": "en",
        },
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


@pytest.fixture()
def two_businesses():
    _cleanup_users()
    with TestClient(app) as owner_client, TestClient(app) as other_client:
        owner = _register(owner_client, PHONE_OWNER, "Chika")
        other = _register(other_client, PHONE_OTHER, "Sani")
        yield owner_client, other_client, owner, other
    _cleanup_users()


def test_default_store_idempotency_legacy_backfill_and_branch_isolation(two_businesses):
    owner_client, other_client, owner, other = two_businesses
    owner_headers = {
        "Authorization": f"Bearer {owner['accessToken']}",
        "X-CSRF-Token": owner["csrfToken"],
    }
    other_headers = {
        "Authorization": f"Bearer {other['accessToken']}",
        "X-CSRF-Token": other["csrfToken"],
    }

    # Seed a legacy untagged sale directly in StoreState (simulating pre-Phase-5 user)
    with Session(bind=engine) as session:
        state = session.get(StoreState, owner["profile"]["uid"])
        assert state is not None
        state.data = {
            "products": [{"id": "legacy-p1", "name": "Rice", "stock": 10}],
            "sales": [{"id": "legacy-s1", "itemName": "Rice", "total": 75000}],
            "expenses": [],
            "debts": [],
            "customers": [{"id": "c1", "name": "Amina", "phone": "0801"}],
            "invoices": [],
        }
        session.commit()

    # Listing stores twice is idempotent and backfills legacy records
    list1 = owner_client.get("/api/stores", headers=owner_headers)
    assert list1.status_code == 200, list1.text
    default_id = list1.json()["defaultStoreId"]
    assert len(list1.json()["stores"]) == 1

    list2 = owner_client.get("/api/stores", headers=owner_headers)
    assert len(list2.json()["stores"]) == 1
    assert list2.json()["defaultStoreId"] == default_id

    # Verify legacy sale got tagged with default_id without losing its ID or total
    scoped_main = owner_client.get(f"/api/stores/{default_id}/data", headers=owner_headers)
    assert scoped_main.status_code == 200
    assert scoped_main.json()["data"]["sales"][0]["id"] == "legacy-s1"
    assert scoped_main.json()["data"]["sales"][0]["storeId"] == default_id

    # Create a second branch store
    created = owner_client.post(
        "/api/stores",
        headers=owner_headers,
        json={"name": "Ikeja Branch", "code": "IKEJA", "address": "Computer Village"},
    )
    assert created.status_code == 200, created.text
    ikeja_id = created.json()["store"]["id"]

    # Sync records belonging to Main and Ikeja
    sync_resp = owner_client.put(
        "/api/store",
        headers=owner_headers,
        json={
            "version": 0,
            "data": {
                "products": [
                    {"id": "legacy-p1", "name": "Rice", "stock": 10, "storeId": default_id},
                    {"id": "ikeja-p1", "name": "Oil", "stock": 25, "storeId": ikeja_id},
                ],
                "sales": [
                    {"id": "legacy-s1", "itemName": "Rice", "total": 75000, "storeId": default_id},
                    {"id": "ikeja-s1", "itemName": "Oil", "total": 42000, "storeId": ikeja_id},
                ],
                "expenses": [],
                "debts": [],
                "customers": [{"id": "c1", "name": "Amina", "phone": "0801"}],
                "invoices": [],
            },
        },
    )
    assert sync_resp.status_code == 200, sync_resp.text

    # Store-scoped endpoint isolates Ikeja from Main while keeping shared customers
    ikeja_data = owner_client.get(f"/api/stores/{ikeja_id}/data", headers=owner_headers).json()["data"]
    assert [p["id"] for p in ikeja_data["products"]] == ["ikeja-p1"]
    assert [s["id"] for s in ikeja_data["sales"]] == ["ikeja-s1"]
    assert [c["id"] for c in ikeja_data["customers"]] == ["c1"]

    # Deactivating Ikeja retains historical records; cannot deactivate last remaining active store
    deact = owner_client.put(
        f"/api/stores/{ikeja_id}",
        headers=owner_headers,
        json={"isActive": False},
    )
    assert deact.status_code == 200
    assert deact.json()["store"]["isActive"] is False
    assert (
        len(owner_client.get(f"/api/stores/{ikeja_id}/data", headers=owner_headers).json()["data"]["sales"])
        == 1
    )
    assert (
        owner_client.put(
            f"/api/stores/{default_id}",
            headers=owner_headers,
            json={"isActive": False},
        ).status_code
        == 400
    )

    # Cross-business isolation: Other business cannot read, edit, or sync into owner's storeId
    assert other_client.get(f"/api/stores/{ikeja_id}/data", headers=other_headers).status_code == 403
    assert (
        other_client.put(
            f"/api/stores/{ikeja_id}",
            headers=other_headers,
            json={"name": "Hijacked"},
        ).status_code
        == 403
    )
    tampered_sync = other_client.put(
        "/api/store",
        headers=other_headers,
        json={
            "version": 0,
            "data": {
                "products": [{"id": "bad-p", "name": "X", "storeId": ikeja_id}],
                "sales": [],
                "expenses": [],
                "debts": [],
                "customers": [],
                "invoices": [],
            },
        },
    )
    assert tampered_sync.status_code == 403


def test_store_manager_membership_and_revocation(two_businesses):
    owner_client, other_client, owner, other = two_businesses
    owner_headers = {
        "Authorization": f"Bearer {owner['accessToken']}",
        "X-CSRF-Token": owner["csrfToken"],
    }
    other_headers = {
        "Authorization": f"Bearer {other['accessToken']}",
        "X-CSRF-Token": other["csrfToken"],
    }

    store_id = owner_client.get("/api/stores", headers=owner_headers).json()["defaultStoreId"]

    # Assign other user as manager of owner's store
    add_member = owner_client.post(
        f"/api/stores/{store_id}/members",
        headers=owner_headers,
        json={"identifier": other["profile"]["ojaTag"], "permissions": {"sales": True}},
    )
    assert add_member.status_code == 200, add_member.text
    member_id = add_member.json()["member"]["id"]

    # Manager can view assigned store data, but CANNOT edit store settings (owner-only)
    assert other_client.get(f"/api/stores/{store_id}/data", headers=other_headers).status_code == 200
    assert (
        other_client.put(
            f"/api/stores/{store_id}",
            headers=other_headers,
            json={"name": "Manager Rename"},
        ).status_code
        == 403
    )

    # Revoke manager access -> immediately loses access
    revoke = owner_client.delete(
        f"/api/stores/{store_id}/members/{member_id}",
        headers=owner_headers,
    )
    assert revoke.status_code == 200
    assert other_client.get(f"/api/stores/{store_id}/data", headers=other_headers).status_code == 403
