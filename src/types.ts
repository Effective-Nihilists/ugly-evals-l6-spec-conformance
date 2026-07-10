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
