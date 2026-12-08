import os
import secrets
from pathlib import Path

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, delete, select, text
from sqlalchemy.orm import Session

os.environ.setdefault("SESSION_SECRET", secrets.token_urlsafe(32))

from backend.app.database import engine  # noqa: E402
from backend.app.main import app  # noqa: E402
from backend.app.migrations import ensure_ojatag_schema  # noqa: E402
from backend.app.models import Business, StoreState, User  # noqa: E402
from backend.app.security import _rate_buckets, _revoked_tokens  # noqa: E402

PHONE_OWNER = "+2348097771122"
PHONE_OTHER = "+2348097773344"

VALID_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc`\x00\x00"
    b"\x00\x02\x00\x01H\xaf\xa4q\x00\x00\x00\x00IEND\xaeB`\x82"
)


def _cleanup_users() -> None:
    _rate_buckets.clear()
    _revoked_tokens.clear()
    with Session(bind=engine) as session:
        for phone in (PHONE_OWNER, PHONE_OTHER):
            user = session.scalar(select(User).where(User.phone == phone))
            if user:
                session.execute(delete(StoreState).where(StoreState.user_id == user.id))
                session.execute(delete(Business).where(Business.user_id == user.id))
                session.execute(delete(User).where(User.id == user.id))
        session.commit()


def _register_user(client: TestClient, phone: str, first_name: str, biz_name: str) -> dict:
    resp = client.post(
        "/api/auth/register",
        json={
            "phone": phone,
            "firstName": first_name,
            "lastName": "Trader",
            "otherName": "",
            "pin": "4321",
            "securityQuestion": "What is your mother's first name?",
            "securityAnswer": "Amaka",
            "preferredLanguage": "en",
            "businessName": biz_name,
            "category": "Provision & Retail",
            "businessPhone": phone,
            "address": "Balogun Market, Lagos",
        },
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


@pytest.fixture()
def two_users(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("OJAFLOW_MEDIA_ROOT", str(tmp_path / "uploads"))
    _cleanup_users()
    with TestClient(app) as owner_client, TestClient(app) as other_client:
        owner = _register_user(owner_client, PHONE_OWNER, "Ada", "Ada Stores")
        other = _register_user(other_client, PHONE_OTHER, "Bola", "Bola Ventures")
        yield owner_client, other_client, owner, other
    _cleanup_users()


def test_business_logo_upload_ownership_validation_and_removal(two_users):
    owner_client, other_client, owner, other = two_users
    owner_headers = {
        "Authorization": f"Bearer {owner['accessToken']}",
        "X-CSRF-Token": owner["csrfToken"],
    }
    other_headers = {
        "Authorization": f"Bearer {other['accessToken']}",
        "X-CSRF-Token": other["csrfToken"],
    }

    # Invalid file type rejected
    bad_type = owner_client.post(
        "/api/media/business-logo",
        headers=owner_headers,
        files={"file": ("logo.txt", b"not-an-image", "text/plain")},
    )
    assert bad_type.status_code == 415

    # Oversized file rejected (> 2 MB)
    oversized = owner_client.post(
        "/api/media/business-logo",
        headers=owner_headers,
        files={"file": ("big.png", b"\x89PNG\r\n\x1a\n" + (b"0" * (2 * 1024 * 1024 + 16)), "image/png")},
    )
    assert oversized.status_code == 413

    # Valid upload succeeds
    upload = owner_client.post(
        "/api/media/business-logo",
        headers=owner_headers,
        files={"file": ("ada-logo.png", VALID_PNG, "image/png")},
    )
    assert upload.status_code == 200, upload.text
    payload = upload.json()
    logo_url = payload["logoUrl"]
    assert logo_url.startswith(f"/api/media/business-logo/{owner['profile']['uid']}/")

    # Owner can fetch logo; other user gets 403
    assert owner_client.get(logo_url, headers=owner_headers).status_code == 200
    assert other_client.get(logo_url, headers=other_headers).status_code == 403

    owner_business = {
        "businessName": "Ada Stores",
        "category": "Provision & Retail",
        "phone": PHONE_OWNER,
        "address": "Balogun Market, Lagos",
    }
    other_business = {
        "businessName": "Bola Ventures",
        "category": "Electronics",
        "phone": PHONE_OTHER,
        "address": "Computer Village, Ikeja",
    }

    # Other user cannot attach owner's logoUrl to their own business profile
    hijack = other_client.put(
        "/api/account/profile",
        headers=other_headers,
        json={
            "profile": other["profile"],
            "business": {**other_business, "logoUrl": logo_url},
        },
    )
    assert hijack.status_code == 403

    # Owner saves logoUrl on business profile
    save_resp = owner_client.put(
        "/api/account/profile",
        headers=owner_headers,
        json={
            "profile": owner["profile"],
            "business": {**owner_business, "logoUrl": logo_url},
        },
    )
    assert save_resp.status_code == 200, save_resp.text
    assert save_resp.json()["business"]["logoUrl"] == logo_url

    # Other user cannot delete owner's logo
    assert other_client.delete(logo_url, headers=other_headers).status_code == 403

    # Owner removes logo from profile & deletes file
    clear_resp = owner_client.put(
        "/api/account/profile",
        headers=owner_headers,
        json={
            "profile": owner["profile"],
            "business": {**owner_business, "logoUrl": ""},
        },
    )
    assert clear_resp.status_code == 200
    assert clear_resp.json()["business"]["logoUrl"] == ""
    assert owner_client.delete(logo_url, headers=owner_headers).status_code == 200
    assert owner_client.get(logo_url, headers=owner_headers).status_code == 404


def test_getting_started_one_time_server_persistence_and_idempotency(two_users):
    owner_client, _, owner, _ = two_users
    headers = {
        "Authorization": f"Bearer {owner['accessToken']}",
        "X-CSRF-Token": owner["csrfToken"],
    }

    # Newly registered user starts with gettingStartedSeenAt == None
    assert owner["profile"]["gettingStartedSeenAt"] is None

    # Mark as seen
    seen_1 = owner_client.post("/api/account/getting-started/seen", headers=headers)
    assert seen_1.status_code == 200, seen_1.text
    first_ts = seen_1.json()["gettingStartedSeenAt"]
    assert isinstance(first_ts, str) and len(first_ts) > 10
    assert seen_1.json()["profile"]["gettingStartedSeenAt"] == first_ts

    # Idempotent repeat call preserves original timestamp
    seen_2 = owner_client.post("/api/account/getting-started/seen", headers=headers)
    assert seen_2.status_code == 200
    assert seen_2.json()["gettingStartedSeenAt"] == first_ts

    # Persists across fresh login
    login_resp = owner_client.post(
        "/api/auth/login",
        json={"identifier": PHONE_OWNER, "pin": "4321"},
    )
    assert login_resp.status_code == 200, login_resp.text
    assert login_resp.json()["profile"]["gettingStartedSeenAt"] == first_ts


def test_migration_backfills_existing_users_getting_started_seen(tmp_path: Path):
    db_file = tmp_path / "legacy_ojaflow.db"
    tmp_engine = create_engine(f"sqlite:///{db_file}", future=True)

    # Simulate a pre-Phase-2 schema without getting_started_seen_at or logo_url
    with tmp_engine.begin() as conn:
        conn.execute(
            text(
                """
                CREATE TABLE users (
                    id VARCHAR(64) PRIMARY KEY,
                    phone VARCHAR(32) UNIQUE NOT NULL,
                    oja_tag VARCHAR(64) UNIQUE NOT NULL,
                    first_name VARCHAR(80) NOT NULL,
                    last_name VARCHAR(80) NOT NULL,
                    other_name VARCHAR(80) DEFAULT '',
                    preferred_language VARCHAR(16) DEFAULT 'en',
                    pin_hash VARCHAR(255) NOT NULL,
                    security_question VARCHAR(255) NOT NULL,
                    security_answer_hash VARCHAR(255) NOT NULL,
                    role VARCHAR(24) DEFAULT 'trader',
                    is_active BOOLEAN DEFAULT 1,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
        )
        conn.execute(
            text(
                """
                CREATE TABLE businesses (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id VARCHAR(64) UNIQUE NOT NULL,
                    business_name VARCHAR(160) NOT NULL,
                    category VARCHAR(120) DEFAULT '',
                    phone VARCHAR(32) DEFAULT '',
                    address VARCHAR(255) DEFAULT '',
                    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
        )
        conn.execute(
            text(
                """
                INSERT INTO users (id, phone, oja_tag, first_name, last_name, pin_hash, security_question, security_answer_hash)
                VALUES ('existing-user-1', '+2348010000001', 'oja-existing1', 'Existing', 'User', 'hash', 'q', 'a')
                """
            )
        )

    ensure_ojatag_schema(tmp_engine)

    with tmp_engine.begin() as conn:
        seen_at = conn.execute(
            text("SELECT getting_started_seen_at FROM users WHERE id = 'existing-user-1'")
        ).scalar()
        assert seen_at is not None

        # A user created after migration has getting_started_seen_at == NULL until first presentation
        conn.execute(
            text(
                """
                INSERT INTO users (id, phone, oja_tag, first_name, last_name, pin_hash, security_question, security_answer_hash)
                VALUES ('new-user-2', '+2348010000002', 'oja-new2', 'New', 'User', 'hash', 'q', 'a')
                """
            )
        )
        new_seen_at = conn.execute(
            text("SELECT getting_started_seen_at FROM users WHERE id = 'new-user-2'")
        ).scalar()
        assert new_seen_at is None

    tmp_engine.dispose()
