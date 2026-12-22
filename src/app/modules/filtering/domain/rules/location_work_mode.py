from typing import ClassVar

from app.modules.filtering.domain.entities.filter_entity import (
    FilterProfile,
    RuleOutcome,
    RuleResult,
    UnknownVisaPolicy,
)
from app.modules.filtering.domain.extractors import ExtractedFacts
from app.modules.filtering.domain.rules.base import JobView
from app.modules.jobs.domain.services.normalization.location import country_in_region


class LocationAndWorkModeRule:
    id: ClassVar[str] = "location_and_work_mode"

    def evaluate(
        self,
        job: JobView,
        facts: ExtractedFacts,
        profile: FilterProfile,
    ) -> RuleResult:
        home = profile.home_country_code.strip().upper()
        accepted_modes = {m.strip().lower() for m in profile.accepted_work_modes}
        relocation_regions = [r.strip().upper() for r in profile.relocation_regions if r.strip()]

        # 1. Work mode preference check (when work mode is known)
        if job.work_mode and accepted_modes and job.work_mode.lower() not in accepted_modes:
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.REJECT,
                message=f"Work mode '{job.work_mode}' is not in your accepted modes ({', '.join(sorted(accepted_modes))}).",
            )

        countries = sorted(set(facts.countries) | {c.upper() for c in job.countries if c})

        # 2. Home country always passes without visa/relocation checks
        if home and home in countries:
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.PASS,
                message=f"Located in your home country ({home}); visa/relocation check skipped.",
            )

        # 3. Remote role handling (respecting country/region-locked remote scopes)
        # Never treat explicitly hybrid or onsite roles as remote-only even if the
        # provider flagged a location with is_remote=True (e.g. Ashby Hybrid roles).
        all_locations_remote = bool(job.locations_parsed) and all(
            bool(loc.get("is_remote")) for loc in job.locations_parsed
        )
        is_remote = (job.work_mode == "remote") or (
            job.work_mode is None and all_locations_remote
        )
        if is_remote:
            scopes = list(facts.remote_scopes)
            if not scopes:
                scopes = ["GLOBAL"]

            for scope in scopes:
                if scope == "GLOBAL":
                    return RuleResult(
                        rule=self.id,
                        outcome=RuleOutcome.PASS,
                        message="Global remote role; location unrestricted.",
                    )
                if home and (scope == home or country_in_region(home, scope)):
                    return RuleResult(
                        rule=self.id,
                        outcome=RuleOutcome.PASS,
                        message=f"Remote role covers your home country/region ({scope}).",
                    )

            # Country/region-locked remote role inside a target relocation region
            # passes if the posting explicitly offers visa sponsorship or relocation.
            reloc_scopes = [
                scope
                for scope in scopes
                if any(country_in_region(scope, reg) for reg in relocation_regions)
            ]
            if reloc_scopes and facts.visa_relocation.has_positive and not facts.visa_relocation.has_negative:
                evidence = (
                    facts.visa_relocation.visa_positive or facts.visa_relocation.relocation_positive
                )[0]
                return RuleResult(
                    rule=self.id,
                    outcome=RuleOutcome.PASS,
                    message=(
                        f"Remote role in target relocation region ({', '.join(reloc_scopes)}) "
                        "with visa/relocation support mentioned."
                    ),
                    evidence=evidence,
                )

            scope_label = ", ".join(scopes)
            if profile.respect_remote_scope:
                return RuleResult(
                    rule=self.id,
                    outcome=RuleOutcome.REJECT,
                    message=(
                        f"Remote role is restricted to {scope_label}, which does not include "
                        f"your home country ({home})."
                    ),
                    evidence=", ".join(
                        str(loc.get("raw", "")) for loc in job.locations_parsed if loc.get("raw")
                    )
                    or None,
                )
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.PASS,
                message=f"Remote role ({scope_label}) accepted (remote scope check disabled).",
            )

        # 4. Onsite / Hybrid / Unknown work mode outside home country
        matching_relocation_countries = [
            cc
            for cc in countries
            if any(country_in_region(cc, reg) for reg in relocation_regions)
        ]

        if matching_relocation_countries:
            vr = facts.visa_relocation
            if vr.has_negative and not vr.has_positive:
                return RuleResult(
                    rule=self.id,
                    outcome=RuleOutcome.REJECT,
                    message=(
                        f"Located in {', '.join(matching_relocation_countries)} and description "
                        "indicates no visa sponsorship or relocation."
                    ),
                    evidence=vr.negative[0],
                )
            if vr.has_positive:
                evidence = (vr.visa_positive or vr.relocation_positive)[0]
                return RuleResult(
                    rule=self.id,
                    outcome=RuleOutcome.PASS,
                    message=(
                        f"Located in target relocation region ({', '.join(matching_relocation_countries)}) "
                        "with visa/relocation support mentioned."
                    ),
                    evidence=evidence,
                )

            if profile.unknown_visa_policy == UnknownVisaPolicy.REJECT:
                return RuleResult(
                    rule=self.id,
                    outcome=RuleOutcome.REJECT,
                    message=(
                        f"Located in {', '.join(matching_relocation_countries)} with no visa "
                        "or relocation info mentioned."
                    ),
                )
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.UNKNOWN,
                message=(
                    f"Located in target relocation region ({', '.join(matching_relocation_countries)}), "
                    "but no visa/relocation policy was found — needs review."
                ),
            )

        if countries:
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.REJECT,
                message=(
                    f"Onsite/hybrid location ({', '.join(countries)}) is outside your home "
                    f"country ({home}) and relocation regions ({', '.join(relocation_regions) or 'none'})."
                ),
            )

        return RuleResult(
            rule=self.id,
            outcome=RuleOutcome.UNKNOWN,
            message="Could not determine job country or remote scope — needs review.",
        )
