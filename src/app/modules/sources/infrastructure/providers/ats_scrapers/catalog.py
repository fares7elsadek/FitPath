"""Declarative catalog of supported ats-scrapers per-company ATS providers."""

from dataclasses import dataclass
from typing import Literal

from app.modules.sources.domain.entities.source_entity import ProviderKind

InputMode = Literal["slug", "url", "slug_or_url"]
ImplementationKind = Literal["native", "ats_scrapers"]


@dataclass(frozen=True, slots=True)
class ProviderConfigFieldSpec:
    name: str
    label: str
    required: bool = True
    placeholder: str = ""
    help_text: str = ""
    field_type: Literal["text", "url", "integer", "boolean"] = "text"


@dataclass(frozen=True, slots=True)
class AtsScraperSpec:
    kind: ProviderKind
    ats_type: str
    display_name: str
    input_mode: InputMode
    placeholder: str
    help_text: str
    tier: int = 1
    requires_cloak: bool = False
    extra_options: tuple[ProviderConfigFieldSpec, ...] = ()
    supports_max_fetch_seconds: bool = False


@dataclass(frozen=True, slots=True)
class ProviderMetadata:
    provider_kind: ProviderKind
    display_name: str
    implementation: ImplementationKind
    tier: int
    input_mode: InputMode
    config_fields: tuple[ProviderConfigFieldSpec, ...]


NATIVE_PROVIDER_KINDS: frozenset[ProviderKind] = frozenset(
    {
        ProviderKind.GREENHOUSE,
        ProviderKind.LEVER,
        ProviderKind.ASHBY,
        ProviderKind.WORKABLE,
        ProviderKind.RECRUITEE,
        ProviderKind.TEAMTAILOR,
        ProviderKind.SMARTRECRUITERS,
        ProviderKind.PERSONIO,
    }
)

NATIVE_DISPLAY_NAMES: dict[ProviderKind, str] = {
    ProviderKind.GREENHOUSE: "Greenhouse",
    ProviderKind.LEVER: "Lever",
    ProviderKind.ASHBY: "Ashby",
    ProviderKind.WORKABLE: "Workable",
    ProviderKind.RECRUITEE: "Recruitee",
    ProviderKind.TEAMTAILOR: "Teamtailor",
    ProviderKind.SMARTRECRUITERS: "SmartRecruiters",
    ProviderKind.PERSONIO: "Personio",
}

_SPECS_LIST: tuple[AtsScraperSpec, ...] = (
    # --- Tier 1: Mainstream global / enterprise / startup per-company ATSes ---
    AtsScraperSpec(
        kind=ProviderKind.WORKDAY,
        ats_type="workday",
        display_name="Workday",
        input_mode="url",
        placeholder="https://acme.wd5.myworkdayjobs.com/External",
        help_text="Full myworkdayjobs.com career site URL (tenant, wdN instance, and site name).",
        tier=1,
        requires_cloak=True,
        supports_max_fetch_seconds=True,
    ),
    AtsScraperSpec(
        kind=ProviderKind.BAMBOOHR,
        ats_type="bamboohr",
        display_name="BambooHR",
        input_mode="slug",
        placeholder="acme",
        help_text="Subdomain from https://<slug>.bamboohr.com/careers.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.BREEZY,
        ats_type="breezy",
        display_name="Breezy HR",
        input_mode="slug",
        placeholder="acme",
        help_text="Subdomain from https://<slug>.breezy.hr.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.ICIMS,
        ats_type="icims",
        display_name="iCIMS",
        input_mode="slug_or_url",
        placeholder="acme or https://uscareers-acme.icims.com",
        help_text="Slug from careers-<slug>.icims.com or full *.icims.com portal URL.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.RIPPLING,
        ats_type="rippling",
        display_name="Rippling",
        input_mode="slug",
        placeholder="acme",
        help_text="Board slug from https://ats.rippling.com/<slug>/jobs.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.GEM,
        ats_type="gem",
        display_name="Gem",
        input_mode="slug",
        placeholder="acme",
        help_text="Board slug from https://jobs.gem.com/<slug>.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.PINPOINT,
        ats_type="pinpoint",
        display_name="Pinpoint",
        input_mode="slug",
        placeholder="acme",
        help_text="Subdomain from https://<slug>.pinpointhq.com.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.JOBVITE,
        ats_type="jobvite",
        display_name="Jobvite",
        input_mode="slug",
        placeholder="acme or careers/acme",
        help_text="Company slug from https://jobs.jobvite.com/<slug>.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.JAZZHR,
        ats_type="jazzhr",
        display_name="JazzHR",
        input_mode="slug",
        placeholder="acme",
        help_text="Subdomain from https://<slug>.applytojob.com.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.PAYLOCITY,
        ats_type="paylocity",
        display_name="Paylocity",
        input_mode="slug",
        placeholder="00000000-0000-0000-0000-000000000000",
        help_text="Board UUID from recruiting.paylocity.com/recruiting/jobs/All/<uuid>.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.PAYCOM,
        ats_type="paycom",
        display_name="Paycom",
        input_mode="slug",
        placeholder="32-character portal token",
        help_text="32-char hex token from paycomonline.net/v4/ats/web.php/portal/<token>.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.UKG,
        ats_type="ukg",
        display_name="UKG Pro",
        input_mode="url",
        placeholder="https://recruiting.ultipro.com/TENANT/JobBoard/<uuid>",
        help_text="Full UltiPro / UKG Pro JobBoard URL.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.DAYFORCE,
        ats_type="dayforce",
        display_name="Dayforce",
        input_mode="slug",
        placeholder="tenant/site",
        help_text="Tenant and board path from jobs.dayforcehcm.com/<locale>/<tenant>/<site>.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.TALEO,
        ats_type="taleo",
        display_name="Taleo Business Edition",
        input_mode="url",
        placeholder="https://phg.tbe.taleo.net/phg01/ats/careers/v2/searchResults?org=ACME&cws=37",
        help_text="Full Taleo TBE searchResults URL including org and cws query parameters.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.TALEO_ENTERPRISE,
        ats_type="taleo_enterprise",
        display_name="Taleo Enterprise",
        input_mode="slug",
        placeholder="acme.taleo.net/ex",
        help_text="Zone host and career section (<zone>.taleo.net/<section>).",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.CLEARCOMPANY,
        ats_type="clearcompany",
        display_name="ClearCompany",
        input_mode="slug",
        placeholder="acme",
        help_text="Career site slug from https://apply.clearcompany.com/<slug>.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.SOFTGARDEN,
        ats_type="softgarden",
        display_name="Softgarden",
        input_mode="slug",
        placeholder="acme",
        help_text="Subdomain from https://<slug>.career.softgarden.de.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.JOIN_COM,
        ats_type="join_com",
        display_name="JOIN",
        input_mode="slug",
        placeholder="acme",
        help_text="Company slug from https://join.com/companies/<slug>.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.MANATAL,
        ats_type="manatal",
        display_name="Manatal",
        input_mode="slug",
        placeholder="acme",
        help_text="Page slug from https://www.careers-page.com/<slug>.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.HIREOLOGY,
        ats_type="hireology",
        display_name="Hireology",
        input_mode="slug",
        placeholder="acme",
        help_text="Company slug from https://careers.hireology.com/<slug>.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.ZOHO_RECRUIT,
        ats_type="zoho_recruit",
        display_name="Zoho Recruit",
        input_mode="url",
        placeholder="https://acme.zohorecruit.com/jobs/Careers",
        help_text="Full Zoho Recruit career site URL.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.ADP,
        ats_type="adp",
        display_name="ADP Workforce Now",
        input_mode="url",
        placeholder="https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=...&ccId=...",
        help_text="Full ADP Workforce Now recruitment URL with cid and ccId parameters.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.CORNERSTONE,
        ats_type="cornerstone",
        display_name="Cornerstone OnDemand",
        input_mode="slug_or_url",
        placeholder="acme or https://acme.csod.com/ux/ats/careersite/1/home?c=acme",
        help_text="Tenant slug or full *.csod.com career site URL.",
        tier=1,
        extra_options=(
            ProviderConfigFieldSpec(
                name="site_id",
                label="Career site ID (optional)",
                required=False,
                placeholder="1",
                help_text="Numeric Cornerstone career site ID (defaults to 1).",
                field_type="integer",
            ),
        ),
    ),
    AtsScraperSpec(
        kind=ProviderKind.SUCCESSFACTORS,
        ats_type="successfactors",
        display_name="SAP SuccessFactors",
        input_mode="url",
        placeholder="https://career5.successfactors.eu/career?company=ACME",
        help_text="Recruiting Marketing host/URL or legacy SuccessFactors career URL with company param.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.RECRUITERBOX,
        ats_type="recruiterbox",
        display_name="Recruiterbox (Trakstar Hire)",
        input_mode="slug",
        placeholder="acme",
        help_text="Subdomain from https://<slug>.hire.trakstar.com or <slug>.recruiterbox.com.",
        tier=1,
    ),
    AtsScraperSpec(
        kind=ProviderKind.EIGHTFOLD,
        ats_type="eightfold",
        display_name="Eightfold AI",
        input_mode="slug",
        placeholder="nvidia",
        help_text="Subdomain from https://<slug>.eightfold.ai (set domain/base_url for custom domains).",
        tier=1,
        extra_options=(
            ProviderConfigFieldSpec(
                name="domain",
                label="Company domain (optional)",
                required=False,
                placeholder="nvidia.com",
                help_text="Eightfold PCSX domain parameter (defaults to <slug>.com).",
                field_type="text",
            ),
            ProviderConfigFieldSpec(
                name="base_url",
                label="Custom base URL (optional)",
                required=False,
                placeholder="https://apply.careers.example.com",
                help_text="Override when hosted on a custom domain instead of *.eightfold.ai.",
                field_type="url",
            ),
        ),
    ),
    # --- Tier 2: Regional & long-tail per-company ATSes ---
    AtsScraperSpec(
        kind=ProviderKind.APPLICANTPRO,
        ats_type="applicantpro",
        display_name="ApplicantPro",
        input_mode="slug",
        placeholder="acme",
        help_text="Subdomain from https://<slug>.applicantpro.com.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.BEISEN,
        ats_type="beisen",
        display_name="Beisen",
        input_mode="slug",
        placeholder="acme",
        help_text="Tenant slug from https://<slug>.zhiye.com.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.BEISEN_LEGACY,
        ats_type="beisen_legacy",
        display_name="Beisen (Legacy)",
        input_mode="slug",
        placeholder="acme",
        help_text="Tenant slug from legacy https://<slug>.zhiye.com portal.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.CATSONE,
        ats_type="catsone",
        display_name="CATS",
        input_mode="slug",
        placeholder="acme",
        help_text="Subdomain from https://<slug>.catsone.com/careers/.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.DARWINBOX,
        ats_type="darwinbox",
        display_name="Darwinbox",
        input_mode="slug",
        placeholder="acme",
        help_text="Tenant slug from https://<slug>.darwinbox.in or .com.",
        tier=2,
        requires_cloak=True,
    ),
    AtsScraperSpec(
        kind=ProviderKind.FEISHU_HIRE,
        ats_type="feishu_hire",
        display_name="Feishu Hire",
        input_mode="slug_or_url",
        placeholder="acme",
        help_text="Tenant slug or URL from https://<slug>.jobs.feishu.cn.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.GREETING,
        ats_type="greeting",
        display_name="Greeting",
        input_mode="slug",
        placeholder="acme",
        help_text="Subdomain from https://<slug>.career.greetinghr.com.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.GUPY,
        ats_type="gupy",
        display_name="Gupy",
        input_mode="slug",
        placeholder="acme",
        help_text="Subdomain from https://<slug>.gupy.io.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.HERP,
        ats_type="herp",
        display_name="HERP Hire",
        input_mode="slug",
        placeholder="acme",
        help_text="Company slug from https://herp.careers/v1/<slug>.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.HRMOS,
        ats_type="hrmos",
        display_name="HRMOS",
        input_mode="slug",
        placeholder="acme",
        help_text="Company slug from https://hrmos.co/pages/<slug>.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.KEKA,
        ats_type="keka",
        display_name="Keka",
        input_mode="url",
        placeholder="https://acme.keka.com/careers",
        help_text="Full Keka careers URL.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.NINEHIRE,
        ats_type="ninehire",
        display_name="Ninehire",
        input_mode="slug",
        placeholder="acme",
        help_text="Subdomain from https://<slug>.ninehire.site.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.PAGEUP,
        ats_type="pageup",
        display_name="PageUp",
        input_mode="slug",
        placeholder="123/cw/en",
        help_text="Path segments from careers.pageuppeople.com/<client>/<portal>/<locale>.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.PEOPLEADMIN,
        ats_type="peopleadmin",
        display_name="PeopleAdmin",
        input_mode="slug",
        placeholder="acme",
        help_text="Subdomain from https://<slug>.peopleadmin.com.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.TALENTIO,
        ats_type="talentio",
        display_name="Talentio",
        input_mode="url",
        placeholder="https://open.talentio.com/r/1/c/acme/homes/1",
        help_text="Full Talentio recruitment home URL.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.TALENTSOFT,
        ats_type="talentsoft",
        display_name="Cegid Talentsoft",
        input_mode="slug",
        placeholder="acme",
        help_text="Subdomain from https://<slug>.talent-soft.com.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.VARBI,
        ats_type="varbi",
        display_name="Varbi",
        input_mode="slug",
        placeholder="acme",
        help_text="Subdomain from https://<slug>.varbi.com.",
        tier=2,
    ),
    AtsScraperSpec(
        kind=ProviderKind.WINTALENT,
        ats_type="wintalent",
        display_name="WinTalent",
        input_mode="url",
        placeholder="https://acme.hotjob.cn/wt/acme",
        help_text="Full hotjob.cn WinTalent career portal URL.",
        tier=2,
    ),
)

ATS_SCRAPER_SPECS: dict[ProviderKind, AtsScraperSpec] = {
    spec.kind: spec for spec in _SPECS_LIST
}
_SPEC_BY_ATS_TYPE: dict[str, AtsScraperSpec] = {
    spec.ats_type: spec for spec in _SPECS_LIST
}

# Sanity guard at import time: never shadow a native FitPath provider.
_OVERLAP = NATIVE_PROVIDER_KINDS & set(ATS_SCRAPER_SPECS)
if _OVERLAP:  # pragma: no cover
    raise RuntimeError(f"ats-scrapers catalog overlaps native providers: {_OVERLAP}")


def get_spec_for_ats_type(ats_type: str) -> AtsScraperSpec | None:
    return _SPEC_BY_ATS_TYPE.get(ats_type.strip().lower())


def get_enabled_specs(
    *,
    max_tier: int = 1,
    allow_httpcloak: bool = True,
) -> list[AtsScraperSpec]:
    result: list[AtsScraperSpec] = []
    for spec in _SPECS_LIST:
        if spec.tier > max_tier:
            continue
        if spec.requires_cloak and not allow_httpcloak:
            continue
        result.append(spec)
    return result


def list_provider_metadata(registered_kinds: list[ProviderKind]) -> list[ProviderMetadata]:
    """Return ordered UI/API metadata for all currently registered ATS providers."""
    registered_set = set(registered_kinds)
    items: list[ProviderMetadata] = []

    for kind in (
        ProviderKind.GREENHOUSE,
        ProviderKind.LEVER,
        ProviderKind.ASHBY,
        ProviderKind.WORKABLE,
        ProviderKind.RECRUITEE,
        ProviderKind.TEAMTAILOR,
        ProviderKind.SMARTRECRUITERS,
        ProviderKind.PERSONIO,
    ):
        if kind in registered_set:
            items.append(
                ProviderMetadata(
                    provider_kind=kind,
                    display_name=NATIVE_DISPLAY_NAMES[kind],
                    implementation="native",
                    tier=0,
                    input_mode="slug_or_url" if kind == ProviderKind.TEAMTAILOR else "slug",
                    config_fields=(),
                )
            )

    for spec in _SPECS_LIST:
        if spec.kind not in registered_set:
            continue
        target_label = (
            "Careers / Board URL"
            if spec.input_mode == "url"
            else ("Board slug or URL" if spec.input_mode == "slug_or_url" else "Company / Board slug")
        )
        fields = (
            ProviderConfigFieldSpec(
                name="target",
                label=target_label,
                required=True,
                placeholder=spec.placeholder,
                help_text=spec.help_text,
                field_type="url" if spec.input_mode == "url" else "text",
            ),
            *spec.extra_options,
        )
        items.append(
            ProviderMetadata(
                provider_kind=spec.kind,
                display_name=spec.display_name,
                implementation="ats_scrapers",
                tier=spec.tier,
                input_mode=spec.input_mode,
                config_fields=fields,
            )
        )

    return items
