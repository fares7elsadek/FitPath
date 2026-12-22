from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
import re
from typing import Any

import yaml

_TAXONOMY_DIR = Path(__file__).resolve().parent


@dataclass(frozen=True, slots=True)
class SkillSpec:
    id: str
    label: str
    category: str  # "language" | "framework" | "database" | "cloud" | "tool"
    implies: tuple[str, ...]
    patterns: tuple[re.Pattern[str], ...]


@dataclass(frozen=True, slots=True)
class RoleFamilySpec:
    id: str
    label: str
    patterns: tuple[re.Pattern[str], ...]


@dataclass(frozen=True, slots=True)
class SpokenLanguageSpec:
    id: str
    label: str
    patterns: tuple[re.Pattern[str], ...]


@dataclass(frozen=True, slots=True)
class TaxonomyBundle:
    skills: tuple[SkillSpec, ...]
    skills_by_id: dict[str, SkillSpec]
    role_families: tuple[RoleFamilySpec, ...]
    role_families_by_id: dict[str, RoleFamilySpec]
    non_engineering_patterns: tuple[re.Pattern[str], ...]
    engineering_departments: frozenset[str]
    non_engineering_departments: frozenset[str]
    visa_negative: tuple[re.Pattern[str], ...]
    relocation_negative: tuple[re.Pattern[str], ...]
    visa_positive: tuple[re.Pattern[str], ...]
    relocation_positive: tuple[re.Pattern[str], ...]
    spoken_languages: tuple[SpokenLanguageSpec, ...]


def _compile_list(patterns: list[str], *, case_sensitive: bool = False) -> tuple[re.Pattern[str], ...]:
    flags = 0 if case_sensitive else re.IGNORECASE
    return tuple(re.compile(p, flags) for p in patterns)


def _load_yaml(filename: str) -> dict[str, Any]:
    data = yaml.safe_load((_TAXONOMY_DIR / filename).read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"Taxonomy file {filename} must be a YAML mapping.")
    return data


@lru_cache(maxsize=1)
def load_taxonomy() -> TaxonomyBundle:
    """Load and validate all YAML taxonomies with eagerly compiled regexes."""
    skills_raw = _load_yaml("skills.yaml")
    roles_raw = _load_yaml("role_families.yaml")
    signals_raw = _load_yaml("signals.yaml")

    skills: list[SkillSpec] = []
    seen_skill_ids: set[str] = set()
    for item in skills_raw.get("skills") or []:
        sid = str(item["id"]).strip().lower()
        if sid in seen_skill_ids:
            raise ValueError(f"Duplicate skill id in skills.yaml: {sid}")
        seen_skill_ids.add(sid)
        skills.append(
            SkillSpec(
                id=sid,
                label=str(item["label"]),
                category=str(item["category"]).strip().lower(),
                implies=tuple(str(x).strip().lower() for x in (item.get("implies") or [])),
                patterns=_compile_list(
                    list(item.get("patterns") or []),
                    case_sensitive=bool(item.get("case_sensitive", False)),
                ),
            )
        )
    skills_by_id = {s.id: s for s in skills}
    for s in skills:
        for imp in s.implies:
            if imp not in skills_by_id:
                raise ValueError(f"Skill '{s.id}' implies unknown skill '{imp}'.")

    role_families: list[RoleFamilySpec] = []
    seen_role_ids: set[str] = set()
    for item in roles_raw.get("role_families") or []:
        rid = str(item["id"]).strip().lower()
        if rid in seen_role_ids:
            raise ValueError(f"Duplicate role family id: {rid}")
        seen_role_ids.add(rid)
        role_families.append(
            RoleFamilySpec(
                id=rid,
                label=str(item["label"]),
                patterns=_compile_list(list(item.get("patterns") or [])),
            )
        )

    spoken_languages: list[SpokenLanguageSpec] = []
    seen_lang_ids: set[str] = set()
    for item in signals_raw.get("spoken_languages") or []:
        lid = str(item["id"]).strip().lower()
        if lid in seen_lang_ids:
            raise ValueError(f"Duplicate spoken language id: {lid}")
        seen_lang_ids.add(lid)
        spoken_languages.append(
            SpokenLanguageSpec(
                id=lid,
                label=str(item["label"]),
                patterns=_compile_list(list(item.get("patterns") or [])),
            )
        )

    return TaxonomyBundle(
        skills=tuple(skills),
        skills_by_id=skills_by_id,
        role_families=tuple(role_families),
        role_families_by_id={r.id: r for r in role_families},
        non_engineering_patterns=_compile_list(
            list(roles_raw.get("non_engineering_patterns") or [])
        ),
        engineering_departments=frozenset(
            str(x).strip().lower() for x in (roles_raw.get("engineering_departments") or [])
        ),
        non_engineering_departments=frozenset(
            str(x).strip().lower() for x in (roles_raw.get("non_engineering_departments") or [])
        ),
        visa_negative=_compile_list(list(signals_raw.get("visa_negative") or [])),
        relocation_negative=_compile_list(list(signals_raw.get("relocation_negative") or [])),
        visa_positive=_compile_list(list(signals_raw.get("visa_positive") or [])),
        relocation_positive=_compile_list(list(signals_raw.get("relocation_positive") or [])),
        spoken_languages=tuple(spoken_languages),
    )
