"""Singapore personal income tax calculator and planner (deterministic core)."""

from .models import Parent, Profile, Result, ValidationError
from .planner import plan
from .rules import UnsupportedYearError, load_rules, supported_years
from .serialize import to_jsonable
from .tax import calculate

__all__ = [
    "Parent",
    "Profile",
    "Result",
    "UnsupportedYearError",
    "ValidationError",
    "calculate",
    "load_rules",
    "plan",
    "supported_years",
    "to_jsonable",
]
__version__ = "0.1.0"
