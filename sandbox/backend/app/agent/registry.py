# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from app.agent.domain import Domain
from app.agent.domains.library import LIBRARY


# ============================================================
# Constants
# ============================================================

#: The domain the agent serves - the one line a second domain changes. Every
#: generic module reads its entities, tools and words from here, never from a
#: domain's schemas (rule://backend-agent, The Domain).
DOMAIN: Domain = LIBRARY
