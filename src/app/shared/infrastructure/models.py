"""Central SQLAlchemy ORM model registry.

Import this module from every application entrypoint (API, worker, CLI, Alembic)
so all tables and foreign-key targets are registered in `Base.metadata`.
"""

from app.modules.applications.infrastructure.models.application_model import (
    ApplicationDocumentModel,
    ApplicationEventModel,
    ApplicationInterviewModel,
    ApplicationModel,
    ApplicationSettingsModel,
)
from app.modules.auth.infrastructure.models.refreshtoken_model import RefreshTokenModel
from app.modules.auth.infrastructure.models.user_model import UserModel
from app.modules.companies.infrastructure.models.company_model import (
    CompanyAliasModel,
    CompanyModel,
)
from app.modules.filtering.infrastructure.models.filter_model import (
    FilterProfileModel,
    JobDecisionOverrideModel,
    JobFilterEvaluationModel,
)
from app.modules.jobs.infrastructure.models.job_model import (
    JobModel,
    JobPostingModel,
    JobUnmergePairModel,
    PurgedPostingModel,
)
from app.modules.sources.infrastructure.models.scan_run_model import ScanRunModel
from app.modules.sources.infrastructure.models.source_model import JobSourceModel

__all__ = [
    "ApplicationDocumentModel",
    "ApplicationEventModel",
    "ApplicationInterviewModel",
    "ApplicationModel",
    "ApplicationSettingsModel",
    "CompanyAliasModel",
    "CompanyModel",
    "FilterProfileModel",
    "JobDecisionOverrideModel",
    "JobFilterEvaluationModel",
    "JobModel",
    "JobPostingModel",
    "JobSourceModel",
    "JobUnmergePairModel",
    "PurgedPostingModel",
    "RefreshTokenModel",
    "ScanRunModel",
    "UserModel",
]
