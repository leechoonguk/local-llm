# ============================================================
# Imports
# ============================================================

import uuid
from datetime import datetime
from uuid import uuid4

from sqlalchemy import Boolean, DateTime, String, Text, Uuid, false
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import AuditMixin, Base


# ============================================================
# Constants
# ============================================================

# Wider than any real plate on purpose: the request file creates its row with a
# `{{$guid}}` plate (36 characters) so a re-run never collides on the unique index.
PLATE_LENGTH = 40


# ============================================================
# Classes
# ============================================================


class Vehicle(Base, AuditMixin):
    """An operations car the team books for site visits.

    Owned by the organisation, not by a user, so no row is scoped to a caller.
    `grounded` is the state that needs action — the list puts those rows first.
    `inspected_at` is `NULL` until the first inspection, never a sentinel date.
    """

    __tablename__ = "vehicle"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    plate: Mapped[str] = mapped_column(String(PLATE_LENGTH), unique=True, index=True)
    note: Mapped[str] = mapped_column(Text)
    grounded: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    inspected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
