from types import SimpleNamespace
from uuid import uuid4

from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.routers import ai_records as ai_records_router
from backend.app.routers import chat as chat_router


def _unique_phone() -> str:
    return f"080{uuid4().int % 100_000_000:08d}"


def _register_and_headers(client: TestClient):
    res = client.post(
        "/api/auth/register",
        json={
            "phone": _unique_phone(),
            "firstName": "Kemi",
            "lastName": "Shop",
            "pin": "1234",
            "password": "1234",
            "securityQuestion": "What is your mother's maiden name?",
            "securityAnswer": "Balogun",
            "preferredLanguage": "en",
        },
    )
    assert res.status_code in (200, 201), res.text
    body = res.json()
    return {
        "Authorization": f"Bearer {body['accessToken']}",
        "X-CSRF-Token": body["csrfToken"],
    }, body["accessToken"]


class _FakeProviderError(Exception):
    def __init__(self, message: str, code: int | None = None):
        super().__init__(message)
        self.code = code


def _patch_chat_client(monkeypatch, handler):
    class _FakeModels:
        def generate_content(self, **kwargs):
            return handler(kwargs)

    class _FakeClient:
        def __init__(self, api_key: str):
            self.api_key = api_key
            self.models = _FakeModels()

    monkeypatch.setattr(
        chat_router,
        "get_settings",
        lambda: SimpleNamespace(
            gemini_api_key="test-fake-key",
            gemini_model="gemini-test-model",
        ),
    )
    monkeypatch.setattr(chat_router.genai, "Client", _FakeClient)


def test_ojachat_auth_csrf_config_and_provider_error_classification(monkeypatch):
    client = TestClient(app)
    headers, token = _register_and_headers(client)
    payload = {
        "message": "Give me two tips to improve shop cash flow.",
        "context": {"salesCount": 5},
        "business": {"businessName": "Kemi Stores"},
        "history": [],
        "preferredLanguage": "en",
    }

    # 1. Missing / invalid CSRF rejected with 403
    no_csrf = client.post("/api/chat", json=payload, headers={"Authorization": f"Bearer {token}"})
    assert no_csrf.status_code == 403
    assert "Security token mismatch" in no_csrf.json().get("detail", "")

    bad_csrf = client.post(
        "/api/chat",
        json=payload,
        headers={"Authorization": f"Bearer {token}", "X-CSRF-Token": "wrong-csrf"},
    )
    assert bad_csrf.status_code == 403
    assert "Security token mismatch" in bad_csrf.json().get("detail", "")

    # 2. Unauthenticated / expired token returns 401 (never CSRF mismatch)
    client.cookies.clear()
    expired = client.post(
        "/api/chat",
        json=payload,
        headers={"Authorization": "Bearer invalid.jwt.token", "X-CSRF-Token": "any"},
    )
    assert expired.status_code == 401
    assert "Security token mismatch" not in expired.json().get("detail", "")

    # 3. Missing GEMINI_API_KEY returns 503 clear configuration error
    monkeypatch.setattr(
        chat_router,
        "get_settings",
        lambda: SimpleNamespace(gemini_api_key="", gemini_model="gemini-test-model"),
    )
    missing_key = client.post("/api/chat", json=payload, headers=headers)
    assert missing_key.status_code == 503
    assert "not configured" in missing_key.json()["detail"].lower()

    # 4. Missing GEMINI_MODEL returns 503 clear configuration error
    monkeypatch.setattr(
        chat_router,
        "get_settings",
        lambda: SimpleNamespace(gemini_api_key="test-fake-key", gemini_model="   "),
    )
    missing_model = client.post("/api/chat", json=payload, headers=headers)
    assert missing_model.status_code == 503
    assert "model" in missing_model.json()["detail"].lower()

    # 5. Successful mocked provider response returns reply
    _patch_chat_client(
        monkeypatch,
        lambda _kw: SimpleNamespace(text="Track daily expenses and reconcile cash every evening."),
    )
    ok_res = client.post("/api/chat", json=payload, headers=headers)
    assert ok_res.status_code == 200, ok_res.text
    assert ok_res.json()["reply"] == "Track daily expenses and reconcile cash every evening."

    # 6. Provider timeout -> 504
    _patch_chat_client(monkeypatch, lambda _kw: (_ for _ in ()).throw(TimeoutError("request timed out")))
    timeout_res = client.post("/api/chat", json=payload, headers=headers)
    assert timeout_res.status_code == 504
    assert "timed out" in timeout_res.json()["detail"].lower()

    # 7. Provider 429 / quota -> 429
    _patch_chat_client(
        monkeypatch,
        lambda _kw: (_ for _ in ()).throw(_FakeProviderError("RESOURCE_EXHAUSTED quota exceeded", code=429)),
    )
    quota_res = client.post("/api/chat", json=payload, headers=headers)
    assert quota_res.status_code == 429
    assert "quota" in quota_res.json()["detail"].lower() or "rate limit" in quota_res.json()["detail"].lower()

    # 8. Invalid API key -> 502 credentials rejected
    _patch_chat_client(
        monkeypatch,
        lambda _kw: (_ for _ in ()).throw(_FakeProviderError("API_KEY_INVALID", code=401)),
    )
    bad_key_res = client.post("/api/chat", json=payload, headers=headers)
    assert bad_key_res.status_code == 502
    assert "credentials" in bad_key_res.json()["detail"].lower()

    # 9. Unavailable model -> 502 model unavailable
    _patch_chat_client(
        monkeypatch,
        lambda _kw: (_ for _ in ()).throw(_FakeProviderError("models/gemini-3.5-flash-lite is not found", code=404)),
    )
    bad_model_res = client.post("/api/chat", json=payload, headers=headers)
    assert bad_model_res.status_code == 502
    assert "model" in bad_model_res.json()["detail"].lower()

    # 10. Provider 5xx -> 502 temporary server issues
    _patch_chat_client(
        monkeypatch,
        lambda _kw: (_ for _ in ()).throw(_FakeProviderError("Internal server error", code=503)),
    )
    srv_err_res = client.post("/api/chat", json=payload, headers=headers)
    assert srv_err_res.status_code == 502
    assert "temporary server issues" in srv_err_res.json()["detail"].lower()

    # 11. Empty/malformed provider response -> 502
    _patch_chat_client(monkeypatch, lambda _kw: SimpleNamespace(text="   "))
    empty_res = client.post("/api/chat", json=payload, headers=headers)
    assert empty_res.status_code == 502


def test_ai_records_error_classification_rate_limit_and_model_unavailable(monkeypatch):
    client = TestClient(app)
    headers, _ = _register_and_headers(client)

    class _ErrClient:
        def __init__(self, exc):
            self.models = SimpleNamespace(
                generate_content=lambda **_kw: (_ for _ in ()).throw(exc)
            )

    monkeypatch.setattr(
        ai_records_router,
        "_get_genai_client",
        lambda: (_ErrClient(_FakeProviderError("RESOURCE_EXHAUSTED", code=429)), "gemini-test-model"),
    )
    rate_res = client.post(
        "/api/ai/parse-record",
        headers=headers,
        json={"category": "sale", "text": "Sold 2 bags of rice for 50000 cash today"},
    )
    assert rate_res.status_code == 429

    monkeypatch.setattr(
        ai_records_router,
        "_get_genai_client",
        lambda: (_ErrClient(_FakeProviderError("model not found", code=404)), "gemini-test-model"),
    )
    model_res = client.post(
        "/api/ai/parse-record",
        headers=headers,
        json={"category": "sale", "text": "Sold 2 bags of rice for 50000 cash today"},
    )
    assert model_res.status_code == 502
    assert "model" in model_res.json()["detail"].lower()
