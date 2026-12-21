"""Central SQLAlchemy ORM model registry.

Import this module from every application entrypoint (API, worker, CLI, Alembic)
so all tables and foreign-key targets are registered in `Base.metadata`.
"""

from app.modules.auth.infrastructure.models.refreshtoken_model import RefreshTokenModel
from app.modules.auth.infrastructure.models.user_model import UserModel
from app.modules.companies.infrastructure.models.company_model import (
    CompanyAliasModel,
    CompanyModel,
)
from app.modules.sources.infrastructure.models.scan_run_model import ScanRunModel
from app.modules.sources.infrastructure.models.source_model import JobSourceModel

__all__ = [
    "CompanyAliasModel",
    "CompanyModel",
    "JobSourceModel",
    "RefreshTokenModel",
    "ScanRunModel",
    "UserModel",
]
