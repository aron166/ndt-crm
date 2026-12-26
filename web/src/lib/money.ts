/** Money on screen. Customer documents format their own, in Hungarian. */
export const money = (n: number) => `${Math.round(n).toLocaleString("en-GB")} Ft`;
/** Large sums, short: 5.9M Ft, 480k Ft. What would round to 1000k is 1M. */
export const moneyShort = (n: number) =>
  n >= 999_500 ? `${(n / 1e6).toLocaleString("en-GB", { maximumFractionDigits: 1 })}M Ft` : n >= 1e4 ? `${Math.round(n / 1e3)}k Ft` : money(n);
