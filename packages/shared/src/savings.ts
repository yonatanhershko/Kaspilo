/**
 * The onboarding budget step's savings preview (docs/spec.md "Onboarding", screen 3):
 * what setting aside 10% of the monthly budget adds up to. Amounts in minor units.
 * It only shows numbers; nothing is saved.
 */
export type SavingsTier = 1 | 2 | 3 | 4 | 5;

export type SavingsPreview = { month: number; halfYear: number; year: number; tier: SavingsTier };

/** Below this budget (100 whole units) there is nothing worth showing. */
const SMALLEST_BUDGET = 10_000;

/** Which "that is like …" line fits, by the monthly budget. Same limits in every currency. */
function tierOf(budget: number): SavingsTier {
  if (budget <= 200_000) return 1;
  if (budget <= 400_000) return 2;
  if (budget <= 800_000) return 3;
  if (budget < 1_000_000) return 4;
  return 5;
}

export function savingsPreview(budget: number | null): SavingsPreview | null {
  if (budget === null || budget < SMALLEST_BUDGET) return null;
  // 10% of the budget, rounded half-up to a whole unit.
  const month = Math.floor((budget + 500) / 1000) * 100;
  return { month, halfYear: month * 6, year: month * 12, tier: tierOf(budget) };
}
