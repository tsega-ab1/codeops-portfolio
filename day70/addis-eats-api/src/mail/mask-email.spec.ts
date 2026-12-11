import { maskEmail, maskEmailsIn } from "./mask-email.js";

describe("maskEmail", () => {
  it("keeps three characters and the domain", () => expect(maskEmail("almaz@example.et")).toBe("alm***@example.et"));
  it("keeps ONE character of a very short name, so little is revealed", () => expect(maskEmail("ab@example.et")).toBe("a***@example.et"));
  it("reveals nothing about something that is not an address", () => {
    expect(maskEmail("not an address")).toBe("***");
    expect(maskEmail("@example.et")).toBe("***");
    expect(maskEmail("")).toBe("***");
  });
});

describe("maskEmailsIn (a provider's error message often quotes the recipient)", () => {
  it("masks every address inside free text", () => {
    const masked = maskEmailsIn("550 almaz@example.et: mailbox unavailable; cc dawit@example.et");
    expect(masked).toBe("550 alm***@example.et: mailbox unavailable; cc daw***@example.et");
    expect(masked).not.toMatch(/almaz@|dawit@/);
  });
  it("leaves text without an address alone", () => expect(maskEmailsIn("connection timed out")).toBe("connection timed out"));
});
