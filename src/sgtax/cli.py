"""Command line: ``sgtax calc profile.json`` and ``sgtax plan profile.json``."""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date

from . import Profile, UnsupportedYearError, ValidationError, calculate, plan, to_jsonable


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="sgtax", description="Singapore income tax calculator and planner")
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("calc", "plan"):
        p = sub.add_parser(name)
        p.add_argument("profile", help="Path to a profile JSON file, or - for stdin")
        if name == "plan":
            p.add_argument("--today", help="Override today's date (YYYY-MM-DD), for reproducible output")
    args = parser.parse_args(argv)

    try:
        raw = json.load(sys.stdin if args.profile == "-" else open(args.profile, encoding="utf-8"))
        profile = Profile.from_dict(raw)
        if args.command == "calc":
            out = calculate(profile)
        else:
            out = plan(profile, today=date.fromisoformat(args.today) if args.today else None)
    except (ValidationError, UnsupportedYearError, OSError, json.JSONDecodeError, TypeError, ArithmeticError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    json.dump(to_jsonable(out), sys.stdout, indent=2)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
