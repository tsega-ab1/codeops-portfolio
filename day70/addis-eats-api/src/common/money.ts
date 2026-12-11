// Prices are integers of santim (100 santim = 1 ETB). This is the ONE place a santim amount becomes text, so the API,
// the receipt email and (later) the order screen can never disagree about a total.
export function formatEtb(santim: number): string {
  const sign = santim < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(santim));
  const birr = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, "0");
  return `${sign}${birr.toLocaleString("en-US")}.${cents} ETB`; // 24000 -> "240.00 ETB"
}
