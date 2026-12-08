from uuid import uuid4

from fastapi.testclient import TestClient

from backend.app.main import app


def _unique_phone() -> str:
    return f"080{uuid4().int % 100_000_000:08d}"


def _register_user(client: TestClient, first: str, last: str, pin: str = "1234"):
    res = client.post(
        "/api/auth/register",
        json={
            "phone": _unique_phone(),
            "firstName": first,
            "lastName": last,
            "pin": pin,
            "password": pin,
            "securityQuestion": "What is your mother's maiden name?",
            "securityAnswer": "Adebayo",
            "preferredLanguage": "en",
        },
    )
    assert res.status_code in (200, 201), res.text
    body = res.json()
    return {
        "uid": body["profile"]["uid"],
        "ojaTag": body["profile"]["ojaTag"],
        "token": body["accessToken"],
        "csrf": body["csrfToken"],
    }


def test_cross_module_csrf_enforcement_and_valid_token_flow():
    client = TestClient(app)
    owner = _register_user(client, "Tunde", "Owner")
    auditor = _register_user(client, "Bisi", "Auditor")

    no_csrf_headers = {"Authorization": f"Bearer {owner['token']}"}
    bad_csrf_headers = {
        "Authorization": f"Bearer {owner['token']}",
        "X-CSRF-Token": "invalid-stale-csrf-token",
    }
    valid_headers = {
        "Authorization": f"Bearer {owner['token']}",
        "X-CSRF-Token": owner["csrf"],
    }

    # 1. Missing or invalid CSRF is rejected with 403 across every protected write module
    csrf_protected_calls = [
        ("PUT", "/api/store", {"data": {"products": [], "sales": [], "expenses": [], "debts": [], "customers": [], "invoices": []}, "version": 0}),
        ("POST", "/api/ai/parse-record", {"category": "sale", "text": "Sold 2 bags of rice for 50000 cash today"}),
        ("POST", "/api/tax/explain", {"ruleId": "pit_2026_bands", "question": "How do PIT bands work?"}),
        ("POST", "/api/stores", {"name": "Branch Alpha", "code": "ALPHA"}),
        ("POST", "/api/auditors/grants", {"identifier": auditor["ojaTag"], "scopeType": "business", "storeIds": [], "allowExports": True}),
        ("POST", "/api/chat", {"message": "Hello", "context": {}, "business": {}, "history": []}),
        ("POST", "/api/chat/transcribe", {"audioBase64": "AAAA", "mimeType": "audio/webm", "preferredLanguage": "en"}),
    ]

    for method, path, payload in csrf_protected_calls:
        for hdrs in (no_csrf_headers, bad_csrf_headers):
            resp = client.request(method, path, json=payload, headers=hdrs)
            assert resp.status_code == 403, f"{method} {path} expected 403, got {resp.status_code}: {resp.text}"
            assert "Security token mismatch" in resp.json().get("detail", ""), resp.text

    # 2. Unauthenticated requests return 401 (never misreported as CSRF mismatch)
    client.cookies.clear()
    unauth_resp = client.post(
        "/api/ai/parse-record",
        json={"category": "sale", "text": "Sold 1 item for 1000"},
    )
    assert unauth_resp.status_code == 401
    assert "Security token mismatch" not in unauth_resp.json().get("detail", "")

    # 3. Valid token + CSRF succeeds across store sync, stores, auditors, and passes CSRF on AI/tax
    store_save = client.put(
        "/api/store",
        json={
            "data": {
                "products": [{"id": "p1", "name": "Rice", "price": 50000, "cost": 40000, "stock": 10}],
                "sales": [],
                "expenses": [],
                "debts": [],
                "customers": [],
                "invoices": [],
            },
            "version": 0,
        },
        headers=valid_headers,
    )
    assert store_save.status_code == 200, store_save.text

    create_store = client.post(
        "/api/stores",
        json={"name": "Ikeja Branch", "code": "IKEJA"},
        headers=valid_headers,
    )
    assert create_store.status_code in (200, 201), create_store.text
    branch_id = create_store.json()["store"]["id"]

    # AI parse-record & tax explain pass CSRF gate (may return 503 if Gemini key not set, never 403 CSRF)
    ai_resp = client.post(
        "/api/ai/parse-record",
        json={"category": "sale", "text": "Sold 2 bags of rice for 50000 cash today"},
        headers=valid_headers,
    )
    assert ai_resp.status_code != 403, ai_resp.text

    tax_resp = client.post(
        "/api/tax/explain",
        json={"ruleId": "pit_2026_bands", "question": "Explain the 0% band"},
        headers=valid_headers,
    )
    assert tax_resp.status_code != 403, tax_resp.text

    # Invite auditor with valid CSRF, accept as auditor, verify read-only 403 is NOT CSRF mismatch
    grant_resp = client.post(
        "/api/auditors/grants",
        json={
            "identifier": auditor["ojaTag"],
            "scopeType": "stores",
            "storeIds": [branch_id],
            "allowExports": True,
        },
        headers=valid_headers,
    )
    assert grant_resp.status_code in (200, 201), grant_resp.text
    grant_id = grant_resp.json()["grant"]["id"]

    auditor_valid = {
        "Authorization": f"Bearer {auditor['token']}",
        "X-CSRF-Token": auditor["csrf"],
    }
    accept_resp = client.post(
        f"/api/auditors/my-access/{grant_id}/accept",
        json={},
        headers=auditor_valid,
    )
    assert accept_resp.status_code == 200, accept_resp.text

    # Auditor write attempt must still be blocked with 403 read-only (NOT security token mismatch)
    readonly_block = client.post(
        f"/api/auditors/workspace/{grant_id}",
        json={},
        headers=auditor_valid,
    )
    assert readonly_block.status_code == 403
    assert "Security token mismatch" not in readonly_block.json().get("detail", "")

    # Scoped export still works for active auditor
    export_resp = client.get(
        f"/api/auditors/workspace/{grant_id}/export?format=json",
        headers={"Authorization": f"Bearer {auditor['token']}"},
    )
    assert export_resp.status_code == 200, export_resp.text


def test_pin_rotation_returns_matching_access_and_csrf_tokens_and_session_recovery():
    client = TestClient(app)
    user = _register_user(client, "Seyi", "Trader", pin="1234")

    old_headers = {
        "Authorization": f"Bearer {user['token']}",
        "X-CSRF-Token": user["csrf"],
    }

    # Change PIN -> must return BOTH fresh accessToken and fresh csrfToken
    change_res = client.post(
        "/api/account/change-password",
        json={"currentPin": "1234", "newPin": "5678"},
        headers=old_headers,
    )
    assert change_res.status_code == 200, change_res.text
    body = change_res.json()
    assert body.get("ok") is True
    assert body.get("csrfToken") and body["csrfToken"] != user["csrf"]
    assert body.get("accessToken") and body["accessToken"] != user["token"]

    # Old Bearer token is revoked (401)
    revoked_res = client.get(
        "/api/store",
        headers={"Authorization": f"Bearer {user['token']}"},
    )
    assert revoked_res.status_code == 401

    # New accessToken with OLD csrfToken fails with 403 Security token mismatch
    stale_csrf_res = client.post(
        "/api/stores",
        json={"name": "Should Fail", "code": "FAIL1"},
        headers={
            "Authorization": f"Bearer {body['accessToken']}",
            "X-CSRF-Token": user["csrf"],
        },
    )
    assert stale_csrf_res.status_code == 403
    assert "Security token mismatch" in stale_csrf_res.json().get("detail", "")

    # Session recovery via GET /api/auth/session returns the current valid csrfToken
    sess_res = client.get(
        "/api/auth/session",
        headers={"Authorization": f"Bearer {body['accessToken']}"},
    )
    assert sess_res.status_code == 200, sess_res.text
    assert sess_res.json()["csrfToken"] == body["csrfToken"]

    # New (accessToken, csrfToken) pair succeeds immediately
    ok_res = client.post(
        "/api/stores",
        json={"name": "Rotated Branch", "code": "ROT1"},
        headers={
            "Authorization": f"Bearer {body['accessToken']}",
            "X-CSRF-Token": body["csrfToken"],
        },
    )
    assert ok_res.status_code in (200, 201), ok_res.text
