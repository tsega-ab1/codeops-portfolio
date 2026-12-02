import { formatEtb } from "./money.js";

describe("formatEtb", () => {
  it.each([
    [24000, "240.00 ETB"],
    [5, "0.05 ETB"],
    [0, "0.00 ETB"],
    [100, "1.00 ETB"],
    [123456789, "1,234,567.89 ETB"],
    [-1550, "-15.50 ETB"],
  ])("%d santim is %s", (santim, text) => {
    expect(formatEtb(santim)).toBe(text);
  });
});
