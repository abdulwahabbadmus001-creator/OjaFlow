import re
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from ..database import get_db
from ..models import Business, BusinessStore, StoreMembership, StoreState, User
from ..security import AuthContext, current_auth, current_auth_csrf, sanitize_text
from ..serializers import normalize_store_data

router = APIRouter(prefix="/stores", tags=["Multi-Store Management"])

STORE_SCOPED_COLLECTIONS = ("products", "sales", "expenses", "debts", "invoices")
STORE_CODE_RE = re.compile(r"^[A-Z0-9_-]{2,20}$")


def serialize_store(store: BusinessStore, *, role: str = "owner", permissions: dict | None = None) -> dict[str, Any]:
    return {
        "id": store.id,
        "businessId": store.business_id,
        "name": store.name,
        "code": store.code,
        "address": store.address or "",
        "phone": store.phone or "",
        "isDefault": bool(store.is_default),
        "isActive": bool(store.is_active),
        "role": role,
        "permissions": permissions
        or {
            "view": True,
            "sales": True,
            "expenses": True,
            "inventory": True,
            "debts": True,
            "reports": True,
            "settings": True,
        },
        "createdAt": store.created_at.isoformat() if store.created_at else None,
        "updatedAt": store.updated_at.isoformat() if store.updated_at else None,
    }


def ensure_default_store_for_user(db: Session, user: User) -> BusinessStore:
    """
    Idempotently guarantees every business owner has a default store and
    backfills legacy untagged StoreState records with that store's ID.
    """
    existing = db.scalars(
        select(BusinessStore)
        .where(BusinessStore.user_id == user.id)
        .order_by(BusinessStore.is_default.desc(), BusinessStore.created_at.asc())
    ).all()

    business = db.scalar(select(Business).where(Business.user_id == user.id))
    if existing:
        default_store = next((s for s in existing if s.is_default), existing[0])
        if business and default_store.business_id is None:
            default_store.business_id = business.id
            db.commit()
            db.refresh(default_store)
    else:
        default_store = BusinessStore(
            business_id=business.id if business else None,
            user_id=user.id,
            name=(business.business_name if business and business.business_name else "Main Store"),
            code="MAIN",
            address=(business.address if business else "") or "",
            phone=(business.phone if business else "") or "",
            is_default=True,
            is_active=True,
        )
        db.add(default_store)
        db.commit()
        db.refresh(default_store)

    # Backfill legacy untagged records in StoreState without altering IDs or amounts
    state = db.get(StoreState, user.id)
    if state and isinstance(state.data, dict):
        normalized = normalize_store_data(state.data)
        changed = False
        for key in STORE_SCOPED_COLLECTIONS:
            for item in normalized[key]:
                if isinstance(item, dict) and not str(item.get("storeId") or "").strip():
                    item["storeId"] = default_store.id
                    changed = True
        if changed:
            state.data = normalized
            flag_modified(state, "data")
            db.commit()

    return default_store


def owned_store_ids_for_user(db: Session, user: User) -> tuple[set[str], BusinessStore]:
    """Returns ONLY stores owned by this user (never manager or auditor stores)."""
    default_store = ensure_default_store_for_user(db, user)
    owned = db.scalars(
        select(BusinessStore.id).where(BusinessStore.user_id == user.id)
    ).all()
    return set(owned), default_store


def authorized_store_ids_for_user(db: Session, user: User) -> tuple[set[str], BusinessStore]:
    default_store = ensure_default_store_for_user(db, user)
    owned = db.scalars(
        select(BusinessStore.id).where(BusinessStore.user_id == user.id)
    ).all()
    managed = db.scalars(
        select(StoreMembership.store_id).where(
            StoreMembership.member_user_id == user.id,
            StoreMembership.is_active.is_(True),
        )
    ).all()
    return set(owned) | set(managed), default_store


def filter_store_state_for_store(
    raw_data: dict[str, Any] | None,
    store_id: str,
    default_store_id: str,
) -> dict[str, list[Any]]:
    normalized = normalize_store_data(raw_data)
    filtered: dict[str, list[Any]] = {"customers": list(normalized["customers"])}
    for key in STORE_SCOPED_COLLECTIONS:
        items: list[Any] = []
        for item in normalized[key]:
            if not isinstance(item, dict):
                continue
            item_store = str(item.get("storeId") or "").strip() or default_store_id
            if item_store == store_id:
                items.append(item)
        filtered[key] = items
    return filtered


class StoreCreatePayload(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    code: str | None = Field(default=None, max_length=24)
    address: str = Field(default="", max_length=255)
    phone: str = Field(default="", max_length=30)


class StoreUpdatePayload(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    address: str | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=30)
    isActive: bool | None = None


class StoreMemberCreatePayload(BaseModel):
    identifier: str = Field(min_length=3, max_length=64)
    permissions: dict[str, bool] = Field(default_factory=dict)


@router.get("")
def list_stores(
    auth: AuthContext = Depends(current_auth),
    db: Session = Depends(get_db),
):
    default_store = ensure_default_store_for_user(db, auth.user)
    owned = db.scalars(
        select(BusinessStore)
        .where(BusinessStore.user_id == auth.user.id)
        .order_by(BusinessStore.is_default.desc(), BusinessStore.created_at.asc())
    ).all()

    results = [serialize_store(s, role="owner") for s in owned]

    # Include any active stores where this user was granted manager membership
    memberships = db.scalars(
        select(StoreMembership).where(
            StoreMembership.member_user_id == auth.user.id,
            StoreMembership.is_active.is_(True),
        )
    ).all()
    seen_ids = {s.id for s in owned}
    for membership in memberships:
        if membership.store_id in seen_ids:
            continue
        store = db.get(BusinessStore, membership.store_id)
        if store:
            seen_ids.add(store.id)
            results.append(
                serialize_store(
                    store,
                    role=membership.role or "manager",
                    permissions=membership.permissions,
                )
            )

    return {
        "stores": results,
        "defaultStoreId": default_store.id,
    }


@router.post("")
def create_store(
    payload: StoreCreatePayload,
    auth: AuthContext = Depends(current_auth_csrf),
    db: Session = Depends(get_db),
):
    ensure_default_store_for_user(db, auth.user)
    business = db.scalar(select(Business).where(Business.user_id == auth.user.id))
    clean_name = sanitize_text(payload.name, 120)
    if len(clean_name) < 2:
        raise HTTPException(status_code=400, detail="Store name must be at least 2 characters.")

    existing = db.scalars(
        select(BusinessStore).where(BusinessStore.user_id == auth.user.id)
    ).all()
    existing_codes = {s.code.upper() for s in existing}

    if payload.code and payload.code.strip():
        code = sanitize_text(payload.code, 20).upper()
        if not STORE_CODE_RE.fullmatch(code):
            raise HTTPException(
                status_code=400,
                detail="Store code must be 2–20 uppercase letters, numbers, hyphens, or underscores.",
            )
        if code in existing_codes:
            raise HTTPException(status_code=409, detail="That store code is already in use.")
    else:
        idx = len(existing) + 1
        while f"STR-{idx:02d}" in existing_codes:
            idx += 1
        code = f"STR-{idx:02d}"

    store = BusinessStore(
        business_id=business.id if business else None,
        user_id=auth.user.id,
        name=clean_name,
        code=code,
        address=sanitize_text(payload.address or "", 255),
        phone=sanitize_text(payload.phone or "", 30),
        is_default=False,
        is_active=True,
    )
    db.add(store)
    db.commit()
    db.refresh(store)
    return {"store": serialize_store(store, role="owner")}


@router.put("/{store_id}")
def update_store(
    store_id: str,
    payload: StoreUpdatePayload,
    auth: AuthContext = Depends(current_auth_csrf),
    db: Session = Depends(get_db),
):
    store = db.get(BusinessStore, store_id)
    if not store or store.user_id != auth.user.id:
        raise HTTPException(status_code=403, detail="You do not have permission to edit this store.")

    if payload.name is not None:
        clean_name = sanitize_text(payload.name, 120)
        if len(clean_name) < 2:
            raise HTTPException(status_code=400, detail="Store name must be at least 2 characters.")
        store.name = clean_name
    if payload.address is not None:
        store.address = sanitize_text(payload.address, 255)
    if payload.phone is not None:
        store.phone = sanitize_text(payload.phone, 30)
    if payload.isActive is not None:
        if not payload.isActive and store.is_active:
            active_count = len(
                db.scalars(
                    select(BusinessStore.id).where(
                        BusinessStore.user_id == auth.user.id,
                        BusinessStore.is_active.is_(True),
                    )
                ).all()
            )
            if active_count <= 1:
                raise HTTPException(
                    status_code=400,
                    detail="At least one active store must remain open.",
                )
        store.is_active = payload.isActive

    db.commit()
    db.refresh(store)
    return {"store": serialize_store(store, role="owner")}


@router.get("/{store_id}/data")
def get_store_scoped_data(
    store_id: str,
    auth: AuthContext = Depends(current_auth),
    db: Session = Depends(get_db),
):
    store = db.get(BusinessStore, store_id)
    if not store:
        raise HTTPException(status_code=404, detail="Store not found.")

    is_owner = store.user_id == auth.user.id
    membership = None
    if not is_owner:
        membership = db.scalar(
            select(StoreMembership).where(
                StoreMembership.store_id == store.id,
                StoreMembership.member_user_id == auth.user.id,
                StoreMembership.is_active.is_(True),
            )
        )
        if not membership or not (membership.permissions or {}).get("view", True):
            raise HTTPException(status_code=403, detail="Unauthorized store access.")

    owner_user = db.get(User, store.user_id)
    default_store = ensure_default_store_for_user(db, owner_user) if owner_user else store
    state = db.get(StoreState, store.user_id)
    scoped = filter_store_state_for_store(
        state.data if state else None,
        store.id,
        default_store.id,
    )
    return {
        "store": serialize_store(
            store,
            role="owner" if is_owner else (membership.role if membership else "manager"),
            permissions=None if is_owner else (membership.permissions if membership else None),
        ),
        "data": scoped,
        "version": (state.version or 0) if state else 0,
    }


@router.get("/{store_id}/members")
def list_store_members(
    store_id: str,
    auth: AuthContext = Depends(current_auth),
    db: Session = Depends(get_db),
):
    store = db.get(BusinessStore, store_id)
    if not store or store.user_id != auth.user.id:
        raise HTTPException(status_code=403, detail="Only the business owner can view store managers.")

    memberships = db.scalars(
        select(StoreMembership).where(
            StoreMembership.store_id == store.id,
            StoreMembership.is_active.is_(True),
        )
    ).all()

    items = []
    for m in memberships:
        member_user = db.get(User, m.member_user_id)
        items.append(
            {
                "id": m.id,
                "storeId": m.store_id,
                "memberUserId": m.member_user_id,
                "memberName": (
                    f"{member_user.first_name} {member_user.last_name}".strip()
                    if member_user
                    else "Manager"
                ),
                "memberOjaTag": member_user.oja_tag if member_user else "",
                "role": m.role,
                "permissions": m.permissions,
                "createdAt": m.created_at.isoformat() if m.created_at else None,
            }
        )
    return {"members": items}


@router.post("/{store_id}/members")
def add_store_member(
    store_id: str,
    payload: StoreMemberCreatePayload,
    auth: AuthContext = Depends(current_auth_csrf),
    db: Session = Depends(get_db),
):
    store = db.get(BusinessStore, store_id)
    if not store or store.user_id != auth.user.id:
        raise HTTPException(status_code=403, detail="Only the business owner can assign store managers.")

    ident = sanitize_text(payload.identifier, 64).strip()
    target = db.scalar(
        select(User).where(
            (User.oja_tag == ident) | (User.phone == ident)
        )
    )
    if not target:
        raise HTTPException(status_code=404, detail="No OjaFlow user found with that OjaTag or phone.")
    if target.id == auth.user.id:
        raise HTTPException(status_code=400, detail="You are already the owner of this store.")

    allowed_keys = ("view", "sales", "expenses", "inventory", "debts", "reports", "settings")
    perms = {
        k: bool(payload.permissions.get(k, k in ("view", "sales", "inventory")))
        for k in allowed_keys
    }
    perms["view"] = True

    existing = db.scalar(
        select(StoreMembership).where(
            StoreMembership.store_id == store.id,
            StoreMembership.member_user_id == target.id,
        )
    )
    if existing:
        existing.is_active = True
        existing.permissions = perms
        db.commit()
        db.refresh(existing)
        member = existing
    else:
        member = StoreMembership(
            store_id=store.id,
            business_id=store.business_id,
            owner_user_id=auth.user.id,
            member_user_id=target.id,
            role="manager",
            permissions=perms,
            is_active=True,
        )
        db.add(member)
        db.commit()
        db.refresh(member)

    return {
        "member": {
            "id": member.id,
            "storeId": member.store_id,
            "memberUserId": member.member_user_id,
            "memberName": f"{target.first_name} {target.last_name}".strip(),
            "memberOjaTag": target.oja_tag or "",
            "role": member.role,
            "permissions": member.permissions,
        }
    }


@router.delete("/{store_id}/members/{member_id}")
def revoke_store_member(
    store_id: str,
    member_id: str,
    auth: AuthContext = Depends(current_auth_csrf),
    db: Session = Depends(get_db),
):
    store = db.get(BusinessStore, store_id)
    if not store or store.user_id != auth.user.id:
        raise HTTPException(status_code=403, detail="Only the business owner can revoke store access.")

    member = db.get(StoreMembership, member_id)
    if not member or member.store_id != store.id:
        raise HTTPException(status_code=404, detail="Store manager membership not found.")

    member.is_active = False
    db.commit()
    return {"ok": True}
