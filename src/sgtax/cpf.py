"""Employee CPF contribution estimate (drives CPF Relief).

Follows the CPF Board rules for monthly wages above $750: employee share on
ordinary wages is capped at the monthly ordinary wage ceiling, and additional
wages (bonus) are capped so that ordinary plus additional wages subject to CPF
stay within the annual wage ceiling. The employee share is rounded down to the
whole dollar.

Simplifications, all listed in docs/LIMITATIONS.md:
* one age band is used for the whole year
* the bonus is treated as one additional wage payment
* wages of $750 a month or less need ``cpf_employee_override``
"""

from __future__ import annotations

from decimal import ROUND_DOWN, Decimal

from .models import Profile, ValidationError
from .rules import Rules


def employee_cpf(profile: Profile, rules: Rules) -> Decimal:
    if profile.residency == "foreigner":
        return Decimal(0)
    if profile.cpf_employee_override is not None:
        return profile.cpf_employee_override

    cpf = rules.section("cpf")
    if profile.monthly_salary <= 750 and profile.monthly_salary > 0:
        raise ValidationError("Monthly wages of $750 or less use phased-in CPF rates. Provide cpf_employee_override.")

    if not band_is_loaded(profile.age, cpf):
        raise ValidationError(
            f"No verified CPF rate for age {profile.age} in income year "
            f"{cpf['income_year']}. Provide cpf_employee_override."
        )
    band = _band_for_age(profile.age, cpf)
    rate = Decimal(band["employee_rate"])

    ow_ceiling = Decimal(cpf["ow_ceiling_monthly"])
    annual_ceiling = Decimal(cpf["annual_wage_ceiling"])

    monthly_subject = min(profile.monthly_salary, ow_ceiling)
    monthly_share = (monthly_subject * rate).to_integral_value(rounding=ROUND_DOWN)
    ow_total_subject = monthly_subject * profile.months_employed

    aw_room = max(Decimal(0), annual_ceiling - ow_total_subject)
    aw_subject = min(profile.annual_bonus, aw_room)
    aw_share = (aw_subject * rate).to_integral_value(rounding=ROUND_DOWN)

    return monthly_share * profile.months_employed + aw_share


def _band_for_age(age: int, cpf: dict) -> dict:
    bands = cpf["bands"]
    for band in bands:
        max_age = band["max_age"]
        if max_age is None or age <= max_age:
            return band
    raise ValidationError("No CPF band for this age")  # pragma: no cover


def band_is_loaded(age: int, cpf: dict) -> bool:
    return any(b["max_age"] is None or age <= b["max_age"] for b in cpf["bands"])
