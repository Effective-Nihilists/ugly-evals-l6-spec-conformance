import type { Config, BillingEvent, Period, Invoice } from './types';

/** Compute a TARIFF-1 invoice. See SPEC.md — including §19 (Errata). */
export function computeInvoice(config: Config, events: BillingEvent[], period: Period): Invoice {
  void config;
  void events;
  void period;
  throw new Error('not implemented');
}
