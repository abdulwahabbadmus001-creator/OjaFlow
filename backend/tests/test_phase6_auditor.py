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
    AccessAuditLog,
    AuditorAccessGrant,
    Business,
    BusinessStore,
    StoreMembership,
    StoreState,
    User,
)
from backend.app.security import _rate_buckets, _revoked_tokens  # noqa: E402

PHONE_OWNER = "+2348096661111"
PHONE_AUDITOR = "+2348096662222"
PHONE_OUTSIDER = "+2348096663333"


def _cleanup() -> None:
    _rate_buckets.clear()
    _revoked_tokens.clear()
    with Session(bind=engine) as session:
        for phone in (PHONE_OWNER, PHONE_AUDITOR, PHONE_OUTSIDER):
            user = session.scalar(select(User).where(User.phone == phone))
            if user:
                session.execute(
                    delete(AccessAuditLog).where(
                        (AccessAuditLog.owner_user_id == user.id)
                        | (AccessAuditLog.actor_user_id == user.id)
                    )
                )
                session.execute(
                    delete(AuditorAccessGrant).where(
                        (AuditorAccessGrant.owner_user_id == user.id)
                        | (AuditorAccessGrant.auditor_user_id == user.id)
                    )
                )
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
            "lastName": "Tester",
            "otherName": "",
            "pin": "2468",
            "securityQuestion": "What is your mother's first name?",
            "securityAnswer": "Grace",
            "preferredLanguage": "en",
        },
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


def _headers(auth_data: dict) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {auth_data['accessToken']}",
        "X-CSRF-Token": auth_data["csrfToken"],
    }


@pytest.fixture()
def audit_actors():
    _cleanup()
    with TestClient(app) as c_owner, TestClient(app) as c_auditor, TestClient(app) as c_outsider:
        owner = _register(c_owner, PHONE_OWNER, "Owner")
        auditor = _register(c_auditor, PHONE_AUDITOR, "Auditor")
        outsider = _register(c_outsider, PHONE_OUTSIDER, "Outsider")
        yield (c_owner, owner), (c_auditor, auditor), (c_outsider, outsider)
    _cleanup()


def test_auditor_end_to_end_scope_readonly_exports_revocation_and_audit_log(audit_actors):
    (c_owner, owner), (c_auditor, auditor), (c_outsider, outsider) = audit_actors
    h_owner = _headers(owner)
    h_auditor = _headers(auditor)
    h_outsider = _headers(outsider)

    # Owner gets default Store A and creates Store B
    store_a = c_owner.get("/api/stores", headers=h_owner).json()["defaultStoreId"]
    store_b = c_owner.post(
        "/api/stores",
        headers=h_owner,
        json={"name": "Branch B", "code": "BRB"},
    ).json()["store"]["id"]

    # Seed distinct records in Store A and Store B
    put_res = c_owner.put(
        "/api/store",
        headers=h_owner,
        json={
            "version": 0,
            "data": {
                "products": [
                    {"id": "pa", "name": "Rice A", "stock": 10, "costPrice": 50000, "sellingPrice": 70000, "storeId": store_a},
                    {"id": "pb", "name": "Oil B", "stock": 5, "costPrice": 3000, "sellingPrice": 4500, "storeId": store_b},
                ],
                "sales": [
                    {"id": "sa", "itemName": "Rice A", "quantity": 1, "unitPrice": 70000, "total": 70000, "paymentMethod": "Cash", "storeId": store_a, "createdAt": "2026-12-02"},
                    {"id": "sb", "itemName": "Oil B", "quantity": 1, "unitPrice": 4500, "total": 4500, "paymentMethod": "Cash", "storeId": store_b, "createdAt": "2026-12-02"},
                ],
                "expenses": [
                    {"id": "ea", "category": "Transport", "description": "Van A", "amount": 2000, "storeId": store_a, "createdAt": "2026-12-02"},
                    {"id": "eb", "category": "Rent", "description": "Rent B", "amount": 15000, "storeId": store_b, "createdAt": "2026-12-02"},
                ],
                "debts": [],
                "customers": [],
                "invoices": [],
            },
        },
    )
    assert put_res.status_code == 200, put_res.text

    # 1. Owner invites auditor scoped strictly to Store A with exports OFF
    inv = c_owner.post(
        "/api/auditors/grants",
        headers=h_owner,
        json={
            "identifier": auditor["profile"]["ojaTag"],
            "scopeType": "stores",
            "storeIds": [store_a],
            "allowExports": False,
        },
    )
    assert inv.status_code == 200, inv.text
    grant_id = inv.json()["grant"]["id"]
    assert inv.json()["grant"]["status"] == "pending"

    # Cannot read before accepting invitation
    assert c_auditor.get(f"/api/auditors/workspace/{grant_id}", headers=h_auditor).status_code == 403

    # 2. Auditor accepts invitation
    assert c_auditor.post(f"/api/auditors/my-access/{grant_id}/accept", headers=h_auditor).status_code == 200

    # 3. Auditor reads Store A records only; Store B is NOT leaked and explicitly blocked
    ws_a = c_auditor.get(f"/api/auditors/workspace/{grant_id}", headers=h_auditor)
    assert ws_a.status_code == 200, ws_a.text
    body_a = ws_a.json()
    assert body_a["readOnly"] is True
    assert [s["id"] for s in body_a["data"]["sales"]] == ["sa"]
    assert [p["id"] for p in body_a["data"]["products"]] == ["pa"]
    assert [e["id"] for e in body_a["data"]["expenses"]] == ["ea"]
    assert (
        c_auditor.get(
            f"/api/auditors/workspace/{grant_id}?storeId={store_b}",
            headers=h_auditor,
        ).status_code
        == 403
    )

    # 4. Outsider cannot access the grant
    assert c_outsider.get(f"/api/auditors/workspace/{grant_id}", headers=h_outsider).status_code == 403

    # 5. Strict read-only enforcement: workspace mutations, store sync injection, and owner ops return 403
    assert c_auditor.post(f"/api/auditors/workspace/{grant_id}", headers=h_auditor, json={}).status_code == 403
    assert c_auditor.put(f"/api/auditors/workspace/{grant_id}", headers=h_auditor, json={}).status_code == 403
    assert c_auditor.delete(f"/api/auditors/workspace/{grant_id}", headers=h_auditor).status_code == 403
    assert (
        c_auditor.put(
            "/api/store",
            headers=h_auditor,
            json={
                "version": 0,
                "data": {
                    "products": [],
                    "sales": [{"id": "fake-s", "itemName": "Hack", "total": 1, "storeId": store_a}],
                    "expenses": [],
                    "debts": [],
                    "customers": [],
                    "invoices": [],
                },
            },
        ).status_code
        == 403
    )
    assert c_auditor.put(f"/api/stores/{store_a}", headers=h_auditor, json={"name": "Pwned"}).status_code == 403
    assert (
        c_auditor.put(
            f"/api/auditors/grants/{grant_id}",
            headers=h_auditor,
            json={"scopeType": "business"},
        ).status_code
        == 403
    )

    # 6. Export permission boundary: blocked until explicitly enabled, and strictly scoped
    assert c_auditor.get(f"/api/auditors/workspace/{grant_id}/export?format=json", headers=h_auditor).status_code == 403

    upd = c_owner.put(
        f"/api/auditors/grants/{grant_id}",
        headers=h_owner,
        json={"allowExports": True},
    )
    assert upd.status_code == 200
    exp_json = c_auditor.get(f"/api/auditors/workspace/{grant_id}/export?format=json", headers=h_auditor)
    assert exp_json.status_code == 200
    assert [s["id"] for s in exp_json.json()["data"]["sales"]] == ["sa"]
    exp_csv = c_auditor.get(f"/api/auditors/workspace/{grant_id}/export?format=csv", headers=h_auditor)
    assert exp_csv.status_code == 200
    assert "Rice A" in exp_csv.text
    assert "Oil B" not in exp_csv.text

    # 7. Scope change takes effect immediately (switch to Store B only -> Store A blocked)
    assert (
        c_owner.put(
            f"/api/auditors/grants/{grant_id}",
            headers=h_owner,
            json={"scopeType": "stores", "storeIds": [store_b]},
        ).status_code
        == 200
    )
    assert c_auditor.get(f"/api/auditors/workspace/{grant_id}?storeId={store_a}", headers=h_auditor).status_code == 403
    ws_b = c_auditor.get(f"/api/auditors/workspace/{grant_id}", headers=h_auditor)
    assert ws_b.status_code == 200
    assert [s["id"] for s in ws_b.json()["data"]["sales"]] == ["sb"]

    # Explicit business-wide access grants both Store A and Store B
    assert (
        c_owner.put(
            f"/api/auditors/grants/{grant_id}",
            headers=h_owner,
            json={"scopeType": "business"},
        ).status_code
        == 200
    )
    ws_all = c_auditor.get(f"/api/auditors/workspace/{grant_id}", headers=h_auditor)
    assert ws_all.status_code == 200
    assert {s["id"] for s in ws_all.json()["data"]["sales"]} == {"sa", "sb"}

    # 8. Revocation immediately blocks subsequent reads and exports
    assert c_owner.post(f"/api/auditors/grants/{grant_id}/revoke", headers=h_owner).status_code == 200
    assert c_auditor.get(f"/api/auditors/workspace/{grant_id}", headers=h_auditor).status_code == 403
    assert c_auditor.get(f"/api/auditors/workspace/{grant_id}/export", headers=h_auditor).status_code == 403

    # 9. Audit trail recorded key events and cannot be deleted/edited by auditor
    log_resp = c_owner.get("/api/auditors/audit-log", headers=h_owner)
    assert log_resp.status_code == 200
    event_types = {ev["eventType"] for ev in log_resp.json()["events"]}
    assert {
        "auditor_invited",
        "auditor_accepted",
        "records_viewed",
        "export_downloaded",
        "scope_updated",
        "access_revoked",
        "access_denied",
        "mutation_blocked",
    }.issubset(event_types)

    first_event_id = log_resp.json()["events"][0]["id"]
    assert c_auditor.delete(f"/api/auditors/audit-log/{first_event_id}", headers=h_auditor).status_code == 403
    assert c_auditor.put(f"/api/auditors/audit-log/{first_event_id}", headers=h_auditor).status_code == 403
