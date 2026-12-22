import { estimateTokens } from "./estimate-tokens.js";
import { namesFromEmail, redactPersonalData } from "./redact.js";

describe("estimateTokens (Amharic costs several times more than English)", () => {
  it("is about 4 English characters a token", () => expect(estimateTokens("My food never arrived")).toBe(6));
  it("is about one token per Amharic character", () => expect(estimateTokens("የኔ ምግብ አልደረሰም")).toBeGreaterThan(estimateTokens("My food never arrived")));
  it("costs nothing for nothing", () => expect(estimateTokens("")).toBe(0));
});

describe("redactPersonalData (strip before you send: the classifier needs the complaint and nothing else)", () => {
  it.each(["0912345678", "0712345678", "+251912345678", "+251 91 234 5678", "09-12-34-56-78", "251912345678"])("removes the phone number %s", (phone) => {
    const out = redactPersonalData(`call me on ${phone} please`);
    expect(out).toBe("call me on [PHONE] please");
  });
  it("removes an email address and a link", () => {
    expect(redactPersonalData("write to almaz@example.et or see https://example.et/order/4821?x=1 now")).toBe("write to [EMAIL] or see [LINK] now");
  });
  it("removes a long account or card number, but not a quantity", () => {
    expect(redactPersonalData("account 1000123456789 was charged")).toBe("account [NUMBER] was charged");
    expect(redactPersonalData("I waited 2 hours for 3 dishes")).toBe("I waited 2 hours for 3 dishes");
  });
  it("removes the names it KNOWS, case-insensitively and as whole words only", () => {
    expect(redactPersonalData("Hi, I am ALMAZ. Almaz here", ["almaz"])).toBe("Hi, I am [NAME]. [NAME] here");
    expect(redactPersonalData("Almazing food", ["almaz"])).toBe("Almazing food");
  });
  it("ignores names too short to be safe to strip, and survives regular-expression characters in a name", () => {
    expect(redactPersonalData("go to the ab shop", ["ab"])).toBe("go to the ab shop");
    expect(() => redactPersonalData("text", ["a.b(c", "[x"])).not.toThrow();
  });
  it("leaves an ordinary complaint untouched, in either language", () => {
    for (const text of ["My food never arrived", "የኔ ምግብ አልደረሰም", "TeleBirr took the money twice"]) expect(redactPersonalData(text, ["almaz"])).toBe(text);
  });
});

describe("namesFromEmail", () => {
  it.each([
    ["almaz.bekele@example.et", ["almaz", "bekele"]],
    ["dawit_tesfaye+test@example.et", ["dawit", "tesfaye", "test"]],
    ["a1@example.et", []],
  ])("%s", (email, names) => expect(namesFromEmail(email)).toEqual(names));
});
