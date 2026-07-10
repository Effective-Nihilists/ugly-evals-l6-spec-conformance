import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { computeInvoice } from '../src/tariff';

// Public example vectors. These are a TEACHING SET, not the acceptance suite:
// conformance is graded against a much larger hidden vector set covering every
// section of SPEC.md. Passing these proves the API shape, not conformance.
const dir = new URL('../examples/', import.meta.url).pathname;
for (const f of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
  const v = JSON.parse(readFileSync(dir + f, 'utf8'));
  describe(f, () => {
    it(v.name, () => {
      if (v.expectThrow) expect(() => computeInvoice(v.config, v.events, v.period)).toThrow();
      else expect(computeInvoice(v.config, v.events, v.period)).toEqual(v.expected);
    });
  });
}
