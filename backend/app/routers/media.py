import os
import re
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse

from ..security import AuthContext, current_auth, current_auth_csrf

router = APIRouter(prefix="/media", tags=["Media"])

MAX_IMAGE_BYTES = 2 * 1024 * 1024  # 2 MB

SAFE_FILENAME_RE = re.compile(r"^[a-f0-9]{32}\.(jpg|png|webp)$")
SAFE_USER_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")

MIME_BY_EXT = {
    "jpg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
}


def get_media_root() -> Path:
    configured = (os.environ.get("OJAFLOW_MEDIA_ROOT") or "").strip()
    if configured:
        return Path(configured).resolve()
    return (Path(__file__).resolve().parents[2] / "uploads").resolve()


def _detect_image_extension(payload: bytes) -> str | None:
    """Detect allowed image format strictly from magic bytes (JPEG, PNG, WebP)."""
    if len(payload) >= 3 and payload[:3] == b"\xff\xd8\xff":
        return "jpg"
    if len(payload) >= 8 and payload[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if len(payload) >= 12 and payload[:4] == b"RIFF" and payload[8:12] == b"WEBP":
        return "webp"
    return None


def _resolve_user_dir(bucket: str, user_id: str) -> Path:
    if not SAFE_USER_ID_RE.fullmatch(user_id):
        raise HTTPException(status_code=400, detail="Invalid user identifier.")
    media_root = get_media_root()
    user_dir = (media_root / bucket / user_id).resolve()
    if media_root not in user_dir.parents:
        raise HTTPException(status_code=400, detail="Invalid storage path.")
    return user_dir


async def _upload_user_image(
    *,
    bucket: str,
    route_prefix: str,
    file: UploadFile,
    auth: AuthContext,
) -> dict:
    raw = await file.read(MAX_IMAGE_BYTES + 1)
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")
    if len(raw) > MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Image exceeds the 2 MB maximum size.",
        )

    ext = _detect_image_extension(raw)
    if not ext:
        raise HTTPException(
            status_code=415,
            detail="Unsupported image format. Only JPEG, PNG, and WebP images are allowed.",
        )

    user_dir = _resolve_user_dir(bucket, auth.user.id)
    user_dir.mkdir(parents=True, exist_ok=True)
    image_id = uuid4().hex
    filename = f"{image_id}.{ext}"
    target_path = (user_dir / filename).resolve()
    if target_path.parent != user_dir:
        raise HTTPException(status_code=400, detail="Invalid target filename.")

    target_path.write_bytes(raw)
    return {
        "imageId": image_id,
        "imageUrl": f"/api/media/{route_prefix}/{auth.user.id}/{filename}",
        "contentType": MIME_BY_EXT[ext],
        "sizeBytes": len(raw),
    }


def _serve_user_image(
    *,
    bucket: str,
    user_id: str,
    filename: str,
    auth: AuthContext,
) -> FileResponse:
    if auth.user.id != user_id:
        raise HTTPException(
            status_code=403,
            detail="Not authorized to access this image.",
        )
    if not SAFE_USER_ID_RE.fullmatch(user_id) or not SAFE_FILENAME_RE.fullmatch(
        filename
    ):
        raise HTTPException(status_code=404, detail="Image not found.")

    user_dir = _resolve_user_dir(bucket, user_id)
    target_path = (user_dir / filename).resolve()
    if target_path.parent != user_dir or not target_path.is_file():
        raise HTTPException(status_code=404, detail="Image not found.")

    ext = filename.rsplit(".", 1)[-1]
    return FileResponse(
        path=target_path,
        media_type=MIME_BY_EXT.get(ext, "application/octet-stream"),
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=3600",
        },
    )


def _delete_user_image(
    *,
    bucket: str,
    user_id: str,
    filename: str,
    auth: AuthContext,
) -> dict:
    if auth.user.id != user_id:
        raise HTTPException(
            status_code=403,
            detail="Not authorized to delete this image.",
        )
    if not SAFE_USER_ID_RE.fullmatch(user_id) or not SAFE_FILENAME_RE.fullmatch(
        filename
    ):
        raise HTTPException(status_code=404, detail="Image not found.")

    user_dir = _resolve_user_dir(bucket, user_id)
    target_path = (user_dir / filename).resolve()
    if target_path.parent != user_dir:
        raise HTTPException(status_code=404, detail="Image not found.")

    if target_path.is_file():
        target_path.unlink()
    return {"ok": True}


@router.post("/products")
async def upload_product_image(
    file: UploadFile = File(...),
    auth: AuthContext = Depends(current_auth_csrf),
):
    return await _upload_user_image(
        bucket="products",
        route_prefix="products",
        file=file,
        auth=auth,
    )


@router.get("/products/{user_id}/{filename}")
def get_product_image(
    user_id: str,
    filename: str,
    auth: AuthContext = Depends(current_auth),
):
    return _serve_user_image(
        bucket="products",
        user_id=user_id,
        filename=filename,
        auth=auth,
    )


@router.delete("/products/{user_id}/{filename}")
def delete_product_image(
    user_id: str,
    filename: str,
    auth: AuthContext = Depends(current_auth_csrf),
):
    return _delete_user_image(
        bucket="products",
        user_id=user_id,
        filename=filename,
        auth=auth,
    )


@router.post("/business-logo")
async def upload_business_logo(
    file: UploadFile = File(...),
    auth: AuthContext = Depends(current_auth_csrf),
):
    res = await _upload_user_image(
        bucket="business",
        route_prefix="business-logo",
        file=file,
        auth=auth,
    )
    return {
        **res,
        "logoUrl": res["imageUrl"],
    }


@router.get("/business-logo/{user_id}/{filename}")
def get_business_logo(
    user_id: str,
    filename: str,
    auth: AuthContext = Depends(current_auth),
):
    return _serve_user_image(
        bucket="business",
        user_id=user_id,
        filename=filename,
        auth=auth,
    )


@router.delete("/business-logo/{user_id}/{filename}")
def delete_business_logo(
    user_id: str,
    filename: str,
    auth: AuthContext = Depends(current_auth_csrf),
):
    return _delete_user_image(
        bucket="business",
        user_id=user_id,
        filename=filename,
        auth=auth,
    )
