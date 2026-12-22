from dataclasses import dataclass
from typing import Any

from app.modules.filtering.domain.extractors.experience import ExperienceFacts, extract_experience
from app.modules.filtering.domain.extractors.sections import JobSections, split_sections
from app.modules.filtering.domain.extractors.skills import SkillsFacts, extract_skills
from app.modules.filtering.domain.extractors.spoken_language import (
    SpokenLanguageFacts,
    extract_spoken_languages,
)
from app.modules.filtering.domain.extractors.visa_relocation import (
    VisaRelocationFacts,
    extract_visa_relocation,
)
from app.modules.filtering.domain.taxonomy.loader import TaxonomyBundle, load_taxonomy


@dataclass(frozen=True, slots=True)
class ExtractedFacts:
    sections: JobSections
    experience: ExperienceFacts
    skills: SkillsFacts
    visa_relocation: VisaRelocationFacts
    spoken_languages: SpokenLanguageFacts
    countries: tuple[str, ...]
    remote_scopes: tuple[str, ...]

    def to_dict(self) -> dict[str, Any]:
        return {
            "min_years": self.experience.min_years,
            "max_years": self.experience.max_years,
            "experience_evidence": self.experience.evidence,
            "skills_in_title": list(self.skills.in_title),
            "skills_required_languages": list(self.skills.required_languages),
            "skills_required_frameworks": list(self.skills.required_frameworks),
            "skills_required_other": list(self.skills.required_other),
            "skills_nice_to_have": list(self.skills.nice_to_have),
            "visa_positive": list(self.visa_relocation.visa_positive),
            "relocation_positive": list(self.visa_relocation.relocation_positive),
            "visa_relocation_negative": list(self.visa_relocation.negative),
            "spoken_languages_required": list(self.spoken_languages.required),
            "spoken_languages_preferred": list(self.spoken_languages.preferred),
            "countries": list(self.countries),
            "remote_scopes": list(self.remote_scopes),
            "has_explicit_sections": self.sections.has_explicit_sections,
        }


def extract_all_facts(
    *,
    title: str,
    description_html: str | None,
    description_text: str,
    locations_parsed: list[dict[str, Any]],
    taxonomy: TaxonomyBundle | None = None,
) -> ExtractedFacts:
    tax = taxonomy or load_taxonomy()
    sections = split_sections(
        description_html=description_html,
        description_text=description_text,
    )
    experience = extract_experience(sections)
    skills = extract_skills(title=title, sections=sections, taxonomy=tax)
    visa_reloc = extract_visa_relocation(description_text, taxonomy=tax)
    spoken = extract_spoken_languages(sections, taxonomy=tax)

    countries = sorted(
        {
            str(loc["country_code"]).upper()
            for loc in locations_parsed
            if loc.get("country_code")
        }
    )
    remote_scopes = sorted(
        {
            str(loc["remote_scope"]).upper()
            for loc in locations_parsed
            if loc.get("is_remote") and loc.get("remote_scope")
        }
    )

    return ExtractedFacts(
        sections=sections,
        experience=experience,
        skills=skills,
        visa_relocation=visa_reloc,
        spoken_languages=spoken,
        countries=tuple(countries),
        remote_scopes=tuple(remote_scopes),
    )
