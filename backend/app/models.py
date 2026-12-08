from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import (
    Mapped,
    mapped_column,
    relationship,
)

from .database import Base


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def uuid_str() -> str:
    return str(uuid4())


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=uuid_str,
    )

    phone: Mapped[str] = mapped_column(
        String(20),
        unique=True,
        index=True,
    )

    oja_tag: Mapped[str | None] = mapped_column(
        String(20),
        unique=True,
        index=True,
        nullable=True,
    )

    first_name: Mapped[str] = mapped_column(String(80))

    last_name: Mapped[str] = mapped_column(String(80))

    other_name: Mapped[str | None] = mapped_column(
        String(80),
        nullable=True,
    )

    preferred_language: Mapped[str] = mapped_column(
        String(10),
        default="en",
    )

    password_hash: Mapped[str] = mapped_column(Text)

    security_question: Mapped[str | None] = mapped_column(
        String(255),
        nullable=True,
    )

    security_answer_hash: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    onboarding_completed: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
    )

    business_profile_completed: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
    )

    getting_started_seen_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        default=None,
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
    )

    failed_pin_attempts: Mapped[int] = mapped_column(
        Integer,
        default=0,
    )

    locked_until_epoch: Mapped[int | None] = mapped_column(
        Integer,
        nullable=True,
    )

    failed_recovery_attempts: Mapped[int] = mapped_column(
        Integer,
        default=0,
    )

    recovery_locked_until_epoch: Mapped[int | None] = mapped_column(
        Integer,
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
        onupdate=now_utc,
    )

    business: Mapped["Business | None"] = relationship(
        back_populates="user",
        uselist=False,
        cascade="all, delete-orphan",
    )

    store: Mapped["StoreState | None"] = relationship(
        back_populates="user",
        uselist=False,
        cascade="all, delete-orphan",
    )


class Business(Base):
    __tablename__ = "businesses"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=uuid_str,
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey(
            "users.id",
            ondelete="CASCADE",
        ),
        unique=True,
        index=True,
    )

    business_name: Mapped[str] = mapped_column(String(160))

    category: Mapped[str] = mapped_column(String(120))

    phone: Mapped[str] = mapped_column(String(30))

    address: Mapped[str] = mapped_column(String(255))

    currency: Mapped[str] = mapped_column(
        String(10),
        default="NGN",
    )

    logo_url: Mapped[str | None] = mapped_column(
        String(255),
        nullable=True,
        default=None,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
        onupdate=now_utc,
    )

    user: Mapped[User] = relationship(back_populates="business")


class BusinessStore(Base):
    __tablename__ = "business_stores"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=uuid_str,
    )

    business_id: Mapped[str | None] = mapped_column(
        ForeignKey(
            "businesses.id",
            ondelete="CASCADE",
        ),
        nullable=True,
        index=True,
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey(
            "users.id",
            ondelete="CASCADE",
        ),
        index=True,
    )

    name: Mapped[str] = mapped_column(String(120))

    code: Mapped[str] = mapped_column(
        String(24),
        default="MAIN",
    )

    address: Mapped[str] = mapped_column(
        String(255),
        default="",
    )

    phone: Mapped[str] = mapped_column(
        String(30),
        default="",
    )

    is_default: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
        onupdate=now_utc,
    )


class StoreMembership(Base):
    __tablename__ = "store_memberships"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=uuid_str,
    )

    store_id: Mapped[str] = mapped_column(
        ForeignKey(
            "business_stores.id",
            ondelete="CASCADE",
        ),
        index=True,
    )

    business_id: Mapped[str | None] = mapped_column(
        ForeignKey(
            "businesses.id",
            ondelete="CASCADE",
        ),
        nullable=True,
        index=True,
    )

    owner_user_id: Mapped[str] = mapped_column(
        ForeignKey(
            "users.id",
            ondelete="CASCADE",
        ),
        index=True,
    )

    member_user_id: Mapped[str] = mapped_column(
        ForeignKey(
            "users.id",
            ondelete="CASCADE",
        ),
        index=True,
    )

    role: Mapped[str] = mapped_column(
        String(24),
        default="manager",
    )

    permissions: Mapped[dict] = mapped_column(
        JSON,
        default=lambda: {
            "view": True,
            "sales": True,
            "expenses": True,
            "inventory": True,
            "debts": False,
            "reports": False,
            "settings": False,
        },
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
        onupdate=now_utc,
    )


class AuditorAccessGrant(Base):
    __tablename__ = "auditor_access_grants"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=uuid_str,
    )

    owner_user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
    )

    business_id: Mapped[str | None] = mapped_column(
        ForeignKey("businesses.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )

    auditor_user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
    )

    # "stores" (explicit store list, default) or "business" (explicit business-wide)
    scope_type: Mapped[str] = mapped_column(
        String(24),
        default="stores",
    )

    store_ids: Mapped[list] = mapped_column(
        JSON,
        default=list,
    )

    allow_exports: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
    )

    # "pending" | "active" | "revoked" | "declined"
    status: Mapped[str] = mapped_column(
        String(24),
        default="pending",
        index=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
    )

    accepted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        default=None,
    )

    revoked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        default=None,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
        onupdate=now_utc,
    )


class AccessAuditLog(Base):
    __tablename__ = "access_audit_logs"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=uuid_str,
    )

    owner_user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
    )

    actor_user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    grant_id: Mapped[str | None] = mapped_column(
        String(36),
        nullable=True,
        index=True,
    )

    event_type: Mapped[str] = mapped_column(String(48), index=True)

    scope_summary: Mapped[str] = mapped_column(String(255), default="")

    outcome: Mapped[str] = mapped_column(String(24), default="allowed")

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
        index=True,
    )


class StoreState(Base):
    __tablename__ = "store_states"

    user_id: Mapped[str] = mapped_column(
        ForeignKey(
            "users.id",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )

    data: Mapped[dict] = mapped_column(
        JSON,
        default=lambda: {
            "products": [],
            "sales": [],
            "expenses": [],
            "debts": [],
            "customers": [],
            "invoices": [],
        },
    )

    version: Mapped[int] = mapped_column(
        Integer,
        default=0,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
        onupdate=now_utc,
    )

    user: Mapped[User] = relationship(back_populates="store")


class OtpChallenge(Base):
    __tablename__ = "otp_challenges"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=uuid_str,
    )

    user_id: Mapped[str | None] = mapped_column(
        ForeignKey(
            "users.id",
            ondelete="CASCADE",
        ),
        nullable=True,
        index=True,
    )

    phone: Mapped[str] = mapped_column(
        String(20),
        index=True,
    )

    purpose: Mapped[str] = mapped_column(
        String(30),
        index=True,
    )

    provider_ref: Mapped[str | None] = mapped_column(
        String(120),
        nullable=True,
    )

    dev_code_hash: Mapped[str | None] = mapped_column(
        String(128),
        nullable=True,
    )

    payload: Mapped[dict] = mapped_column(
        JSON,
        default=dict,
    )

    expires_at_epoch: Mapped[int] = mapped_column(Integer)

    attempts: Mapped[int] = mapped_column(
        Integer,
        default=0,
    )

    verified: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
    )


class SupportTicket(Base):
    __tablename__ = "support_tickets"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=uuid_str,
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey(
            "users.id",
            ondelete="CASCADE",
        ),
        index=True,
    )

    category: Mapped[str] = mapped_column(String(80))

    subject: Mapped[str] = mapped_column(String(180))

    message: Mapped[str] = mapped_column(Text)

    status: Mapped[str] = mapped_column(
        String(30),
        default="open",
    )

    admin_reply: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    replied_by: Mapped[str | None] = mapped_column(
        String(120),
        nullable=True,
    )

    replied_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
    )


class AdminUser(Base):
    __tablename__ = "admin_users"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=uuid_str,
    )

    email: Mapped[str] = mapped_column(
        String(160),
        unique=True,
        index=True,
    )

    role: Mapped[str] = mapped_column(
        String(24),
        default="admin",
    )

    password_hash: Mapped[str] = mapped_column(Text)

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
    )

    failed_login_attempts: Mapped[int] = mapped_column(
        Integer,
        default=0,
    )

    locked_until_epoch: Mapped[int | None] = mapped_column(
        Integer,
        nullable=True,
    )

    last_login_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
        onupdate=now_utc,
    )


class UserNotification(Base):
    __tablename__ = "user_notifications"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=uuid_str,
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey(
            "users.id",
            ondelete="CASCADE",
        ),
        index=True,
    )

    ticket_id: Mapped[str | None] = mapped_column(
        ForeignKey(
            "support_tickets.id",
            ondelete="SET NULL",
        ),
        nullable=True,
        index=True,
    )

    kind: Mapped[str] = mapped_column(
        String(40),
        default="support_reply",
    )

    title: Mapped[str] = mapped_column(String(180))

    message: Mapped[str] = mapped_column(Text)

    is_read: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        index=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
    )


class SystemBroadcast(Base):
    __tablename__ = "system_broadcasts"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=uuid_str,
    )

    kind: Mapped[str] = mapped_column(
        String(32),
        default="update",
    )

    title: Mapped[str] = mapped_column(String(180))

    message: Mapped[str] = mapped_column(Text)

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        index=True,
    )

    updated_by: Mapped[str | None] = mapped_column(
        String(160),
        nullable=True,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=now_utc,
        onupdate=now_utc,
    )
