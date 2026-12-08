import csv
import io
import json
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import (
    AccessAuditLog,
    AuditorAccessGrant,
    Business,
    BusinessStore,
    StoreState,
    User,
    now_utc,
)
from ..security import AuthContext, current_auth, current_auth_csrf, sanitize_text
from ..serializers import business_profile, normalize_store_data
from .stores import (
    STORE_SCOPED_COLLECTIONS,
    ensure_default_store_for_user,
    serialize_store,
)

router = APIRouter(prefix="/auditors", tags=["Auditor Access"])

ScopeType = Literal["stores", "business"]


def _record_audit_event(
    db: Session,
    *,
    owner_user_id: str,
    actor_user_id: str | None,
    grant_id: str | None,
    event_type: str,
    scope_summary: str,
    outcome: str = "allowed",
) -> None:
    entry = AccessAuditLog(
        owner_user_id=owner_user_id,
        actor_user_id=actor_user_id,
        grant_id=grant_id,
        event_type=event_type[:48],
        scope_summary=sanitize_text(scope_summary, 255),
        outcome=outcome[:24],
    )
    db.add(entry)
    db.commit()


def _serialize_grant(
    grant: AuditorAccessGrant,
    *,
    auditor_user: User | None,
    owner_business: Business | None,
    owner_stores: list[BusinessStore],
) -> dict[str, Any]:
    store_by_id = {s.id: s for s in owner_stores}
    authorized_ids = (
        [s.id for s in owner_stores]
        if grant.scope_type == "business"
        else [sid for sid in (grant.store_ids or []) if sid in store_by_id]
    )
    authorized_stores = [
        {"id": store_by_id[sid].id, "name": store_by_id[sid].name, "code": store_by_id[sid].code}
        for sid in authorized_ids
        if sid in store_by_id
    ]
    return {
        "id": grant.id,
        "ownerUserId": grant.owner_user_id,
        "businessName": owner_business.business_name if owner_business else "OjaFlow Business",
        "auditorUserId": grant.auditor_user_id,
        "auditorName": (
            f"{auditor_user.first_name} {auditor_user.last_name}".strip()
            if auditor_user
            else "Auditor"
        ),
        "auditorOjaTag": auditor_user.oja_tag if auditor_user else "",
        "role": "auditor",
        "readOnly": True,
        "scopeType": grant.scope_type,
        "storeIds": authorized_ids,
        "authorizedStores": authorized_stores,
        "allowExports": bool(grant.allow_exports),
        "status": grant.status,
        "createdAt": grant.created_at.isoformat() if grant.created_at else None,
        "acceptedAt": grant.accepted_at.isoformat() if grant.accepted_at else None,
        "revokedAt": grant.revoked_at.isoformat() if grant.revoked_at else None,
    }


def _validate_owner_scope(
    db: Session,
    owner_user: User,
    scope_type: ScopeType,
    requested_store_ids: list[str],
) -> tuple[str, list[str]]:
    ensure_default_store_for_user(db, owner_user)
    owned_stores = db.scalars(
        select(BusinessStore).where(BusinessStore.user_id == owner_user.id)
    ).all()
    owned_ids = {s.id for s in owned_stores}

    if scope_type == "business":
        return "business", []

    cleaned_ids = []
    for raw_id in requested_store_ids:
        sid = str(raw_id or "").strip()
        if not sid:
            continue
        if sid not in owned_ids:
            raise HTTPException(
                status_code=403,
                detail="One or more selected stores do not belong to your business.",
            )
        if sid not in cleaned_ids:
            cleaned_ids.append(sid)

    if not cleaned_ids:
        raise HTTPException(
            status_code=400,
            detail="Select at least one store, or explicitly choose business-wide access.",
        )
    return "stores", cleaned_ids


def _resolve_active_grant_and_scope(
    db: Session,
    grant_id: str,
    auditor_user: User,
    requested_store_id: str | None = None,
) -> tuple[AuditorAccessGrant, User, list[BusinessStore], set[str]]:
    grant = db.get(AuditorAccessGrant, grant_id)
    if not grant:
        raise HTTPException(status_code=404, detail="Auditor access grant not found.")

    if grant.auditor_user_id != auditor_user.id:
        _record_audit_event(
            db,
            owner_user_id=grant.owner_user_id,
            actor_user_id=auditor_user.id,
            grant_id=grant.id,
            event_type="access_denied",
            scope_summary="Cross-user auditor grant access attempt",
            outcome="denied",
        )
        raise HTTPException(status_code=403, detail="Unauthorized auditor access.")

    if grant.status != "active":
        _record_audit_event(
            db,
            owner_user_id=grant.owner_user_id,
            actor_user_id=auditor_user.id,
            grant_id=grant.id,
            event_type="access_denied",
            scope_summary=f"Attempted read on {grant.status} grant",
            outcome="denied",
        )
        raise HTTPException(
            status_code=403,
            detail=f"Auditor access is currently {grant.status}.",
        )

    owner_user = db.get(User, grant.owner_user_id)
    if not owner_user:
        raise HTTPException(status_code=404, detail="Business owner account not found.")

    ensure_default_store_for_user(db, owner_user)
    owner_stores = db.scalars(
        select(BusinessStore)
        .where(BusinessStore.user_id == owner_user.id)
        .order_by(BusinessStore.is_default.desc(), BusinessStore.created_at.asc())
    ).all()

    if grant.scope_type == "business":
        allowed_stores = list(owner_stores)
    else:
        allowed_set = set(grant.store_ids or [])
        allowed_stores = [s for s in owner_stores if s.id in allowed_set]

    allowed_ids = {s.id for s in allowed_stores}
    if not allowed_ids:
        raise HTTPException(status_code=403, detail="No authorized stores remain on this grant.")

    if requested_store_id and requested_store_id != "all":
        if requested_store_id not in allowed_ids:
            _record_audit_event(
                db,
                owner_user_id=grant.owner_user_id,
                actor_user_id=auditor_user.id,
                grant_id=grant.id,
                event_type="access_denied",
                scope_summary=f"Requested unauthorized store {requested_store_id}",
                outcome="denied",
            )
            raise HTTPException(
                status_code=403,
                detail="You are not authorized to inspect that store.",
            )
        target_ids = {requested_store_id}
    else:
        target_ids = allowed_ids

    return grant, owner_user, allowed_stores, target_ids


def _filter_state_for_auditor(
    raw_data: dict[str, Any] | None,
    *,
    target_store_ids: set[str],
    default_store_id: str,
    is_business_wide: bool,
) -> dict[str, list[Any]]:
    normalized = normalize_store_data(raw_data)
    filtered: dict[str, list[Any]] = {}

    referenced_customer_ids: set[str] = set()
    referenced_customer_names: set[str] = set()

    for key in STORE_SCOPED_COLLECTIONS:
        items: list[Any] = []
        for item in normalized[key]:
            if not isinstance(item, dict):
                continue
            item_store = str(item.get("storeId") or "").strip() or default_store_id
            if item_store in target_store_ids:
                items.append(item)
                if item.get("customerId"):
                    referenced_customer_ids.add(str(item["customerId"]))
                if item.get("customer"):
                    referenced_customer_names.add(str(item["customer"]).strip().lower())
                if item.get("customerName"):
                    referenced_customer_names.add(str(item["customerName"]).strip().lower())
        filtered[key] = items

    if is_business_wide:
        filtered["customers"] = list(normalized["customers"])
    else:
        filtered["customers"] = [
            c
            for c in normalized["customers"]
            if isinstance(c, dict)
            and (
                str(c.get("id") or "") in referenced_customer_ids
                or str(c.get("name") or "").strip().lower() in referenced_customer_names
            )
        ]

    return filtered


class AuditorInvitePayload(BaseModel):
    identifier: str = Field(min_length=3, max_length=64)
    scopeType: ScopeType = "stores"
    storeIds: list[str] = Field(default_factory=list)
    allowExports: bool = False


class AuditorScopeUpdatePayload(BaseModel):
    scopeType: ScopeType | None = None
    storeIds: list[str] | None = None
    allowExports: bool | None = None


@router.get("/grants")
def list_owner_auditor_grants(
    auth: AuthContext = Depends(current_auth),
    db: Session = Depends(get_db),
):
    ensure_default_store_for_user(db, auth.user)
    owner_business = db.scalar(select(Business).where(Business.user_id == auth.user.id))
    owner_stores = db.scalars(
        select(BusinessStore).where(BusinessStore.user_id == auth.user.id)
    ).all()
    grants = db.scalars(
        select(AuditorAccessGrant)
        .where(AuditorAccessGrant.owner_user_id == auth.user.id)
        .order_by(AuditorAccessGrant.created_at.desc())
    ).all()

    return {
        "grants": [
            _serialize_grant(
                g,
                auditor_user=db.get(User, g.auditor_user_id),
                owner_business=owner_business,
                owner_stores=owner_stores,
            )
            for g in grants
        ]
    }


@router.post("/grants")
def invite_auditor(
    payload: AuditorInvitePayload,
    auth: AuthContext = Depends(current_auth_csrf),
    db: Session = Depends(get_db),
):
    ident = sanitize_text(payload.identifier, 64).strip()
    target = db.scalar(
        select(User).where((User.oja_tag == ident) | (User.phone == ident))
    )
    if not target:
        raise HTTPException(
            status_code=404,
            detail="No active OjaFlow user found with that OjaTag or phone number.",
        )
    if not target.is_active:
        raise HTTPException(status_code=400, detail="Target account is inactive.")
    if target.id == auth.user.id:
        raise HTTPException(status_code=400, detail="You cannot invite yourself as an auditor.")

    scope_type, valid_store_ids = _validate_owner_scope(
        db, auth.user, payload.scopeType, payload.storeIds
    )
    owner_business = db.scalar(select(Business).where(Business.user_id == auth.user.id))
    owner_stores = db.scalars(
        select(BusinessStore).where(BusinessStore.user_id == auth.user.id)
    ).all()

    # Check for existing pending or active grant for this auditor
    existing = db.scalar(
        select(AuditorAccessGrant).where(
            AuditorAccessGrant.owner_user_id == auth.user.id,
            AuditorAccessGrant.auditor_user_id == target.id,
            AuditorAccessGrant.status.in_(["pending", "active"]),
        )
    )
    if existing:
        raise HTTPException(
            status_code=409,
            detail="This user already has a pending or active auditor grant. Edit their scope instead.",
        )

    grant = AuditorAccessGrant(
        owner_user_id=auth.user.id,
        business_id=owner_business.id if owner_business else None,
        auditor_user_id=target.id,
        scope_type=scope_type,
        store_ids=valid_store_ids,
        allow_exports=bool(payload.allowExports),
        status="pending",
    )
    db.add(grant)
    db.commit()
    db.refresh(grant)

    _record_audit_event(
        db,
        owner_user_id=auth.user.id,
        actor_user_id=auth.user.id,
        grant_id=grant.id,
        event_type="auditor_invited",
        scope_summary=f"scope={scope_type}, stores={len(valid_store_ids)}, exports={grant.allow_exports}",
    )

    return {
        "grant": _serialize_grant(
            grant,
            auditor_user=target,
            owner_business=owner_business,
            owner_stores=owner_stores,
        )
    }


@router.put("/grants/{grant_id}")
def update_auditor_grant(
    grant_id: str,
    payload: AuditorScopeUpdatePayload,
    auth: AuthContext = Depends(current_auth_csrf),
    db: Session = Depends(get_db),
):
    grant = db.get(AuditorAccessGrant, grant_id)
    if not grant or grant.owner_user_id != auth.user.id:
        raise HTTPException(
            status_code=403,
            detail="Only the business owner can modify auditor access.",
        )
    if grant.status == "revoked":
        raise HTTPException(
            status_code=400,
            detail="Cannot edit a revoked grant. Create a new invitation instead.",
        )

    next_scope_type: ScopeType = payload.scopeType or (
        "business" if grant.scope_type == "business" else "stores"
    )
    next_store_ids = (
        payload.storeIds
        if payload.storeIds is not None
        else list(grant.store_ids or [])
    )
    validated_type, validated_ids = _validate_owner_scope(
        db, auth.user, next_scope_type, next_store_ids
    )
    grant.scope_type = validated_type
    grant.store_ids = validated_ids
    if payload.allowExports is not None:
        grant.allow_exports = bool(payload.allowExports)
    db.commit()
    db.refresh(grant)

    _record_audit_event(
        db,
        owner_user_id=auth.user.id,
        actor_user_id=auth.user.id,
        grant_id=grant.id,
        event_type="scope_updated",
        scope_summary=f"scope={validated_type}, stores={len(validated_ids)}, exports={grant.allow_exports}",
    )

    owner_business = db.scalar(select(Business).where(Business.user_id == auth.user.id))
    owner_stores = db.scalars(
        select(BusinessStore).where(BusinessStore.user_id == auth.user.id)
    ).all()
    return {
        "grant": _serialize_grant(
            grant,
            auditor_user=db.get(User, grant.auditor_user_id),
            owner_business=owner_business,
            owner_stores=owner_stores,
        )
    }


@router.post("/grants/{grant_id}/revoke")
def revoke_auditor_grant(
    grant_id: str,
    auth: AuthContext = Depends(current_auth_csrf),
    db: Session = Depends(get_db),
):
    grant = db.get(AuditorAccessGrant, grant_id)
    if not grant or grant.owner_user_id != auth.user.id:
        raise HTTPException(
            status_code=403,
            detail="Only the business owner can revoke auditor access.",
        )

    grant.status = "revoked"
    grant.revoked_at = now_utc()
    db.commit()

    _record_audit_event(
        db,
        owner_user_id=auth.user.id,
        actor_user_id=auth.user.id,
        grant_id=grant.id,
        event_type="access_revoked",
        scope_summary=f"Revoked auditor {grant.auditor_user_id}",
    )
    return {"ok": True}


@router.get("/audit-log")
def get_owner_audit_log(
    auth: AuthContext = Depends(current_auth),
    db: Session = Depends(get_db),
):
    logs = db.scalars(
        select(AccessAuditLog)
        .where(AccessAuditLog.owner_user_id == auth.user.id)
        .order_by(AccessAuditLog.created_at.desc())
        .limit(100)
    ).all()

    return {
        "events": [
            {
                "id": row.id,
                "grantId": row.grant_id,
                "actorUserId": row.actor_user_id,
                "eventType": row.event_type,
                "scopeSummary": row.scope_summary,
                "outcome": row.outcome,
                "createdAt": row.created_at.isoformat() if row.created_at else None,
            }
            for row in logs
        ]
    }


@router.delete("/audit-log/{event_id}")
@router.put("/audit-log/{event_id}")
def block_audit_log_mutation(
    event_id: str,
    _auth: AuthContext = Depends(current_auth_csrf),
):
    raise HTTPException(
        status_code=403,
        detail="Access audit trail records are append-only and cannot be modified or deleted.",
    )


@router.get("/my-access")
def list_my_auditor_engagements(
    auth: AuthContext = Depends(current_auth),
    db: Session = Depends(get_db),
):
    grants = db.scalars(
        select(AuditorAccessGrant)
        .where(
            AuditorAccessGrant.auditor_user_id == auth.user.id,
            AuditorAccessGrant.status.in_(["pending", "active"]),
        )
        .order_by(AuditorAccessGrant.created_at.desc())
    ).all()

    items = []
    for g in grants:
        owner_business = db.scalar(
            select(Business).where(Business.user_id == g.owner_user_id)
        )
        owner_stores = db.scalars(
            select(BusinessStore).where(BusinessStore.user_id == g.owner_user_id)
        ).all()
        items.append(
            _serialize_grant(
                g,
                auditor_user=auth.user,
                owner_business=owner_business,
                owner_stores=owner_stores,
            )
        )
    return {"engagements": items}


@router.post("/my-access/{grant_id}/accept")
def accept_auditor_invitation(
    grant_id: str,
    auth: AuthContext = Depends(current_auth_csrf),
    db: Session = Depends(get_db),
):
    grant = db.get(AuditorAccessGrant, grant_id)
    if not grant or grant.auditor_user_id != auth.user.id:
        raise HTTPException(status_code=403, detail="Invitation not found for your account.")
    if grant.status != "pending":
        raise HTTPException(
            status_code=400,
            detail=f"Invitation cannot be accepted because it is {grant.status}.",
        )

    grant.status = "active"
    grant.accepted_at = now_utc()
    db.commit()

    _record_audit_event(
        db,
        owner_user_id=grant.owner_user_id,
        actor_user_id=auth.user.id,
        grant_id=grant.id,
        event_type="auditor_accepted",
        scope_summary=f"scope={grant.scope_type}, stores={len(grant.store_ids or [])}",
    )
    return {"ok": True}


@router.post("/my-access/{grant_id}/decline")
def decline_auditor_invitation(
    grant_id: str,
    auth: AuthContext = Depends(current_auth_csrf),
    db: Session = Depends(get_db),
):
    grant = db.get(AuditorAccessGrant, grant_id)
    if not grant or grant.auditor_user_id != auth.user.id:
        raise HTTPException(status_code=403, detail="Invitation not found for your account.")
    if grant.status != "pending":
        raise HTTPException(status_code=400, detail="Only pending invitations can be declined.")

    grant.status = "declined"
    db.commit()

    _record_audit_event(
        db,
        owner_user_id=grant.owner_user_id,
        actor_user_id=auth.user.id,
        grant_id=grant.id,
        event_type="auditor_declined",
        scope_summary="Auditor declined invitation",
    )
    return {"ok": True}


@router.get("/workspace/{grant_id}")
def read_auditor_workspace(
    grant_id: str,
    storeId: str | None = Query(default=None),
    auth: AuthContext = Depends(current_auth),
    db: Session = Depends(get_db),
):
    grant, owner_user, allowed_stores, target_ids = _resolve_active_grant_and_scope(
        db, grant_id, auth.user, storeId
    )
    default_store = ensure_default_store_for_user(db, owner_user)
    owner_business = db.scalar(select(Business).where(Business.user_id == owner_user.id))
    state = db.get(StoreState, owner_user.id)

    scoped_data = _filter_state_for_auditor(
        state.data if state else None,
        target_store_ids=target_ids,
        default_store_id=default_store.id,
        is_business_wide=(grant.scope_type == "business" and (not storeId or storeId == "all")),
    )

    _record_audit_event(
        db,
        owner_user_id=grant.owner_user_id,
        actor_user_id=auth.user.id,
        grant_id=grant.id,
        event_type="records_viewed",
        scope_summary=f"storeFilter={storeId or 'authorized'}, stores={len(target_ids)}",
    )

    return {
        "readOnly": True,
        "role": "auditor",
        "business": business_profile(owner_business),
        "grant": _serialize_grant(
            grant,
            auditor_user=auth.user,
            owner_business=owner_business,
            owner_stores=allowed_stores,
        ),
        "authorizedStores": [
            serialize_store(
                s,
                role="auditor",
                permissions={
                    "view": True,
                    "sales": False,
                    "expenses": False,
                    "inventory": False,
                    "debts": False,
                    "reports": True,
                    "settings": False,
                },
            )
            for s in allowed_stores
        ],
        "data": scoped_data,
    }


@router.post("/workspace/{grant_id}")
@router.put("/workspace/{grant_id}")
@router.delete("/workspace/{grant_id}")
def block_auditor_workspace_mutation(
    grant_id: str,
    auth: AuthContext = Depends(current_auth_csrf),
    db: Session = Depends(get_db),
):
    grant = db.get(AuditorAccessGrant, grant_id)
    if grant:
        _record_audit_event(
            db,
            owner_user_id=grant.owner_user_id,
            actor_user_id=auth.user.id,
            grant_id=grant.id,
            event_type="mutation_blocked",
            scope_summary="Blocked write attempt against read-only auditor workspace",
            outcome="denied",
        )
    raise HTTPException(
        status_code=403,
        detail="Auditor access is strictly read-only. Modifications are not permitted.",
    )


@router.get("/workspace/{grant_id}/export")
def export_auditor_scoped_records(
    grant_id: str,
    format: Literal["json", "csv"] = Query(default="json"),
    storeId: str | None = Query(default=None),
    auth: AuthContext = Depends(current_auth),
    db: Session = Depends(get_db),
):
    grant, owner_user, allowed_stores, target_ids = _resolve_active_grant_and_scope(
        db, grant_id, auth.user, storeId
    )
    if not grant.allow_exports:
        _record_audit_event(
            db,
            owner_user_id=grant.owner_user_id,
            actor_user_id=auth.user.id,
            grant_id=grant.id,
            event_type="access_denied",
            scope_summary="Export attempted without allowExports permission",
            outcome="denied",
        )
        raise HTTPException(
            status_code=403,
            detail="Export permission has not been granted by the business owner.",
        )

    default_store = ensure_default_store_for_user(db, owner_user)
    owner_business = db.scalar(select(Business).where(Business.user_id == owner_user.id))
    state = db.get(StoreState, owner_user.id)

    scoped_data = _filter_state_for_auditor(
        state.data if state else None,
        target_store_ids=target_ids,
        default_store_id=default_store.id,
        is_business_wide=(grant.scope_type == "business" and (not storeId or storeId == "all")),
    )

    _record_audit_event(
        db,
        owner_user_id=grant.owner_user_id,
        actor_user_id=auth.user.id,
        grant_id=grant.id,
        event_type="export_downloaded",
        scope_summary=f"format={format}, storeFilter={storeId or 'authorized'}, stores={len(target_ids)}",
    )

    if format == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["recordType", "id", "storeId", "nameOrItem", "amountOrTotal", "createdAt"])
        for s in scoped_data["sales"]:
            writer.writerow(["sale", s.get("id"), s.get("storeId"), s.get("itemName"), s.get("total"), s.get("createdAt")])
        for e in scoped_data["expenses"]:
            writer.writerow(["expense", e.get("id"), e.get("storeId"), e.get("description"), e.get("amount"), e.get("createdAt")])
        for p in scoped_data["products"]:
            writer.writerow(["product", p.get("id"), p.get("storeId"), p.get("name"), p.get("sellingPrice"), p.get("createdAt")])
        for d in scoped_data["debts"]:
            writer.writerow(["debt", d.get("id"), d.get("storeId"), d.get("name"), d.get("amount"), d.get("createdAt")])
        for inv in scoped_data["invoices"]:
            writer.writerow(["invoice", inv.get("id"), inv.get("storeId"), inv.get("invoiceNumber"), inv.get("total"), inv.get("createdAt")])
        return PlainTextResponse(content=buf.getvalue(), media_type="text/csv; charset=utf-8")

    return {
        "exportedByRole": "auditor",
        "readOnly": True,
        "scopeType": grant.scope_type,
        "authorizedStoreIds": sorted(target_ids),
        "business": business_profile(owner_business),
        "data": scoped_data,
    }
