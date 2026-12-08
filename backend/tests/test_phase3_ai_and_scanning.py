import json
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
from backend.app.routers import ai_records  # noqa: E402
from backend.app.security import _rate_buckets, _revoked_tokens  # noqa: E402

PHONE_TRADER = "+2348098881122"
VALID_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc`\x00\x00"
    b"\x00\x02\x00\x01H\xaf\xa4q\x00\x00\x00\x00IEND\xaeB`\x82"
)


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


class _FakeModels:
    def __init__(self, handler):
        self._handler = handler

    def generate_content(self, **kwargs):
        return self._handler(kwargs)


class _FakeClient:
    def __init__(self, handler):
        self.models = _FakeModels(handler)


@pytest.fixture()
def authed_client():
    _cleanup_user()
    with TestClient(app) as client:
        reg = client.post(
            "/api/auth/register",
            json={
                "phone": PHONE_TRADER,
                "firstName": "Kemi",
                "lastName": "Adebayo",
                "otherName": "",
                "pin": "2468",
                "securityQuestion": "What is your mother's first name?",
                "securityAnswer": "Titi",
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


def test_ai_endpoints_require_auth_and_handle_missing_key(authed_client, monkeypatch):
    client, headers = authed_client

    # Unauthenticated request rejected
    unauth_client = TestClient(app)
    assert (
        unauth_client.post(
            "/api/ai/parse-record",
            json={"category": "sale", "text": "Sold 2 bags of rice"},
        ).status_code
        == 401
    )

    # Missing GEMINI_API_KEY returns 503 cleanly (no mock fallback in production)
    monkeypatch.setattr(
        ai_records,
        "get_settings",
        lambda: SimpleNamespace(gemini_api_key="", gemini_model="gemini-3.8-flash"),
    )
    resp = client.post(
        "/api/ai/parse-record",
        headers=headers,
        json={"category": "sale", "text": "I sold 3 bags of rice for 75000 each"},
    )
    assert resp.status_code == 503


def test_ai_parse_record_recalculates_totals_flags_missing_and_never_auto_saves(
    authed_client, monkeypatch
):
    client, headers = authed_client

    # 1. Sale with explicit numbers: server must compute total = 3 * 75000 = 225000
    def fake_sale(_kwargs):
        return SimpleNamespace(
            text=json.dumps(
                {
                    "category": "sale",
                    "itemName": "Bag of Rice",
                    "quantity": 3,
                    "unitPrice": 75000,
                    "computedTotal": 999999,  # intentionally wrong from AI
                    "paymentMethod": "Cash",
                    "explicitFields": ["itemName", "quantity", "unitPrice", "paymentMethod", "today"],
                    "inferredFields": [],
                    "missingFields": [],
                    "warnings": [],
                }
            )
        )

    monkeypatch.setattr(
        ai_records,
        "_get_genai_client",
        lambda: (_FakeClient(fake_sale), "gemini-3.8-flash"),
    )
    sale_resp = client.post(
        "/api/ai/parse-record",
        headers=headers,
        json={"category": "sale", "text": "I sold 3 bags of rice for ₦75,000 each and received cash."},
    )
    assert sale_resp.status_code == 200, sale_resp.text
    sale_data = sale_resp.json()
    assert sale_data["computedTotal"] == 225000.0
    assert sale_data["paymentMethod"] == "Cash"

    # Confirm StoreState was NOT mutated before explicit confirmation
    store_resp = client.get("/api/store", headers=headers)
    assert store_resp.status_code == 200
    assert store_resp.json()["data"]["sales"] == []

    # 2. Expense missing date must flag transactionDate instead of inventing it
    def fake_expense(_kwargs):
        return SimpleNamespace(
            text=json.dumps(
                {
                    "category": "expense",
                    "description": "Shop transport",
                    "amount": 8500,
                    "expenseCategory": "Transport",
                    "transactionDate": None,
                    "explicitFields": ["description", "amount"],
                    "inferredFields": ["expenseCategory"],
                    "missingFields": [],
                    "warnings": [],
                }
            )
        )

    monkeypatch.setattr(
        ai_records,
        "_get_genai_client",
        lambda: (_FakeClient(fake_expense), "gemini-3.8-flash"),
    )
    exp_resp = client.post(
        "/api/ai/parse-record",
        headers=headers,
        json={"category": "expense", "text": "I spent ₦8,500 on transport."},
    )
    assert exp_resp.status_code == 200
    exp_data = exp_resp.json()
    assert exp_data["transactionDate"] is None
    assert "transactionDate" in exp_data["missingFields"]


def test_ai_parse_record_handles_malformed_and_provider_errors(authed_client, monkeypatch):
    client, headers = authed_client

    monkeypatch.setattr(
        ai_records,
        "_get_genai_client",
        lambda: (_FakeClient(lambda _k: SimpleNamespace(text="not valid json {{")), "gemini-3.8-flash"),
    )
    bad_json = client.post(
        "/api/ai/parse-record",
        headers=headers,
        json={"category": "sale", "text": "Sold 2 crates of eggs"},
    )
    assert bad_json.status_code == 502

    def raise_timeout(_kwargs):
        raise TimeoutError("Provider timed out")

    monkeypatch.setattr(
        ai_records,
        "_get_genai_client",
        lambda: (_FakeClient(raise_timeout), "gemini-3.8-flash"),
    )
    timeout_resp = client.post(
        "/api/ai/parse-record",
        headers=headers,
        json={"category": "sale", "text": "Sold 2 crates of eggs"},
    )
    assert timeout_resp.status_code == 502


def test_ai_recognize_product_validation_and_review_enforcement(authed_client, monkeypatch):
    client, headers = authed_client

    # Invalid file type rejected
    bad_type = client.post(
        "/api/ai/recognize-product",
        headers=headers,
        files={"file": ("item.txt", b"hello", "text/plain")},
    )
    assert bad_type.status_code == 415

    # Oversized file rejected
    oversized = client.post(
        "/api/ai/recognize-product",
        headers=headers,
        files={"file": ("big.png", b"\x89PNG\r\n\x1a\n" + (b"0" * (2 * 1024 * 1024 + 16)), "image/png")},
    )
    assert oversized.status_code == 413

    def fake_vision(_kwargs):
        return SimpleNamespace(
            text=json.dumps(
                {
                    "productName": "Peak Evaporated Milk",
                    "brandOrText": "Peak",
                    "category": "Groceries",
                    "packageSize": "160g tin",
                    "possibleMatchName": "Peak Milk Tin",
                    "confidence": "medium",
                    "uncertainFields": ["packageSize"],
                    "notes": ["Check tin weight before saving."],
                }
            )
        )

    monkeypatch.setattr(
        ai_records,
        "_get_genai_client",
        lambda: (_FakeClient(fake_vision), "gemini-3.8-flash"),
    )

    ok_resp = client.post(
        "/api/ai/recognize-product",
        headers=headers,
        files={"file": ("peak.png", VALID_PNG, "image/png")},
        data={"existingProducts": json.dumps(["Peak Milk Tin"])},
    )
    assert ok_resp.status_code == 200, ok_resp.text
    body = ok_resp.json()
    assert body["productName"] == "Peak Evaporated Milk"
    assert body["requiresReview"] is True
    assert "costPrice" not in body
    assert "sellingPrice" not in body
    assert any("cannot be inferred from a photo" in n for n in body["notes"])

    # Store remains empty until explicit confirmation
    assert client.get("/api/store", headers=headers).json()["data"]["products"] == []


def test_store_sync_persists_product_barcode(authed_client):
    client, headers = authed_client
    put_resp = client.put(
        "/api/store",
        headers=headers,
        json={
            "version": 0,
            "data": {
                "products": [
                    {
                        "id": "p-barcode-1",
                        "name": "Milo 500g",
                        "category": "Beverages",
                        "barcode": "6151100012345",
                        "costPrice": 2800,
                        "sellingPrice": 3500,
                        "stock": 12,
                        "reorderLevel": 4,
                        "createdAt": "2026-12-01",
                    }
                ],
                "sales": [],
                "expenses": [],
                "debts": [],
                "customers": [],
                "invoices": [],
            },
        },
    )
    assert put_resp.status_code == 200, put_resp.text
    products = client.get("/api/store", headers=headers).json()["data"]["products"]
    assert len(products) == 1
    assert products[0]["barcode"] == "6151100012345"
