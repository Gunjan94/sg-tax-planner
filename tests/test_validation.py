"""Input validation: wrong-type JSON must give a clean error, never a traceback or a silent wrong answer."""

import io
import json
import runpy
from decimal import Decimal as D
from pathlib import Path

import pytest

from sgtax import Parent, Profile, ValidationError, calculate, cli

ROOT = Path(__file__).resolve().parent.parent

BAD_PROFILES = {
    "age_string": {"ya": 2027, "age": "35"},
    "age_float": {"ya": 2027, "age": 35.5},
    "age_null": {"ya": 2027, "age": None},
    "age_bool": {"ya": 2027, "age": True},
    "ya_string": {"ya": "2027", "age": 35},
    "ya_float": {"ya": 2027.0, "age": 35},
    "ya_path_traversal": {"ya": "../x", "age": 35},
    "months_string": {"ya": 2027, "age": 35, "months_employed": "12"},
    "months_float": {"ya": 2027, "age": 35, "months_employed": 5.5},
    "children_string": {"ya": 2027, "age": 35, "children": "2"},
    "children_negative": {"ya": 2027, "age": 35, "children": -2},
    "children_1000": {"ya": 2027, "age": 35, "children": 1000},
    "children_disability_float": {"ya": 2027, "age": 35, "children": 2, "children_with_disability": 1.5},
    "spouse_supported_string": {"ya": 2027, "age": 35, "spouse_supported": "false"},
    "has_disability_int": {"ya": 2027, "age": 35, "has_disability": 1},
    "family_topup_string": {"ya": 2027, "age": 35, "family_topup_eligible": "no"},
    "residency_list": {"ya": 2027, "age": 35, "residency": ["foreigner"]},
    "parents_string": {"ya": 2027, "age": 35, "parents": "x"},
    "parents_unknown_key": {"ya": 2027, "age": 35, "parents": [{"foo": 1}]},
    "parents_item_not_dict": {"ya": 2027, "age": 35, "parents": [1]},
    "parents_flag_string": {"ya": 2027, "age": 35, "parents": [{"disability": "no"}]},
    "parents_three": {"ya": 2027, "age": 35, "parents": [{}, {}, {}]},
    "top_level_list": [1, 2],
    "salary_huge": {"ya": 2027, "age": 35, "monthly_salary": "1e30"},
    "salary_just_over_cap": {"ya": 2027, "age": 35, "other_income": "10000000.01"},
    "salary_bool": {"ya": 2027, "age": 35, "monthly_salary": True},
    "override_huge": {"ya": 2027, "age": 35, "cpf_employee_override": "1e30"},
}


@pytest.mark.parametrize("data", BAD_PROFILES.values(), ids=BAD_PROFILES.keys())
def test_bad_profile_is_a_validation_error(data):
    with pytest.raises(ValidationError):
        calculate(Profile.from_dict(data))


def test_money_cap_is_inclusive():
    p = Profile.from_dict({"ya": 2027, "age": 35, "other_income": "10000000"})
    assert p.other_income == D(10_000_000)


def test_parent_flags_are_checked_on_direct_construction():
    with pytest.raises(ValidationError):
        Parent(living_with_taxpayer="yes")  # type: ignore[arg-type]


@pytest.mark.parametrize("data", BAD_PROFILES.values(), ids=BAD_PROFILES.keys())
@pytest.mark.parametrize("command", ["calc", "plan"])
def test_cli_reports_bad_profile_with_exit_code_2(data, command, monkeypatch, capsys):
    monkeypatch.setattr("sys.stdin", io.StringIO(json.dumps(data)))
    assert cli.main([command, "-"]) == 2
    captured = capsys.readouterr()
    assert captured.err.startswith("error: ")
    assert "Traceback" not in captured.err
    assert captured.out == ""


@pytest.mark.parametrize("exc", [TypeError("boom"), ArithmeticError("boom")])
def test_cli_catches_type_and_arithmetic_errors(exc, monkeypatch, capsys):
    def explode(_profile):
        raise exc

    monkeypatch.setattr("sys.stdin", io.StringIO('{"ya": 2027, "age": 35}'))
    monkeypatch.setattr(cli, "calculate", explode)
    assert cli.main(["calc", "-"]) == 2
    assert capsys.readouterr().err == "error: boom\n"


def test_spouse_relief_disability_ignores_the_income_limit():
    # IRAS: the income condition does not apply to Spouse Relief (Disability).
    p = Profile(ya=2027, age=45, spouse_supported=True, spouse_has_disability=True, spouse_income=D(50_000))
    r = calculate(p)
    assert r.reliefs["spouse_relief"] == D(5_500)
    assert "SPOUSE_INCOME_TOO_HIGH" not in [w.code for w in r.warnings]


def test_spouse_relief_without_disability_still_has_the_income_limit():
    r = calculate(Profile(ya=2027, age=45, spouse_supported=True, spouse_income=D(50_000)))
    assert "spouse_relief" not in r.reliefs
    assert "SPOUSE_INCOME_TOO_HIGH" in [w.code for w in r.warnings]


def test_golden_fixture_matches_generator():
    """web/tests/golden.json must be exactly what scripts/make_golden.py produces."""
    generator = runpy.run_path(str(ROOT / "scripts" / "make_golden.py"))
    assert (ROOT / "web" / "tests" / "golden.json").read_text(encoding="utf-8") == generator["render"]()
