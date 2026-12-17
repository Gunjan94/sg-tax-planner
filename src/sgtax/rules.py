"""Versioned tax rules.

Every number the engine uses lives in ``data/ya<YEAR>.json`` together with the
sources it came from. Supporting a new Year of Assessment means adding a file,
not changing code.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from decimal import Decimal
from functools import cache
from importlib import resources
from typing import Any


class UnsupportedYearError(ValueError):
    """Raised when no rules file exists for the requested Year of Assessment."""


@dataclass(frozen=True)
class Bracket:
    width: Decimal | None  # None means "everything above"
    rate: Decimal


@dataclass(frozen=True)
class Rules:
    ya: int
    income_year: int
    status: str  # "verified" or "provisional"
    provisional_reason: str | None
    verified_on: str
    sources: tuple[str, ...]
    brackets: tuple[Bracket, ...]
    rebate_rate: Decimal
    rebate_cap: Decimal
    relief_cap: Decimal
    raw: dict[str, Any]

    def section(self, name: str) -> dict[str, Any]:
        return self.raw[name]


def _build(raw: dict[str, Any]) -> Rules:
    brackets = tuple(
        Bracket(None if b["width"] is None else Decimal(b["width"]), Decimal(b["rate"])) for b in raw["brackets"]
    )
    return Rules(
        ya=raw["ya"],
        income_year=raw["income_year"],
        status=raw["status"],
        provisional_reason=raw.get("provisional_reason"),
        verified_on=raw["verified_on"],
        sources=tuple(raw["sources"]),
        brackets=brackets,
        rebate_rate=Decimal(raw["rebate"]["rate"]),
        rebate_cap=Decimal(raw["rebate"]["cap"]),
        relief_cap=Decimal(raw["relief_cap"]),
        raw=raw,
    )


@cache
def load_rules(ya: int) -> Rules:
    path = resources.files("sgtax").joinpath("data", f"ya{ya}.json")
    if not path.is_file():
        raise UnsupportedYearError(f"No rules for YA {ya}. Supported: {', '.join(str(y) for y in supported_years())}")
    return _build(json.loads(path.read_text(encoding="utf-8")))


def supported_years() -> list[int]:
    years = []
    for entry in resources.files("sgtax").joinpath("data").iterdir():
        name = entry.name
        if name.startswith("ya") and name.endswith(".json"):
            years.append(int(name[2:-5]))
    return sorted(years)
