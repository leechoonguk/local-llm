# ============================================================
# Imports
# ============================================================

import uuid
from typing import Any
from uuid import uuid4

from sqlalchemy import JSON, Boolean, CheckConstraint, String, UniqueConstraint, Uuid, true
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import AuditMixin, Base


# ============================================================
# Classes
# ============================================================


class Component(Base, AuditMixin):
    """One entry of the json-render catalog the chat agent composes its answers from.

    Two kinds, told apart by who owns the rendering:

    - `PRIMITIVE` - a React component the frontend registry implements
      (`Card`, `Table`, `Metric`). The row carries what the model is told about
      it - its props as JSON Schema and its slots - and the code is the
      registry key. Seeded with the registry; an operator edits the wording
      and `enabled`, never the props (the registry would not follow).
    - `COMPOSITE` - a fragment of primitives an operator authors here: `spec`
      is a json-render spec whose values may be `{"$param": "<prop>"}`, filled
      from the props the model passes. The server expands it into primitives
      before the stream reaches the browser, so the frontend only ever renders
      primitives and a stored message stays renderable after the composite
      changes.

    `accepts` names the tool output model a composite is built for
    (`LibraryTitleReadResponse`): given a result of that model, the model reaches
    for this one element instead of assembling a table by hand.
    """

    __tablename__ = "component"
    __table_args__ = (
        UniqueConstraint("code", name="uq_component_code"),
        CheckConstraint("kind IN ('PRIMITIVE', 'COMPOSITE')", name="ck_component_kind"),
        # The template is what a composite is; a primitive has none to expand.
        CheckConstraint(
            "(kind = 'COMPOSITE') = (spec IS NOT NULL)", name="ck_component_composite_spec"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    code: Mapped[str] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(16))
    description: Mapped[str] = mapped_column(String(1024))
    props_schema: Mapped[dict[str, Any]] = mapped_column(JSON)
    slots: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")
    # `none_as_null` because the CHECK reads SQL NULL: without it a primitive
    # stores the JSON literal `null`, which is not NULL, and the pairing refuses it.
    spec: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), default=None)
    accepts: Mapped[str | None] = mapped_column(String(128), default=None)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
