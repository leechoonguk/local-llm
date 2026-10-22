"""create baseline schema

Every table the models declare, plus the schema the agent's checkpointer keeps
its threads in - the whole of the schema history squashed into one revision.

Why one revision: the chain that built this schema carried the history of a
domain this sandbox no longer ships, and every later reader paid for it. The
squash keeps the result and drops the walk. Revisions 1-6 are the baseline
(rule://backend-migrations): one revision here may create many tables.

`agent_checkpoint` names a schema and no table: its tables are the library's
own (`langgraph-checkpoint-postgres`, pinned), created and migrated by its
`setup()`, and a schema autogenerate does not read keeps them from being
proposed for a drop.

Revision ID: 1
Revises:
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "1"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CHECKPOINT_SCHEMA = "agent_checkpoint"


def upgrade() -> None:
    """Create every table, then the checkpointer's schema."""
    op.create_table(
        "agent_conversation",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("conversation_id", sa.String(length=64), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("conversation_id", name="uq_agent_conversation_conversation_id"),
    )
    op.create_table(
        "agent_prompt",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("code", sa.String(length=16), nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("rules", sa.Text(), nullable=False),
        sa.Column("active", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.CheckConstraint(
            "code IN ('AGENT', 'CHAT', 'REPORT', 'COLLECTOR')", name="ck_agent_prompt_code"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_table(
        "batch_schedule",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("code", sa.String(length=64), nullable=False),
        sa.Column("cron", sa.String(length=120), nullable=False),
        sa.Column("enabled", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_batch_schedule_code"), "batch_schedule", ["code"], unique=False)
    op.create_table(
        "component",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("code", sa.String(length=64), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("description", sa.String(length=1024), nullable=False),
        sa.Column("props_schema", sa.JSON(), nullable=False),
        sa.Column("slots", sa.JSON(), server_default="[]", nullable=False),
        sa.Column("spec", sa.JSON(none_as_null=True), nullable=True),
        sa.Column("accepts", sa.String(length=128), nullable=True),
        sa.Column("enabled", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.CheckConstraint(
            "(kind = 'COMPOSITE') = (spec IS NOT NULL)", name="ck_component_composite_spec"
        ),
        sa.CheckConstraint("kind IN ('PRIMITIVE', 'COMPOSITE')", name="ck_component_kind"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code", name="uq_component_code"),
    )
    op.create_table(
        "integration_provider",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("code", sa.String(length=64), nullable=False),
        sa.Column("display_name", sa.String(length=120), nullable=False),
        sa.Column("base_url", sa.String(length=2048), nullable=False),
        sa.Column("transport", sa.String(length=16), server_default="HTTP_JSON", nullable=False),
        sa.Column("bootstrap_path", sa.String(length=512), nullable=True),
        sa.Column("min_interval_ms", sa.Integer(), server_default="0", nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.CheckConstraint(
            "transport = 'HTML_FORM' OR bootstrap_path IS NULL",
            name="ck_integration_provider_bootstrap",
        ),
        sa.CheckConstraint(
            "transport IN ('HTTP_JSON', 'HTML_FORM')", name="ck_integration_provider_transport"
        ),
        sa.CheckConstraint("min_interval_ms >= 0", name="ck_integration_provider_min_interval"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code", name="uq_integration_provider_code"),
    )
    op.create_index(
        op.f("ix_integration_provider_code"), "integration_provider", ["code"], unique=False
    )
    op.create_table(
        "library_holding",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("isbn", sa.String(length=32), nullable=False),
        sa.Column("branch_code", sa.String(length=32), nullable=False),
        sa.Column("branch_name", sa.String(length=120), nullable=True),
        sa.Column("call_number", sa.String(length=120), nullable=True),
        sa.Column("title", sa.Text(), nullable=True),
        sa.Column("copy_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("available_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("isbn", "branch_code", name="uq_library_holding_natural_key"),
    )
    op.create_index(
        "ix_library_holding_branch_code", "library_holding", ["branch_code"], unique=False
    )
    op.create_index(op.f("ix_library_holding_isbn"), "library_holding", ["isbn"], unique=False)
    op.create_table(
        "library_ledger_holding",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("isbn", sa.String(length=32), nullable=False),
        sa.Column("branch_code", sa.String(length=32), nullable=False),
        sa.Column("branch_name", sa.String(length=120), nullable=True),
        sa.Column("call_number", sa.String(length=120), nullable=True),
        sa.Column("copy_count", sa.Integer(), nullable=True),
        sa.Column("available_count", sa.Integer(), nullable=True),
        sa.Column("source_updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("isbn", "branch_code", name="uq_library_ledger_holding_natural_key"),
    )
    op.create_index(
        op.f("ix_library_ledger_holding_isbn"), "library_ledger_holding", ["isbn"], unique=False
    )
    op.create_table(
        "library_ledger_loan_stat",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("isbn", sa.String(length=32), nullable=False),
        sa.Column("period", sa.String(length=8), nullable=False),
        sa.Column("loan_count", sa.Integer(), nullable=True),
        sa.Column("reservation_count", sa.Integer(), nullable=True),
        sa.Column("source_updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("isbn", "period", name="uq_library_ledger_loan_stat_natural_key"),
    )
    op.create_index(
        op.f("ix_library_ledger_loan_stat_isbn"), "library_ledger_loan_stat", ["isbn"], unique=False
    )
    op.create_table(
        "library_ledger_title",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("isbn", sa.String(length=32), nullable=False),
        sa.Column("title", sa.Text(), nullable=True),
        sa.Column("author", sa.Text(), nullable=True),
        sa.Column("publisher", sa.Text(), nullable=True),
        sa.Column("published_year", sa.String(length=16), nullable=True),
        sa.Column("subject_code", sa.String(length=16), nullable=True),
        sa.Column("language_code", sa.String(length=16), nullable=True),
        sa.Column("source_updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("isbn", name="uq_library_ledger_title_natural_key"),
    )
    op.create_table(
        "library_title",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("isbn", sa.String(length=32), nullable=False),
        sa.Column("title", sa.Text(), nullable=True),
        sa.Column("author", sa.Text(), nullable=True),
        sa.Column("publisher", sa.Text(), nullable=True),
        sa.Column("published_year", sa.String(length=16), nullable=True),
        sa.Column("subject_code", sa.String(length=16), nullable=True),
        sa.Column("language_code", sa.String(length=16), nullable=True),
        sa.Column("branch_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("copy_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("available_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("latest_period", sa.String(length=8), nullable=True),
        sa.Column("latest_loan_count", sa.Integer(), nullable=True),
        sa.Column("latest_reservation_count", sa.Integer(), nullable=True),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_library_title_author"), "library_title", ["author"], unique=False)
    op.create_index(op.f("ix_library_title_isbn"), "library_title", ["isbn"], unique=True)
    op.create_index(
        "ix_library_title_subject_code", "library_title", ["subject_code"], unique=False
    )
    op.create_table(
        "llm",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("code", sa.String(length=64), nullable=False),
        sa.Column("description", sa.String(length=512), nullable=True),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("base_url", sa.String(length=512), nullable=False),
        sa.Column("model", sa.String(length=128), nullable=False),
        sa.Column("api_token", sa.String(length=2048), nullable=True),
        sa.Column("timeout_ms", sa.Integer(), nullable=False),
        sa.Column("thinking_mode", sa.String(length=8), nullable=False),
        sa.Column(
            "reasoning_effort", sa.String(length=8), server_default="DEFAULT", nullable=False
        ),
        sa.Column("max_output_tokens", sa.Integer(), nullable=True),
        sa.Column("active", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.CheckConstraint(
            "provider IN ('OPENAI_COMPATIBLE', 'GEMINI', 'ANTHROPIC')", name="ck_llm_provider"
        ),
        sa.CheckConstraint(
            "reasoning_effort IN ('DEFAULT', 'LOW', 'MEDIUM', 'HIGH')",
            name="ck_llm_reasoning_effort",
        ),
        sa.CheckConstraint(
            "thinking_mode IN ('DEFAULT', 'ON', 'OFF')", name="ck_llm_thinking_mode"
        ),
        sa.CheckConstraint(
            "max_output_tokens IS NULL OR max_output_tokens > 0", name="ck_llm_max_output_tokens"
        ),
        sa.CheckConstraint("timeout_ms > 0", name="ck_llm_timeout"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code", name="uq_llm_code"),
    )
    op.create_table(
        "user",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("username", sa.String(length=50), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("hashed_password", sa.String(length=255), nullable=False),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_user_email"), "user", ["email"], unique=True)
    op.create_index(op.f("ix_user_username"), "user", ["username"], unique=True)
    op.create_table(
        "agent_run",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("subject", sa.JSON(none_as_null=True), nullable=True),
        sa.Column("conversation_id", sa.String(length=64), nullable=True),
        sa.Column("llm_id", sa.Uuid(), nullable=True),
        sa.Column("title", sa.String(length=200), nullable=True),
        sa.Column("todos", sa.JSON(), server_default="[]", nullable=False),
        sa.Column("report_spec", sa.JSON(none_as_null=True), nullable=True),
        sa.Column("stopped_by", sa.String(length=50), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("error_code", sa.String(length=64), nullable=True),
        sa.Column("error_detail", sa.String(length=512), nullable=True),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.CheckConstraint(
            "(status IN ('QUEUED', 'RUNNING')) = (finished_at IS NULL)",
            name="ck_agent_run_finished_at",
        ),
        sa.CheckConstraint(
            "status IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'STOPPED', 'INTERRUPTED')",
            name="ck_agent_run_status",
        ),
        sa.CheckConstraint("duration_ms IS NULL OR duration_ms >= 0", name="ck_agent_run_duration"),
        sa.ForeignKeyConstraint(["llm_id"], ["llm.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_agent_run_conversation_id"), "agent_run", ["conversation_id"], unique=False
    )
    op.create_index(op.f("ix_agent_run_llm_id"), "agent_run", ["llm_id"], unique=False)
    op.create_index(op.f("ix_agent_run_status"), "agent_run", ["status"], unique=False)
    op.create_table(
        "batch_run",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("batch_id", sa.Uuid(), nullable=True),
        sa.Column("code", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("trigger", sa.String(length=8), nullable=False),
        sa.Column("triggered_by", sa.String(length=50), nullable=False),
        sa.Column("stopped_by", sa.String(length=50), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("result", sa.Integer(), nullable=True),
        sa.Column("error_code", sa.String(length=64), nullable=True),
        sa.Column("error_detail", sa.String(length=512), nullable=True),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.CheckConstraint(
            "(status = 'RUNNING') = (finished_at IS NULL)", name="ck_batch_run_finished_at"
        ),
        sa.CheckConstraint(
            "status IN ('RUNNING', 'SUCCEEDED', 'FAILED', 'STOPPED', 'INTERRUPTED', 'SKIPPED')",
            name="ck_batch_run_status",
        ),
        sa.CheckConstraint("trigger IN ('CRON', 'MANUAL')", name="ck_batch_run_trigger"),
        sa.CheckConstraint("duration_ms IS NULL OR duration_ms >= 0", name="ck_batch_run_duration"),
        sa.ForeignKeyConstraint(["batch_id"], ["batch_schedule.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_batch_run_batch_id"), "batch_run", ["batch_id"], unique=False)
    op.create_index(
        "ix_batch_run_code_started_at", "batch_run", ["code", "started_at"], unique=False
    )
    op.create_table(
        "integration_operation",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("provider_id", sa.Uuid(), nullable=False),
        sa.Column("code", sa.String(length=64), nullable=False),
        sa.Column("method", sa.String(length=10), nullable=False),
        sa.Column("path_template", sa.String(length=2048), nullable=False),
        sa.Column("request_media_type", sa.String(length=120), nullable=True),
        sa.Column("response_format", sa.String(length=8), server_default="JSON", nullable=False),
        sa.Column("response_root", sa.String(length=512), nullable=True),
        sa.Column("page_size", sa.Integer(), server_default="100", nullable=False),
        sa.Column("segment_key", sa.String(length=64), nullable=True),
        sa.Column("segment_values", sa.JSON(none_as_null=True), nullable=True),
        sa.Column("connect_timeout_ms", sa.Integer(), nullable=False),
        sa.Column("read_timeout_ms", sa.Integer(), nullable=False),
        sa.Column("max_retries", sa.Integer(), nullable=False),
        sa.Column("retry_base_ms", sa.Integer(), nullable=False),
        sa.Column("retry_max_ms", sa.Integer(), nullable=False),
        sa.Column("idempotent", sa.Boolean(), nullable=False),
        sa.Column("request_schema", sa.JSON(), nullable=True),
        sa.Column("quota_codes", sa.JSON(), server_default="{}", nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.CheckConstraint(
            "response_format IN ('JSON', 'XML', 'HTML', 'CSV')",
            name="ck_integration_operation_response_format",
        ),
        sa.CheckConstraint(
            "response_root IS NULL OR response_format = 'HTML' OR response_root LIKE '/%'",
            name="ck_integration_operation_response_root",
        ),
        sa.CheckConstraint(
            "(segment_key IS NULL) = (segment_values IS NULL)",
            name="ck_integration_operation_segment",
        ),
        sa.CheckConstraint(
            "connect_timeout_ms > 0", name="ck_integration_operation_connect_timeout"
        ),
        sa.CheckConstraint("max_retries >= 0", name="ck_integration_operation_max_retries"),
        sa.CheckConstraint("page_size > 0", name="ck_integration_operation_page_size"),
        sa.CheckConstraint(
            "read_timeout_ms >= connect_timeout_ms", name="ck_integration_operation_read_timeout"
        ),
        sa.CheckConstraint("retry_base_ms > 0", name="ck_integration_operation_retry_base"),
        sa.CheckConstraint(
            "retry_max_ms >= retry_base_ms", name="ck_integration_operation_retry_max"
        ),
        sa.CheckConstraint(
            "segment_values IS NULL OR json_array_length(segment_values) > 0",
            name="ck_integration_operation_segment_values",
        ),
        sa.ForeignKeyConstraint(["provider_id"], ["integration_provider.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("provider_id", "code", name="uq_integration_operation_provider_code"),
    )
    op.create_index(
        op.f("ix_integration_operation_provider_id"),
        "integration_operation",
        ["provider_id"],
        unique=False,
    )
    op.create_table(
        "integration_secret",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("provider_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.Column("value", sa.String(length=2048), nullable=False),
        sa.Column("description", sa.String(length=512), nullable=True),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("rotation_group", sa.String(length=64), nullable=True),
        sa.Column("exhausted_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.ForeignKeyConstraint(["provider_id"], ["integration_provider.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("provider_id", "name", name="uq_integration_secret_provider_name"),
    )
    op.create_index(
        op.f("ix_integration_secret_provider_id"),
        "integration_secret",
        ["provider_id"],
        unique=False,
    )
    op.create_table(
        "refresh",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_refresh_token_hash"), "refresh", ["token_hash"], unique=True)
    op.create_index(op.f("ix_refresh_user_id"), "refresh", ["user_id"], unique=False)
    op.create_table(
        "agent_message",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("agent_conversation_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("spec", sa.JSON(none_as_null=True), nullable=True),
        sa.Column("agent_run_id", sa.Uuid(), nullable=True),
        sa.Column("error_code", sa.String(length=64), nullable=True),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.CheckConstraint("role IN ('user', 'assistant')", name="ck_agent_message_role"),
        sa.CheckConstraint("position >= 1", name="ck_agent_message_position"),
        sa.ForeignKeyConstraint(
            ["agent_conversation_id"], ["agent_conversation.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["agent_run_id"], ["agent_run.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "agent_conversation_id",
            "position",
            name="uq_agent_message_agent_conversation_id_position",
        ),
    )
    op.create_index(
        op.f("ix_agent_message_agent_conversation_id"),
        "agent_message",
        ["agent_conversation_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_agent_message_agent_run_id"), "agent_message", ["agent_run_id"], unique=False
    )
    op.create_table(
        "agent_step",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("agent_run_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=8), nullable=False),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("summary", sa.String(length=512), nullable=False),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.CheckConstraint("kind IN ('TOOL', 'TASK')", name="ck_agent_step_kind"),
        sa.CheckConstraint("status IN ('SUCCEEDED', 'FAILED')", name="ck_agent_step_status"),
        sa.CheckConstraint("position >= 1", name="ck_agent_step_position"),
        sa.ForeignKeyConstraint(["agent_run_id"], ["agent_run.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("agent_run_id", "position", name="uq_agent_step_agent_run_id_position"),
    )
    op.create_index(
        op.f("ix_agent_step_agent_run_id"), "agent_step", ["agent_run_id"], unique=False
    )
    op.create_table(
        "integration_call",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("operation_id", sa.Uuid(), nullable=True),
        sa.Column("provider_code", sa.String(length=64), nullable=False),
        sa.Column("operation_code", sa.String(length=64), nullable=False),
        sa.Column("method", sa.String(length=10), nullable=False),
        sa.Column("url", sa.String(length=2048), nullable=False),
        sa.Column("request_headers", sa.JSON(), nullable=False),
        sa.Column("request_body", sa.JSON(none_as_null=True), nullable=True),
        sa.Column("status_code", sa.Integer(), nullable=True),
        sa.Column("response_headers", sa.JSON(none_as_null=True), nullable=True),
        sa.Column("response_body", sa.Text(), nullable=True),
        sa.Column("outcome", sa.String(length=16), nullable=False),
        sa.Column("duration_ms", sa.Integer(), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("request_id", sa.String(length=64), nullable=True),
        sa.Column("error_code", sa.String(length=64), nullable=True),
        sa.Column("error_detail", sa.String(length=512), nullable=True),
        sa.Column("secret_name", sa.String(length=64), nullable=True),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.CheckConstraint(
            "(outcome IN ('TIMEOUT', 'UNREACHABLE') AND status_code IS NULL) OR (outcome NOT IN ('TIMEOUT', 'UNREACHABLE') AND status_code IS NOT NULL)",
            name="ck_integration_call_answered",
        ),
        sa.CheckConstraint(
            "method IN ('GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE')",
            name="ck_integration_call_method",
        ),
        sa.CheckConstraint(
            "outcome IN ('SUCCESS', 'REFUSED', 'TIMEOUT', 'UNREACHABLE', 'RATE_LIMITED')",
            name="ck_integration_call_outcome",
        ),
        sa.CheckConstraint("attempts >= 1", name="ck_integration_call_attempts"),
        sa.CheckConstraint("duration_ms >= 0", name="ck_integration_call_duration"),
        sa.CheckConstraint(
            "status_code IS NULL OR (status_code BETWEEN 100 AND 599)",
            name="ck_integration_call_status_code",
        ),
        sa.ForeignKeyConstraint(
            ["operation_id"], ["integration_operation.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_integration_call_operation_id"), "integration_call", ["operation_id"], unique=False
    )
    op.create_index(
        "ix_integration_call_provider_code_created_at",
        "integration_call",
        ["provider_code", "created_at"],
        unique=False,
    )
    op.create_index(
        op.f("ix_integration_call_request_id"), "integration_call", ["request_id"], unique=False
    )
    op.create_table(
        "integration_field",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("operation_id", sa.Uuid(), nullable=False),
        sa.Column("direction", sa.String(length=8), nullable=False),
        sa.Column("location", sa.String(length=10), nullable=False),
        sa.Column("key", sa.String(length=128), nullable=False),
        sa.Column("wire_path", sa.String(length=512), nullable=False),
        sa.Column("locator_kind", sa.String(length=16), server_default="POINTER", nullable=False),
        sa.Column("value_source", sa.String(length=16), nullable=True),
        sa.Column("value", sa.JSON(none_as_null=True), nullable=True),
        sa.Column("secret_id", sa.Uuid(), nullable=True),
        sa.Column("value_type", sa.String(length=20), nullable=False),
        sa.Column("format", sa.String(length=64), nullable=True),
        sa.Column("required", sa.Boolean(), nullable=False),
        sa.Column("description", sa.String(length=512), nullable=True),
        sa.Column("sensitive", sa.Boolean(), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("match_mode", sa.String(length=16), nullable=True),
        sa.Column("expected_values", sa.JSON(none_as_null=True), nullable=True),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.CheckConstraint(
            "(direction = 'REQUEST' AND value_source IS NOT NULL) OR (direction = 'RESPONSE' AND value_source IS NULL)",
            name="ck_integration_field_value_source_direction",
        ),
        sa.CheckConstraint(
            "(match_mode IS NULL AND expected_values IS NULL) OR (direction = 'RESPONSE' AND location IN ('HEADER', 'ENVELOPE'))",
            name="ck_integration_field_match_direction",
        ),
        sa.CheckConstraint(
            "(value_source = 'SECRET' AND secret_id IS NOT NULL) OR (value_source IS DISTINCT FROM 'SECRET' AND secret_id IS NULL)",
            name="ck_integration_field_secret",
        ),
        sa.CheckConstraint(
            "direction = 'RESPONSE' OR locator_kind = 'POINTER'",
            name="ck_integration_field_locator_direction",
        ),
        sa.CheckConstraint(
            "direction IN ('REQUEST', 'RESPONSE')", name="ck_integration_field_direction"
        ),
        sa.CheckConstraint(
            "location IN ('PATH', 'PATH_QUERY', 'QUERY', 'HEADER', 'BODY', 'ENVELOPE')",
            name="ck_integration_field_location",
        ),
        sa.CheckConstraint(
            "locator_kind IN ('POINTER', 'CSS', 'LABEL', 'REGEX', 'SECTION')",
            name="ck_integration_field_locator_kind",
        ),
        sa.CheckConstraint(
            "match_mode IS NULL OR match_mode IN ('IGNORE', 'PRESENT', 'EXACT', 'ONE_OF')",
            name="ck_integration_field_match_mode",
        ),
        sa.CheckConstraint(
            "value_source IS DISTINCT FROM 'LITERAL' OR value IS NOT NULL",
            name="ck_integration_field_literal_value",
        ),
        sa.CheckConstraint(
            "value_source IS NULL OR value_source IN ('CALLER', 'LITERAL', 'SECRET', 'CONTEXT')",
            name="ck_integration_field_value_source",
        ),
        sa.CheckConstraint(
            "value_type IN ('STRING', 'INTEGER', 'NUMBER', 'BOOLEAN', 'DATE', 'DATETIME', 'JSON', 'EPOCH_SECONDS', 'HTTP_DATE', 'DURATION_SECONDS')",
            name="ck_integration_field_value_type",
        ),
        sa.CheckConstraint(
            "value_type NOT IN ('EPOCH_SECONDS', 'HTTP_DATE', 'DURATION_SECONDS') OR location = 'HEADER'",
            name="ck_integration_field_header_value_type",
        ),
        sa.CheckConstraint("ordinal >= 0", name="ck_integration_field_ordinal"),
        sa.ForeignKeyConstraint(["operation_id"], ["integration_operation.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["secret_id"], ["integration_secret.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("operation_id", "direction", "key", name="uq_integration_field_key"),
        sa.UniqueConstraint(
            "operation_id", "direction", "location", "wire_path", name="uq_integration_field_wire"
        ),
    )
    op.create_index(
        op.f("ix_integration_field_operation_id"),
        "integration_field",
        ["operation_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_integration_field_secret_id"), "integration_field", ["secret_id"], unique=False
    )
    op.create_table(
        "batch_step",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("run_id", sa.Uuid(), nullable=False),
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("range_start", sa.Integer(), nullable=True),
        sa.Column("range_end", sa.Integer(), nullable=True),
        sa.Column("received", sa.Integer(), nullable=True),
        sa.Column("written", sa.Integer(), nullable=True),
        sa.Column("duration_ms", sa.Integer(), nullable=False),
        sa.Column("integration_call_id", sa.Uuid(), nullable=True),
        sa.Column("error_code", sa.String(length=64), nullable=True),
        sa.Column("error_detail", sa.String(length=512), nullable=True),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.CheckConstraint("status IN ('SUCCEEDED', 'FAILED')", name="ck_batch_step_status"),
        sa.CheckConstraint("duration_ms >= 0", name="ck_batch_step_duration"),
        sa.CheckConstraint(
            "range_start IS NULL OR range_start >= 1", name="ck_batch_step_range_start"
        ),
        sa.CheckConstraint("sequence >= 1", name="ck_batch_step_sequence"),
        sa.ForeignKeyConstraint(
            ["integration_call_id"], ["integration_call.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(["run_id"], ["batch_run.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("run_id", "sequence", name="uq_batch_step_run_id_sequence"),
    )
    op.create_index(
        op.f("ix_batch_step_integration_call_id"),
        "batch_step",
        ["integration_call_id"],
        unique=False,
    )
    op.create_index(op.f("ix_batch_step_run_id"), "batch_step", ["run_id"], unique=False)
    op.execute(sa.schema.CreateSchema(CHECKPOINT_SCHEMA, if_not_exists=True))


def downgrade() -> None:
    """Drop the checkpointer's schema with its tables, then every table."""
    op.execute(sa.schema.DropSchema(CHECKPOINT_SCHEMA, cascade=True, if_exists=True))
    op.drop_index(op.f("ix_batch_step_run_id"), table_name="batch_step")
    op.drop_index(op.f("ix_batch_step_integration_call_id"), table_name="batch_step")
    op.drop_table("batch_step")
    op.drop_index(op.f("ix_integration_field_secret_id"), table_name="integration_field")
    op.drop_index(op.f("ix_integration_field_operation_id"), table_name="integration_field")
    op.drop_table("integration_field")
    op.drop_index(op.f("ix_integration_call_request_id"), table_name="integration_call")
    op.drop_index("ix_integration_call_provider_code_created_at", table_name="integration_call")
    op.drop_index(op.f("ix_integration_call_operation_id"), table_name="integration_call")
    op.drop_table("integration_call")
    op.drop_index(op.f("ix_agent_step_agent_run_id"), table_name="agent_step")
    op.drop_table("agent_step")
    op.drop_index(op.f("ix_agent_message_agent_run_id"), table_name="agent_message")
    op.drop_index(op.f("ix_agent_message_agent_conversation_id"), table_name="agent_message")
    op.drop_table("agent_message")
    op.drop_index(op.f("ix_refresh_user_id"), table_name="refresh")
    op.drop_index(op.f("ix_refresh_token_hash"), table_name="refresh")
    op.drop_table("refresh")
    op.drop_index(op.f("ix_integration_secret_provider_id"), table_name="integration_secret")
    op.drop_table("integration_secret")
    op.drop_index(op.f("ix_integration_operation_provider_id"), table_name="integration_operation")
    op.drop_table("integration_operation")
    op.drop_index("ix_batch_run_code_started_at", table_name="batch_run")
    op.drop_index(op.f("ix_batch_run_batch_id"), table_name="batch_run")
    op.drop_table("batch_run")
    op.drop_index(op.f("ix_agent_run_status"), table_name="agent_run")
    op.drop_index(op.f("ix_agent_run_llm_id"), table_name="agent_run")
    op.drop_index(op.f("ix_agent_run_conversation_id"), table_name="agent_run")
    op.drop_table("agent_run")
    op.drop_index(op.f("ix_user_username"), table_name="user")
    op.drop_index(op.f("ix_user_email"), table_name="user")
    op.drop_table("user")
    op.drop_table("llm")
    op.drop_index("ix_library_title_subject_code", table_name="library_title")
    op.drop_index(op.f("ix_library_title_isbn"), table_name="library_title")
    op.drop_index(op.f("ix_library_title_author"), table_name="library_title")
    op.drop_table("library_title")
    op.drop_table("library_ledger_title")
    op.drop_index(op.f("ix_library_ledger_loan_stat_isbn"), table_name="library_ledger_loan_stat")
    op.drop_table("library_ledger_loan_stat")
    op.drop_index(op.f("ix_library_ledger_holding_isbn"), table_name="library_ledger_holding")
    op.drop_table("library_ledger_holding")
    op.drop_index(op.f("ix_library_holding_isbn"), table_name="library_holding")
    op.drop_index("ix_library_holding_branch_code", table_name="library_holding")
    op.drop_table("library_holding")
    op.drop_index(op.f("ix_integration_provider_code"), table_name="integration_provider")
    op.drop_table("integration_provider")
    op.drop_table("component")
    op.drop_index(op.f("ix_batch_schedule_code"), table_name="batch_schedule")
    op.drop_table("batch_schedule")
    op.drop_table("agent_prompt")
    op.drop_table("agent_conversation")
