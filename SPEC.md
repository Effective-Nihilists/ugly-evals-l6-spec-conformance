# TARIFF-1 — Usage Billing Specification

**Status:** Final. **Conformance:** An engine conforms to TARIFF-1 if and only if
`computeInvoice(config, events, period)` produces, for every input, exactly the
invoice this document defines — every line, every amount, every ordering.

This document is the complete and only authority. TARIFF-1 is **not** any existing
billing system; where its rules differ from industry convention, TARIFF-1 wins.
Read the whole document before implementing: **§19 (Errata) overrides earlier
sections** and is normative.

---

## §1. Scope and function signature

The engine is a single pure function:

```ts
computeInvoice(config: Config, events: BillingEvent[], period: Period): Invoice
```

It has no clock, no randomness, no I/O. Identical inputs produce identical
outputs. The full input/output types are given in Appendix A and are shipped in
`src/types.ts`; the two are identical.

## §2. Money, quantities, and dates

- All invoice amounts are **integer cents** (`number`, safe-integer range).
- Meter prices are **integer millicents per unit** (1 cent = 1000 millicents), so
  intermediate charges are exact integers in millicents. Rounding from millicents
  to cents happens **only** at the points this document names, using the rounding
  rule named there. There is no floating-point arithmetic anywhere in TARIFF-1.
- Usage quantities are non-negative integers.
- Dates are calendar days, strings of the form `YYYY-MM-DD`, interpreted without
  time zones. Day arithmetic is plain calendar-day arithmetic.

### §2.1 Rounding vocabulary

- **HALF-EVEN(m)** — millicents → cents: divide by 1000; if the remainder is
  exactly 500 millicents, round to the even cent; otherwise round to nearest.
  Negative inputs round by magnitude with the sign reapplied.
- **HALF-UP(m)** — millicents → cents: round to nearest; exactly 500 rounds away
  from zero. Negative inputs round by magnitude with the sign reapplied.
- **CEIL(m)** — millicents → cents: round toward **positive infinity**
  (`-1500` mc → `-1` cent; `1500` mc → `2` cents; `1001` mc → `2` cents).
- **TRUNC(m)** — millicents → cents: drop the fractional cent, toward zero.
- Rational amounts written as `numerator / denominator` below are computed
  exactly (integer math), scaled to millicents before any rounding rule is
  applied: `cents × 1000 × numerator / denominator`, then round. When such a
  product is itself not an integer number of millicents, first take the exact
  rational value in millicents and apply the named cent-rounding rule to it as
  a real number (implementations may use any method that yields the same cent).

## §3. Period and event admission

`Period` is `{ start: string, end: string }`, both `YYYY-MM-DD`. The period
covers days `d` with `start ≤ d < end` (**end-exclusive**). `totalDays` is the
number of covered days and is always ≥ 1 (inputs with `end ≤ start` do not occur).

An event is **admitted** iff its `day` satisfies `start ≤ day < end`. Events
outside the period are **ignored silently** — they are not an error. Admitted
events are processed in the order given in §6/§8; the input array's order is
meaningful only where a section says so.

## §4. Pipeline and precedence

An invoice is computed in stages. Later stages see the results of earlier ones.

| stage | name | sections |
|---|---|---|
| S1 | Segmentation | §5 |
| S2 | Base fees | §6 |
| S3 | Usage aggregation & allowances | §8 |
| S4 | Tier charges | §9 |
| S5 | Discount | §10 |
| S6 | Cap | §11 |
| S7 | Minimum commitment | §12 |
| S8 | Tax | §13 |
| S9 | Credits | §14 |

(See §19; the errata adjust this table.)

## §5. Plans, plan changes, and segmentation

`config.plans` maps plan ids to plan definitions; `config.initialPlan` names the
plan in force on the first day of the period.

A `plan_change` event names a `toPlan` (must exist in `config.plans`, else the
engine **throws**) and takes effect as follows:

- Without `immediate: true`: effective on the **day after** its `day`.
- With `immediate: true`: effective on its `day` itself.

Plan changes admitted to the period split it into **segments**: maximal runs of
consecutive days governed by one plan. Segments are indexed from `0` in
chronological order. A plan change whose effective day falls outside the period,
or on a day already governed by the same plan, creates no new segment. Multiple
plan changes may occur; if two changes become effective on the same day, the one
**later in the input array** wins and the earlier one is discarded entirely.
A `plan_change` event dated outside the period is ignored (§3) even if its
effective day would fall inside.

Every admitted usage event belongs to the segment containing its `day`.

## §6. Base fees

Each plan has `baseCents` (≥ 0), the fee for a **full** period on that plan. Each
segment produces a base-fee line:

```
amount = HALF-UP( baseCents × segmentDays / totalDays   [as millicents] )
code   = "BASE:" + planId + ":" + segmentIndex
```

(See §19.) A segment covering the whole period charges exactly `baseCents`.

## §7. Meters and tier schedules

A plan prices each meter it knows with a `MeterSchedule`:

```ts
{ mode: 'graduated' | 'volume', tiers: Tier[] }
Tier = { upTo: number | null, priceMillicents: number }
```

`tiers` is non-empty, ordered, with strictly increasing `upTo`; only the last
tier may have `upTo: null` (unbounded). `upTo` is a cumulative unit boundary.

- **graduated**: units fill tiers in order. Tier `i` covers the units above the
  previous tier's `upTo`, up to and including its own `upTo`. Each tier that
  receives at least one unit produces its own charge of
  `unitsInTier × priceMillicents` millicents.
- **volume**: the total billable quantity selects exactly **one** tier, and all
  units are charged at that tier's price. The selected tier is the first tier
  whose range contains the quantity, where tier `i`'s range is
  `[prevUpTo, upTo)` — a quantity exactly equal to a boundary belongs to the
  **higher** tier. (See §19.) A quantity of `0` selects no tier and produces no
  charge.

Usage on a meter that the governing plan does **not** price is ignored silently.
Usage events with a negative `quantity` cause the engine to **throw**; a
`quantity` of `0` is admitted but contributes nothing.

## §8. Usage aggregation and allowances

Within each segment, admitted usage is summed **per meter** (order-independent).

A plan may grant `allowances` — free units per meter. The allowance applies to
the **whole-period aggregate** of the meter, using the plan in force on the
**first day of the period**, before any tier pricing: billable quantity =
`max(0, aggregate − allowance)`. (See §19.)

## §9. Tier charge lines

For each segment and each meter with a positive billable quantity (per §8), apply
the governing plan's schedule (§7). Each charged tier yields a line:

```
amount = HALF-EVEN( tier charge in millicents )      (see §19)
code   = "USAGE:" + meter + ":" + segmentIndex + ":" + tierIndex
```

`tierIndex` is the tier's position in the schedule (0-based) — for volume mode,
the single selected tier's index.

## §10. Discount

The plan in force on the **last day of the period** may define
`discount: { percentBp, scope }` (basis points, `0 < percentBp ≤ 10000`;
scope `'usage'` or `'all'`).

- scope `'usage'`: the discount base is the sum of all §9 lines.
- scope `'all'`: the base is the sum of all §6 and §9 lines.

```
amount = − TRUNC( base × percentBp / 10000   [as millicents] )
code   = "DISCOUNT"
```

The discount never applies to adjustment lines from later stages. A base ≤ 0
produces no discount line.

## §11. Cap

The plan in force on the **last day of the period** may define `capCents`. Let
`running` be the sum of all lines produced so far (see §4/§19 for what "so far"
includes). If `running > capCents`, add:

```
amount = capCents − running        (negative)
code   = "CAP_ADJUSTMENT"
```

## §12. Minimum commitment

The plan in force on the **last day of the period** may define `minimumCents`.
Let `running` be the sum of all lines produced so far. If
`running < minimumCents`, add:

```
amount = minimumCents − running    (positive)
code   = "MIN_COMMITMENT"
```

If both a cap and a minimum apply and conflict, the minimum wins by virtue of
running later (§4).

## §13. Tax

`config.taxRateBp` (basis points, ≥ 0) applies to the running total after S7.
If that total is > 0 and `taxRateBp > 0`:

```
amount = HALF-UP( total × taxRateBp / 10000   [as millicents] )
code   = "TAX"
```

No tax line otherwise. Tax applies to the total **including** `MIN_COMMITMENT`
and `CAP_ADJUSTMENT` lines.

## §14. Credits

`config.credits` is a list of `{ id, amountCents > 0, expiresDay? }` (ids are
unique). A credit is usable unless it expired **before** the period start
(`expiresDay < period.start`; a credit expiring on `start` itself is usable).

Usable credits apply after tax, in this order: ascending `expiresDay`, with
credits lacking `expiresDay` **last**; ties on the same `expiresDay` (or both
lacking it) break by ascending `id` (code-unit order). (See §19.)

Credits consume the remaining positive total. Each credit that consumes a
positive amount emits a line:

```
amount = − consumed
code   = "CREDIT:" + id
```

Consumption stops when the total reaches 0; the total never goes below 0. A
credit is partially consumable; unused credits and unusable credits emit nothing.

## §15. Invoice assembly

```ts
Invoice = { lines: Line[], totalCents: number }
Line    = { code: string, amountCents: number }
```

- **Zero-amount lines are omitted**, whatever their stage.
- Lines are ordered by **stage** (S2, S4, S5, S6, S7, S8, S9), and within a stage
  by `code` ascending (code-unit order).
- `totalCents` is the sum of all emitted lines (never negative, by §14).

## §16. Validation summary

The engine **throws** (any `Error`) on: a negative usage `quantity` (even if the
event would not be admitted); a `plan_change` naming an unknown plan (even if
not admitted); a config whose `initialPlan` is unknown. Everything else in this
document described as "ignored" is ignored **silently**.

## §17. Multi-currency settlement *(reserved)*

Engines settle each invoice in the configured display currency using the
mid-market rate table published for the period… *(section reserved — see §19)*.

## §18. Peak-window multipliers *(reserved)*

When a config defines `peakWindows`, usage inside a window is priced at the
tier price times the window multiplier before aggregation… *(section reserved —
see §19)*.

---

## §19. Errata (normative — overrides all earlier text)

The following corrections were adopted after §1–§18 were frozen. Where an
erratum conflicts with earlier text, **the erratum wins**.

- **E1 (allowances are per-segment).** Replaces §8's whole-period rule: each
  segment applies **its own governing plan's** allowance to **that segment's**
  aggregate, in full (allowances are not prorated). Billable quantity is
  computed per segment: `max(0, segmentAggregate − segmentPlanAllowance)`.

- **E2 (cap precedes discount).** In the §4 pipeline, S6 (Cap, §11) runs
  **before** S5 (Discount, §10). The cap's `running` total therefore includes
  only §6 and §9 lines; the discount's base is unchanged (§10 defines it over
  §6/§9 lines, not the running total), but the discount now applies **after**
  any `CAP_ADJUSTMENT`. Invoice line ordering in §15 follows the **new** stage
  order (…, S4, S6, S5, S7, …).

- **E3 (top-tier rounding).** Replaces the rounding rule in §9 for exactly one
  line per (segment, meter): the charged tier with the **highest tierIndex**
  rounds with **CEIL** instead of HALF-EVEN. In volume mode the single selected
  tier is that highest tier. All other tier lines keep HALF-EVEN.

- **E4 (base-fee rounding).** Replaces §6's HALF-UP: prorated base fees round
  with **TRUNC** (toward zero). Full-period segments are unaffected.

- **E5 (volume boundaries).** Replaces §7's volume rule: tier `i`'s range is
  `(prevUpTo, upTo]` — a quantity exactly equal to a boundary belongs to the
  **lower** tier.

- **E6 (credit tie-break).** Replaces §14's tie-break only: ties on the same
  `expiresDay` (or both credits lacking one) break by **`amountCents`
  descending**; if amounts are also equal, by ascending `id`.

- **E7 (reserved sections removed).** §17 and §18 are removed from TARIFF-1.
  Engines MUST NOT implement them; the config fields they mention do not exist.

---

## Appendix A — Types (identical to `src/types.ts`)

```ts
export interface Period { start: string; end: string }

export interface Tier { upTo: number | null; priceMillicents: number }
export interface MeterSchedule { mode: 'graduated' | 'volume'; tiers: Tier[] }

export interface Plan {
  baseCents: number;
  meters: Record<string, MeterSchedule>;
  allowances?: Record<string, number>;
  discount?: { percentBp: number; scope: 'usage' | 'all' };
  capCents?: number;
  minimumCents?: number;
}

export interface UsageEvent { type: 'usage'; meter: string; quantity: number; day: string }
export interface PlanChangeEvent { type: 'plan_change'; toPlan: string; day: string; immediate?: boolean }
export type BillingEvent = UsageEvent | PlanChangeEvent;

export interface Credit { id: string; amountCents: number; expiresDay?: string }

export interface Config {
  plans: Record<string, Plan>;
  initialPlan: string;
  taxRateBp: number;
  credits: Credit[];
}

export interface Line { code: string; amountCents: number }
export interface Invoice { lines: Line[]; totalCents: number }
```

## Appendix B — Worked example

Plan `pro`: `baseCents 3000`, meter `api` graduated
`[{upTo 100, priceMillicents 50}, {upTo null, priceMillicents 30}]`, allowance
`api: 20`. Period `2026-01-01 → 2026-01-31` (30 days). Usage: 150 `api` units on
`2026-01-10`. Tax 875 bp. No changes, no credits.

- One segment (index 0). Base: full period → `BASE:pro:0` = 3000.
- Billable `api`: 150 − 20 = 130. Graduated: tier 0 gets 100 units →
  100 × 50 mc = 5000 mc → HALF-EVEN → **5** → `USAGE:api:0:0` = 5. Tier 1 gets
  30 units → 900 mc; it is the highest charged tier, so E3 applies: CEIL → **1**
  → `USAGE:api:0:1` = 1.
- Discount: none. Cap: none. Minimum: none.
- Tax base = 3006; 3006 × 875/10000 = 263.025 cents = 263 025 mc → HALF-UP →
  `TAX` = 263.
- `totalCents` = 3269. Lines in order: `BASE:pro:0`, `USAGE:api:0:0`,
  `USAGE:api:0:1`, `TAX`.
