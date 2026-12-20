/**
 * Dollars for display. Whole dollars unless `cents` is set and the amount has some, so a
 * $49.90 piece reads "$49.90" and a closet total reads "$1,452".
 */
export function formatMoney(value: number, cents = false): string {
  const digits = cents && Math.round(value * 100) % 100 !== 0 ? 2 : 0;
  return value.toLocaleString(undefined, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}
