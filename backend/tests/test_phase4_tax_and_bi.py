import os
import secrets
from types import SimpleNamespace

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

os.environ.setdefault("SESSION_SECRET", secrets.token_urlsafe(32))

from backend.app.database import engine  # noqa: E402
from backend.app.main import app  # noqa: E402
from backend.app.models import Business, StoreState, User  # noqa: E402
from backend.app.routers import tax as tax_router  # noqa: E402
from backend.app.security import _rate_buckets, _revoked_tokens  # noqa: E402
from backend.app.tax_rules import TAX_EFFECTIVE_DATE, TAX_RULE_VERSION, calculate_pit_2026  # noqa: E402

PHONE_TRADER = "+2348099991122"


def _cleanup_user() -> None:
    _rate_buckets.clear()
    _revoked_tokens.clear()
    with Session(bind=engine) as session:
        user = session.scalar(select(User).where(User.phone == PHONE_TRADER))
        if user:
            session.execute(delete(StoreState).where(StoreState.user_id == user.id))
            session.execute(delete(Business).where(Business.user_id == user.id))
            session.execute(delete(User).where(User.id == user.id))
        session.commit()


@pytest.fixture()
def authed_client():
    _cleanup_user()
    with TestClient(app) as client:
        reg = client.post(
            "/api/auth/register",
            json={
                "phone": PHONE_TRADER,
                "firstName": "Tunde",
                "lastName": "Bakare",
                "otherName": "",
                "pin": "5678",
                "securityQuestion": "What is your mother's first name?",
                "securityAnswer": "Sade",
                "preferredLanguage": "en",
            },
        )
        assert reg.status_code == 200, reg.text
        data = reg.json()
        headers = {
            "Authorization": f"Bearer {data['accessToken']}",
            "X-CSRF-Token": data["csrfToken"],
        }
        yield client, headers
    _cleanup_user()


def test_pit_2026_deterministic_band_boundaries():
    assert calculate_pit_2026(0)["estimatedTax"] == 0.0
    assert calculate_pit_2026(800_000)["estimatedTax"] == 0.0
    assert calculate_pit_2026(800_001)["estimatedTax"] == 0.15
    assert calculate_pit_2026(3_000_000)["estimatedTax"] == 330_000.0
    assert calculate_pit_2026(12_000_000)["estimatedTax"] == 1_950_000.0
    assert calculate_pit_2026(25_000_000)["estimatedTax"] == 4_680_000.0
    assert calculate_pit_2026(50_000_000)["estimatedTax"] == 10_430_000.0
    assert calculate_pit_2026(60_000_000)["estimatedTax"] == 12_930_000.0


def test_tax_rules_endpoint_auth_and_metadata(authed_client):
    client, headers = authed_client
    unauth = TestClient(app)
    assert unauth.get("/api/tax/rules").status_code == 401

    resp = client.get("/api/tax/rules", headers=headers)
    assert resp.status_code == 200, resp.text
    payload = resp.json()
    assert payload["ruleVersion"] == TAX_RULE_VERSION
    assert payload["effectiveDate"] == TAX_EFFECTIVE_DATE
    assert len(payload["rules"]) >= 4
    for rule in payload["rules"]:
        assert rule["sourceUrl"].startswith("https://")
        assert rule["checkedDate"]
        assert isinstance(rule["ambiguities"], list)


def test_tax_explain_endpoint_errors_and_mocked_success(authed_client, monkeypatch):
    client, headers = authed_client

    # Unknown rule returns 404
    assert (
        client.post(
            "/api/tax/explain",
            headers=headers,
            json={"ruleId": "nonexistent_rule", "question": "Does this apply to me?"},
        ).status_code
        == 404
    )

    # Missing GEMINI_API_KEY returns 503 cleanly (no fabricated guidance)
    monkeypatch.setattr(
        tax_router,
        "get_settings",
        lambda: SimpleNamespace(gemini_api_key="", gemini_model="gemini-3.8-flash"),
    )
    assert (
        client.post(
            "/api/tax/explain",
            headers=headers,
            json={"ruleId": "pit_2026", "question": "How does the 800,000 threshold work?"},
        ).status_code
        == 503
    )

    # Mocked Gemini response succeeds with disclaimer and verified sourceUrl
    class _FakeModels:
        def generate_content(self, **_kwargs):
            return SimpleNamespace(text="The first ₦800,000 of chargeable income is taxed at 0%.")

    class _FakeClient:
        def __init__(self, **_kwargs):
            self.models = _FakeModels()

    monkeypatch.setattr(
        tax_router,
        "get_settings",
        lambda: SimpleNamespace(gemini_api_key="test-key", gemini_model="gemini-3.8-flash"),
    )
    monkeypatch.setattr(tax_router.genai, "Client", _FakeClient)

    ok_resp = client.post(
        "/api/tax/explain",
        headers=headers,
        json={"ruleId": "pit_2026", "question": "How does the 800,000 threshold work?"},
    )
    assert ok_resp.status_code == 200, ok_resp.text
    body = ok_resp.json()
    assert body["ruleVersion"] == TAX_RULE_VERSION
    assert body["sourceUrl"].startswith("https://")
    assert "not a binding tax assessment" in body["disclaimer"].lower()
