# ============================================================
# Imports
# ============================================================

from __future__ import annotations


# ============================================================
# Constants
# ============================================================

# Widths by meaning - one definition per kind of value, read by every model and schema.
#
# A table's own measurements stay beside its constants block as the evidence
# that its columns fit (`# Fits widths.CODE_LENGTH (32).`); the width itself is
# declared once here. Measured before: `NAME_LENGTH` was 120 on 67 tables and
# 200 on 6, `FLAG_LENGTH` 4 on 19 and 20 on 8, and every ledger's schema kept a
# copy of its model's widths - one name for two widths, and two places for one
# (rule://backend-code-hygiene, H1).

# An identifier a registry issues - an ISBN, a branch code, a class code.
# 19 characters at the widest measured, 14 for a class code.
CODE_LENGTH = 32

# A short name or closed vocabulary the portal answers with (`정보과학`,
# `국립중앙도서관분관`): 27 characters at the widest. Free text is `Text`.
NAME_LENGTH = 120

# An operator-chosen code a seeded row is addressed by (`sync-library-ledger-title`,
# `omlx-qwen`, `DataTable`) - a batch job, a model row, a component.
ROW_CODE_LENGTH = 64

# Who started or stopped a run: a username, or the job that signs as itself.
RUN_ACTOR_LENGTH = 50

# A run's or a step's ending: the `errors.<code>` key and the message beside it.
ERROR_CODE_LENGTH = 64
ERROR_DETAIL_LENGTH = 512

# What a finished unit says besides its outcome (`본문 미제공 2건: 9788937460005, …`).
NOTE_LENGTH = 512

# A chat thread's client-made id.
CONVERSATION_ID_LENGTH = 64

# A conversation's or a report's title.
TITLE_LENGTH = 200

# A tool's name as the model calls it (`library_search_titles`).
TOOL_NAME_LENGTH = 64

# One message a reader sends a model: a question about a product, a sentence
# to test a connection. Long enough for either, short enough that the request
# body is bounded.
MESSAGE_LENGTH = 2000

# An in-app link with its query (`/batch?runs=<id>`) - a pointer, like a URL.
LINK_LENGTH = 2048

# An in-app path with its query and nothing else: one leading slash, never `//`
# (another origin to the browser), no whitespace. The bell navigates to it, so a
# value that is not a path of this app is refused where it is written.
LINK_PATTERN = r"^/([^/\s]\S*)?$"

# How many addressees one message or rule may name outright; roles are three words long.
USER_IDS_MAX = 200

ROLES_MAX = 3

# What identifies the event behind a notification (`batch_run:<uuid>`).
SOURCE_KEY_LENGTH = 128
