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

# An identifier a registry issues - a report, licence, barcode or class code.
# 19 characters at the widest measured (품목보고번호), 14 for a class code.
CODE_LENGTH = 32

# A short name or closed vocabulary the portal answers with (`혼합간장`,
# `식품제조가공업`): 27 characters at the widest. Free text is `Text`.
NAME_LENGTH = 120

# The production ledgers' 식품유형 and 소재지, which run longer than the other
# feeds' names.
LONG_NAME_LENGTH = 200

# A portal date as the ledger receives it (`20030825`); a derive brings it to
# the 8 digits a `_date` holds (rule://backend-field-naming).
DATE_LENGTH = 20

# A portal date range as one text (`20180810 ~ 20280809`, 19 measured).
DATE_TEXT_LENGTH = 40

# A `Y`/`N` flag.
FLAG_LENGTH = 4

# A standard's short cell: the microbe n/c/m values (`5000000`, 7 at the
# widest) and the flags the documentation types beside them at the same width.
CELL_LENGTH = 20

# Which registry a row belongs to (`health_functional`, 17).
KIND_LENGTH = 32

# A report year (`2025`).
YEAR_LENGTH = 8

# A tree depth (`1`..`8`).
LEVEL_LENGTH = 20

# A quantity as the feed sends it, a digit string (`29.339`, 9 at the widest).
QUANTITY_LENGTH = 32

# A production figure read into `Numeric`, kg as the registry publishes it
# (옹기류 counts pieces): 11 digits at the widest, three decimals on the 축산물
# feed (`29.339`), so 18 and 3 hold every value measured 2026-09-15.
QUANTITY_PRECISION = 18
QUANTITY_SCALE = 3

# A standard's limit kept as text: ratios and powers ride with the decimals
# (`15:1`, `1.0*10^10`), 15 at the widest.
VALUE_LENGTH = 120

# A nutrient panel's number as the publisher printed it (`215.000`, 14).
AMOUNT_LENGTH = 32

# A nutrient amount read into `Numeric`: 12 integer digits and 6 decimals, far
# past the 13 characters measured (`1,000.000`).
AMOUNT_PRECISION = 18
AMOUNT_SCALE = 6

# A sha256 in hex - a key computed from a record that publishes none.
DIGEST_LENGTH = 64

# An operator-chosen code a seeded row is addressed by (`sync-library-ledger-title`,
# `omlx-qwen`, `DataTable`) - a batch job, a model row, a component.
ROW_CODE_LENGTH = 64

# Who started or stopped a run: a username, or the job that signs as itself.
RUN_ACTOR_LENGTH = 50

# A run's or a step's ending: the `errors.<code>` key and the message beside it.
ERROR_CODE_LENGTH = 64
ERROR_DETAIL_LENGTH = 512

# What a finished unit says besides its outcome (`본문 미제공 2건: 2100000270000, …`).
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
