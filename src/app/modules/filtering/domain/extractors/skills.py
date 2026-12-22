from dataclasses import dataclass, field

from app.modules.filtering.domain.extractors.sections import JobSections
from app.modules.filtering.domain.taxonomy.loader import TaxonomyBundle, load_taxonomy


@dataclass(frozen=True, slots=True)
class SkillsFacts:
    in_title: tuple[str, ...] = ()
    in_title_languages: tuple[str, ...] = ()
    required_languages: tuple[str, ...] = ()
    required_frameworks: tuple[str, ...] = ()
    required_other: tuple[str, ...] = ()
    nice_to_have: tuple[str, ...] = ()
    all_mentioned: tuple[str, ...] = field(default_factory=tuple)


def _match_skills(text: str, taxonomy: TaxonomyBundle) -> set[str]:
    if not text:
        return set()
    matched: set[str] = set()
    for spec in taxonomy.skills:
        for pattern in spec.patterns:
            if pattern.search(text):
                matched.add(spec.id)
                break
    return matched


def _expand_implied_languages(skill_ids: set[str], taxonomy: TaxonomyBundle) -> set[str]:
    langs: set[str] = set()
    for sid in skill_ids:
        spec = taxonomy.skills_by_id.get(sid)
        if spec is None:
            continue
        if spec.category == "language":
            langs.add(spec.id)
        for imp in spec.implies:
            imp_spec = taxonomy.skills_by_id.get(imp)
            if imp_spec and imp_spec.category == "language":
                langs.add(imp_spec.id)
    return langs


def extract_skills(
    *,
    title: str,
    sections: JobSections,
    taxonomy: TaxonomyBundle | None = None,
) -> SkillsFacts:
    """Extract skills from title, requirements, and nice-to-have sections."""
    tax = taxonomy or load_taxonomy()

    title_skills = _match_skills(title, tax)
    title_langs = _expand_implied_languages(title_skills, tax)

    req_source = sections.requirements if sections.has_explicit_sections else sections.full_text
    req_skills = _match_skills(req_source, tax)
    nth_skills = _match_skills(sections.nice_to_have, tax) - req_skills
    all_skills = title_skills | req_skills | nth_skills | _match_skills(sections.full_text, tax)

    req_langs = _expand_implied_languages(req_skills, tax)
    req_frameworks = {
        sid
        for sid in req_skills
        if (spec := tax.skills_by_id.get(sid)) is not None and spec.category == "framework"
    }
    req_other = {
        sid
        for sid in req_skills
        if (spec := tax.skills_by_id.get(sid)) is not None
        and spec.category not in {"language", "framework"}
    }

    return SkillsFacts(
        in_title=tuple(sorted(title_skills)),
        in_title_languages=tuple(sorted(title_langs)),
        required_languages=tuple(sorted(req_langs)),
        required_frameworks=tuple(sorted(req_frameworks)),
        required_other=tuple(sorted(req_other)),
        nice_to_have=tuple(sorted(nth_skills)),
        all_mentioned=tuple(sorted(all_skills)),
    )
