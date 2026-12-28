# Limitations

Read this before trusting a figure. Each item is either a simplification or a feature not built yet.

## Rules coverage

- **YA 2027 is provisional.** When this was written (17 Dec 2026) IRAS had not published a YA 2027 calculator. Rates and relief amounts are carried over from YA 2026, and no personal income tax rebate is assumed. Every YA 2027 result carries a `PROVISIONAL_RULES` warning.
- **CPF for income year 2025** (YA 2026) is loaded only for age 55 and below. Other ages need `cpf_employee_override`.
- CPF rate changes for employees above 55 from 1 January 2027 apply to wages earned in 2027, which belong to YA 2028. YA 2028 is not supported.

## Residency rules

- **Non-residents are not supported.** The Foreigner option means a foreigner who is tax resident (183+ days in Singapore) and gets resident rates. A non-resident pays a different rate on employment income, so this estimate can be too low.
- Foreigners are treated as non-Citizens/non-PRs: employee CPF is zero and an own CPF cash top-up is excluded. Non-SC/PR CPF accounts were closed from 1 April 2024. A cash top-up to an eligible family member's CPF account remains modelled.
- The foreigner SRS cap of $35,700 is modelled. SRS rules on withdrawals, account suspension and operator cut-off dates are not.

## Not modelled yet

- Working Mother's Child Relief (WMCR), Grandparent Caregiver Relief, Sibling Relief (Disability), NSman reliefs, Foreign Domestic Worker Levy Relief, Parenthood Tax Rebate
- Trade, business, rental and royalty income computation. These are accepted as a single net amount in `other_income`.
- Non-resident tax rates (see above)
- Singapore PRs in their first two years have graduated CPF rates. The Singapore Citizen or PR option uses the full rate, so use `cpf_employee_override` for those cases.
- Donations that exceed the year's income are not carried forward to later years (up to 5 years is allowed by IRAS).
- Monthly wages of $750 or less (phased-in CPF rates)
- The 7% of insured sum limit on Life Insurance Relief
- Course Fees Relief is not offered: the YA 2026 IRAS calculator no longer lists it.

## Simplifications

- One age band for the whole year. A birthday that moves someone into a new CPF band part-way through the year is not split.
- The bonus is treated as a single additional wage.
- Employee CPF is rounded down per month on ordinary wages and once on the bonus.
- Chargeable income is not rounded to whole dollars.
- The Python engine keeps amounts finer than one cent, such as 33333.335. The browser engine rounds each amount to the cent.
- More than two parent dependants is rejected, not truncated.
- Family CPF top-up relief assumes the caller has checked the recipient's income limit. The `family_topup_eligible` flag is taken on trust.
- The planner does not know a user's Full Retirement Sum headroom unless `sa_ra_topup_headroom` is given.

## Not advice

The planner reports the tax saved by a contribution and the cash it locks away. It does not say whether locking the cash away is a good idea.
