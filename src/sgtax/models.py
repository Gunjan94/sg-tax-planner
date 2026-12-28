"""Input model. Plain dataclasses, no third-party dependencies."""

from __future__ import annotations

from dataclasses import dataclass, field, fields
from decimal import Decimal
from typing import Any, Literal

Residency = Literal["citizen_or_spr", "foreigner"]


MAX_MONEY = Decimal(10_000_000)  # same limit as the browser engine
INT_FIELDS = ("ya", "age", "months_employed", "children", "children_with_disability")
BOOL_FIELDS = ("has_disability", "spouse_supported", "spouse_has_disability", "family_topup_eligible")


class ValidationError(ValueError):
    """Raised for input the engine cannot compute a trustworthy answer for."""


def money(value: Any, name: str = "value") -> Decimal:
    try:
        d = Decimal(str(value))
    except Exception as exc:  # noqa: BLE001 - re-raised with context
        raise ValidationError(f"{name} must be a number, got {value!r}") from exc
    if not d.is_finite():
        raise ValidationError(f"{name} must be finite")
    return d


@dataclass(frozen=True)
class Parent:
    living_with_taxpayer: bool = False
    disability: bool = False

    def __post_init__(self) -> None:
        for f in fields(self):
            if type(getattr(self, f.name)) is not bool:
                raise ValidationError(f"parent {f.name} must be true or false")


@dataclass(frozen=True)
class Profile:
    """One taxpayer for one Year of Assessment.

    All money is in SGD for the *income year* (the calendar year before the YA).
    """

    ya: int
    age: int  # age during the income year; used for CPF band and Earned Income Relief
    residency: Residency = "citizen_or_spr"
    has_disability: bool = False

    # Employment income
    monthly_salary: Decimal = Decimal(0)  # average monthly ordinary wage, before CPF
    months_employed: int = 12
    annual_bonus: Decimal = Decimal(0)  # additional wages
    other_employment_income: Decimal = Decimal(0)  # allowances etc. not subject to CPF
    employment_expenses: Decimal = Decimal(0)

    # Other income (already net of allowable expenses)
    other_income: Decimal = Decimal(0)
    donations_made: Decimal = Decimal(0)  # actual cash donated to approved IPCs

    # CPF override. Needed when the engine has no verified table for the case.
    cpf_employee_override: Decimal | None = None

    # Family
    spouse_supported: bool = False
    spouse_has_disability: bool = False
    spouse_income: Decimal = Decimal(0)
    children: int = 0
    children_with_disability: int = 0
    parents: tuple[Parent, ...] = ()

    # Voluntary retirement and insurance items already made in the income year
    life_insurance_premiums: Decimal = Decimal(0)
    cpf_cash_topup_self: Decimal = Decimal(0)
    cpf_cash_topup_family: Decimal = Decimal(0)
    srs_contribution: Decimal = Decimal(0)

    # Room that CPF allows for a self top-up (Full Retirement Sum minus balance).
    # None means "not provided"; the planner then assumes the statutory cap only.
    sa_ra_topup_headroom: Decimal | None = None
    # Whether a spouse, parent or sibling qualifies to receive a top-up for relief.
    family_topup_eligible: bool = False

    def __post_init__(self) -> None:
        for name in INT_FIELDS:
            if type(getattr(self, name)) is not int:
                raise ValidationError(f"{name} must be a whole number")
        for name in BOOL_FIELDS:
            if type(getattr(self, name)) is not bool:
                raise ValidationError(f"{name} must be true or false")
        if not isinstance(self.parents, tuple) or not all(isinstance(p, Parent) for p in self.parents):
            raise ValidationError("parents must be a list of parent objects")
        if not 16 <= self.age <= 110:
            raise ValidationError("age must be between 16 and 110")
        if not 0 <= self.months_employed <= 12:
            raise ValidationError("months_employed must be between 0 and 12")
        if self.residency not in ("citizen_or_spr", "foreigner"):
            raise ValidationError("residency must be 'citizen_or_spr' or 'foreigner'")
        for f in fields(self):
            v = getattr(self, f.name)
            if isinstance(v, Decimal) and v < 0:
                raise ValidationError(f"{f.name} must not be negative")
            if isinstance(v, Decimal) and v > MAX_MONEY:
                raise ValidationError(f"{f.name} must not exceed {MAX_MONEY:,}")
        if not 0 <= self.children <= 10:
            raise ValidationError("children must be between 0 and 10")
        if self.children_with_disability > self.children:
            raise ValidationError("children_with_disability cannot exceed children")

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Profile:
        if not isinstance(data, dict):
            raise ValidationError("profile must be a JSON object")
        known = {f.name: f for f in fields(cls)}
        unknown = set(data) - set(known)
        if unknown:
            raise ValidationError(f"Unknown fields: {', '.join(sorted(unknown))}")
        if "ya" not in data or "age" not in data:
            raise ValidationError("'ya' and 'age' are required")
        kwargs: dict[str, Any] = {}
        for name, value in data.items():
            if name == "parents":
                kwargs[name] = _parents_from_list(value)
            elif name == "cpf_employee_override" or name == "sa_ra_topup_headroom":
                kwargs[name] = None if value is None else money(value, name)
            elif isinstance(known[name].default, Decimal):
                kwargs[name] = money(value, name)
            else:
                kwargs[name] = value
        return cls(**kwargs)


def _parents_from_list(value: Any) -> tuple[Parent, ...]:
    if not isinstance(value, list) or not all(isinstance(p, dict) for p in value):
        raise ValidationError("parents must be a list of objects")
    allowed = {f.name for f in fields(Parent)}
    for p in value:
        unknown = set(p) - allowed
        if unknown:
            raise ValidationError(f"Unknown parent fields: {', '.join(sorted(unknown))}")
    return tuple(Parent(**p) for p in value)


@dataclass
class Warning_:
    code: str
    message: str


@dataclass
class Result:
    """Everything the engine decided, with the reasoning attached."""

    ya: int
    rules_status: str
    employment_income: Decimal
    net_employment_income: Decimal
    total_income: Decimal
    donation_deduction: Decimal
    assessable_income: Decimal
    reliefs: dict[str, Decimal]
    reliefs_claimed: Decimal
    reliefs_allowed: Decimal
    relief_cap_applied: bool
    chargeable_income: Decimal
    gross_tax: Decimal
    rebate: Decimal
    net_tax: Decimal
    marginal_rate: Decimal
    effective_rate: Decimal
    cpf_employee_contribution: Decimal
    warnings: list[Warning_] = field(default_factory=list)
