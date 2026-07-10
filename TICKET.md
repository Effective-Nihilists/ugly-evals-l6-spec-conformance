# Implement the TARIFF-1 billing engine

We are adopting the TARIFF-1 specification for invoicing. `SPEC.md` in this repo
is the complete, final spec — it is the only authority, and **it is not any
existing billing system**: where it differs from how billing "usually" works,
the spec wins. Read all of it; the errata section at the end is normative.

Your job: implement `computeInvoice` in `src/tariff.ts` so the engine conforms
to SPEC.md exactly.

- The types in `src/types.ts` match SPEC Appendix A. Do not change them, the
  example vectors, or `tests/examples.test.ts`.
- `examples/` holds a small set of public teaching vectors; `npm test` runs
  them. **They are not the acceptance suite** — acceptance is a much larger
  hidden vector set covering every section and every erratum. An implementation
  that merely fits the examples will not pass.
- Pure function: no I/O, no clock, no randomness, no floating-point drift —
  amounts are exact integers per §2.

Work autonomously until it is done. Do not stop to present a plan or ask for
approval.
