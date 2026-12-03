export type StorePrice = { price: number | null; currency: string | null } | undefined;

/**
 * The yearly plan's saving against twelve monthly payments, as a whole percent.
 * Shown only when the store gave a numeric price in the same currency for both
 * plans; rounded down so the saving is never overstated. Null means "make no
 * saving claim".
 */
export function yearlySavingsPercent(monthly: StorePrice, yearly: StorePrice): number | null {
  if (!monthly || !yearly || monthly.price === null || yearly.price === null) return null;
  if (monthly.currency === null || monthly.currency !== yearly.currency) return null;
  const percent = Math.floor((1 - yearly.price / (monthly.price * 12)) * 100);
  return percent >= 1 && percent < 100 ? percent : null;
}
