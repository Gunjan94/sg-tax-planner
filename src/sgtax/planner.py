"""Planner: how much tax can still be saved before the year-end deadline.

The planner never invents numbers. Every figure comes from re-running
``calculate`` on a modified profile, so a recommendation and the calculator can
never disagree.

This is a calculator, not financial advice. SRS money is locked until
retirement and CPF top-ups cannot be withdrawn, so the planner reports the tax
saved next to the cash that gets locked away.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import date
from decimal import Decimal
from typing import Any

from .models import Profile
from .rules import load_rules
from .tax import ZERO, bracket_edges, calculate, gross_tax

ACTION_FIELDS = {
    "cpf_self": "cpf_cash_topup_self",
    "srs": "srs_contribution",
    "cpf_family": "cpf_cash_topup_family",
}

ACTION_NOTES = {
    "cpf_self": (
        "Cash top-up to your own CPF Special or Retirement Account. Relief is capped at $8,000 and "
        "by the room left under the Full Retirement Sum. CPF must receive it by 31 December."
    ),
    "srs": (
        "Supplementary Retirement Scheme contribution, in cash, by 31 December or your SRS "
        "operator's cut-off. The money is locked until retirement; only 50% of withdrawals "
        "are taxable then. No refund once contributed."
    ),
    "cpf_family": (
        "Cash top-up to a spouse, parent, grandparent or sibling's CPF account. The recipient's "
        "annual income must not exceed $8,000 (spouse and siblings). Capped at $8,000."
    ),
}


def _room(profile: Profile, action: str) -> Decimal:
    rules = load_rules(profile.ya)
    topup = rules.section("cpf_cash_top_up")
    if action == "srs":
        cap = Decimal(
            rules.section("srs")["cap_foreigner" if profile.residency == "foreigner" else "cap_citizen_or_spr"]
        )
        return max(ZERO, cap - profile.srs_contribution)
    if action == "cpf_self":
        if profile.residency == "foreigner":
            return ZERO
        room = max(ZERO, Decimal(topup["self_cap"]) - profile.cpf_cash_topup_self)
        if profile.sa_ra_topup_headroom is not None:
            room = min(room, profile.sa_ra_topup_headroom)
        return room
    if action == "cpf_family":
        if not profile.family_topup_eligible:
            return ZERO
        return max(ZERO, Decimal(topup["family_cap"]) - profile.cpf_cash_topup_family)
    raise KeyError(action)


def _with_extra(profile: Profile, extra: dict[str, Decimal]) -> Profile:
    changes = {ACTION_FIELDS[a]: getattr(profile, ACTION_FIELDS[a]) + amt for a, amt in extra.items() if amt}
    return replace(profile, **changes)


def plan(
    profile: Profile,
    today: date | None = None,
    preference: tuple[str, ...] = ("cpf_self", "srs", "cpf_family"),
) -> dict[str, Any]:
    rules = load_rules(profile.ya)
    base = calculate(profile)
    today = today or date.today()
    deadline = date(rules.income_year, 12, 31)

    relief_room = max(ZERO, rules.relief_cap - base.reliefs_claimed)
    useful_limit = min(relief_room, base.chargeable_income)

    # Each action on its own, as a what-if.
    options = []
    for action in ACTION_FIELDS:
        room = _room(profile, action)
        amount = min(room, useful_limit)
        saved = ZERO
        if amount > 0:
            saved = base.net_tax - calculate(_with_extra(profile, {action: amount})).net_tax
        options.append(
            {
                "action": action,
                "room": room,
                "useful_amount": amount,
                "tax_saved": saved,
                "tax_saved_per_1000": (saved / amount * 1000).quantize(Decimal("0.01")) if amount else ZERO,
                "note": ACTION_NOTES[action],
            }
        )

    # All actions together, filled in the caller's preference order.
    remaining = useful_limit
    combined_amounts: dict[str, Decimal] = {}
    for action in preference:
        take = min(_room(profile, action), remaining)
        if take > 0:
            combined_amounts[action] = take
            remaining -= take
    combined_total = sum(combined_amounts.values(), ZERO)
    after = calculate(_with_extra(profile, combined_amounts)) if combined_amounts else base

    # Bracket edges that are within reach of the extra relief the taxpayer can still make.
    reachable = min(useful_limit, sum((_room(profile, a) for a in ACTION_FIELDS), ZERO))
    sweet_spots = []
    for edge in reversed(bracket_edges(rules)):
        if edge >= base.chargeable_income:
            continue
        needed = base.chargeable_income - edge
        if needed > reachable:
            break
        sweet_spots.append(
            {
                "extra_relief_needed": needed,
                "chargeable_income_after": edge,
                "tax_saved": gross_tax(base.chargeable_income, rules) - gross_tax(edge, rules),
            }
        )

    return {
        "ya": profile.ya,
        "rules_status": rules.status,
        "deadline": deadline.isoformat(),
        "days_left": (deadline - today).days,
        "deadline_passed": today > deadline,
        "current_net_tax": base.net_tax,
        "marginal_rate": base.marginal_rate,
        "relief_room_under_cap": relief_room,
        "useful_extra_relief": useful_limit,
        "options": options,
        "combined": {
            "preference_order": list(preference),
            "amounts": combined_amounts,
            "total_contribution": combined_total,
            "net_tax_after": after.net_tax,
            "tax_saved": base.net_tax - after.net_tax,
            "cash_locked_after_tax_saving": combined_total - (base.net_tax - after.net_tax),
        },
        "bracket_sweet_spots": sweet_spots,
        "warnings": [w.__dict__ for w in base.warnings],
        "disclaimer": (
            "Estimate for planning. Not tax or financial advice. Confirm with IRAS and your SRS or CPF provider."
        ),
    }
