import os
import secrets
from pathlib import Path

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

os.environ.setdefault("SESSION_SECRET", secrets.token_urlsafe(32))

from backend.app.database import engine  # noqa: E402
from backend.app.main import app  # noqa: E402
from backend.app.models import Business, StoreState, User  # noqa: E402
from backend.app.security import _rate_buckets, _revoked_tokens  # noqa: E402

PHONE_OWNER = "+2348091112233"
PHONE_OTHER = "+2348094445566"

# Minimal valid 1x1 PNG bytes
VALID_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc`\x00\x00"
    b"\x00\x02\x00\x01H\xaf\xa4q\x00\x00\x00\x00IEND\xaeB`\x82"
)
VALID_JPEG = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"
VALID_WEBP = b"RIFF\x1a\x00\x00\x00WEBP\x56\x50\x38\x20\x0e\x00\x00\x00"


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


def _register_user(client: TestClient, phone: str, first_name: str) -> dict:
    resp = client.post(
        "/api/auth/register",
        json={
            "phone": phone,
            "firstName": first_name,
            "lastName": "Trader",
            "otherName": "",
            "preferredLanguage": "en",
            "pin": "2468",
            "securityQuestion": "What is the main item or product you sell most?",
            "securityAnswer": "Rice",
        },
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


@pytest.fixture()
def media_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    upload_dir = tmp_path / "uploads"
    monkeypatch.setenv("OJAFLOW_MEDIA_ROOT", str(upload_dir))
    _cleanup_users()
    yield upload_dir
    _cleanup_users()


def test_product_image_upload_auth_validation_and_store_sync(media_root: Path):
    client = TestClient(app)
    owner = _register_user(client, PHONE_OWNER, "Chidi")
    owner_headers = {
        "Authorization": f"Bearer {owner['accessToken']}",
        "X-CSRF-Token": owner["csrfToken"],
    }

    # 1. Valid PNG upload
    up_png = client.post(
        "/api/media/products",
        headers=owner_headers,
        files={"file": ("rice.png", VALID_PNG, "image/png")},
    )
    assert up_png.status_code == 200, up_png.text
    png_url = up_png.json()["imageUrl"]
    assert png_url.startswith(f"/api/media/products/{owner['profile']['uid']}/")

    # 2. Valid JPEG and WebP uploads
    up_jpg = client.post(
        "/api/media/products",
        headers=owner_headers,
        files={"file": ("oil.jpg", VALID_JPEG, "image/jpeg")},
    )
    assert up_jpg.status_code == 200, up_jpg.text

    up_webp = client.post(
        "/api/media/products",
        headers=owner_headers,
        files={"file": ("beans.webp", VALID_WEBP, "image/webp")},
    )
    assert up_webp.status_code == 200, up_webp.text

    # 3. Owner can fetch uploaded image
    client.cookies.clear()
    get_own = client.get(
        png_url,
        headers={"Authorization": f"Bearer {owner['accessToken']}"},
    )
    assert get_own.status_code == 200
    assert get_own.headers.get("x-content-type-options") == "nosniff"
    assert get_own.content == VALID_PNG

    # 4. Unauthenticated request is rejected
    get_anon = client.get(png_url)
    assert get_anon.status_code == 401

    # 5. Another authenticated user cannot access or delete owner's image (403)
    other = _register_user(client, PHONE_OTHER, "Bola")
    client.cookies.clear()
    get_other = client.get(
        png_url,
        headers={"Authorization": f"Bearer {other['accessToken']}"},
    )
    assert get_other.status_code == 403

    del_other = client.delete(
        png_url,
        headers={
            "Authorization": f"Bearer {other['accessToken']}",
            "X-CSRF-Token": other["csrfToken"],
        },
    )
    assert del_other.status_code == 403

    # 6. Reject invalid formats (e.g. SVG / HTML disguised as PNG)
    bad_svg = client.post(
        "/api/media/products",
        headers=owner_headers,
        files={"file": ("xss.png", b"<svg><script>alert(1)</script></svg>", "image/png")},
    )
    assert bad_svg.status_code == 415

    # 7. Reject empty file
    empty_up = client.post(
        "/api/media/products",
        headers=owner_headers,
        files={"file": ("empty.png", b"", "image/png")},
    )
    assert empty_up.status_code == 400

    # 8. Reject oversized file (> 2 MB)
    oversized = b"\xff\xd8\xff" + (b"\x00" * (2 * 1024 * 1024 + 10))
    big_up = client.post(
        "/api/media/products",
        headers=owner_headers,
        files={"file": ("big.jpg", oversized, "image/jpeg")},
    )
    assert big_up.status_code == 413

    # 9. Sync store with product expiryDate & imageUrl and verify persistence
    put_store = client.put(
        "/api/store",
        headers=owner_headers,
        json={
            "version": 0,
            "data": {
                "products": [
                    {
                        "id": "prod-1",
                        "name": "Peak Milk",
                        "category": "Groceries",
                        "costPrice": 400,
                        "sellingPrice": 550,
                        "stock": 12,
                        "reorderLevel": 5,
                        "expiryDate": "2026-12-15",
                        "imageUrl": png_url,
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
    assert put_store.status_code == 200, put_store.text
    synced_prod = put_store.json()["data"]["products"][0]
    assert synced_prod["expiryDate"] == "2026-12-15"
    assert synced_prod["imageUrl"] == png_url

    # 10. Owner can delete image and subsequent fetch returns 404
    del_own = client.delete(png_url, headers=owner_headers)
    assert del_own.status_code == 200
    get_deleted = client.get(
        png_url,
        headers={"Authorization": f"Bearer {owner['accessToken']}"},
    )
    assert get_deleted.status_code == 404
