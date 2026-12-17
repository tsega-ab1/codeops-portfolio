// MINIMISATION: the least text that lets the model do the job. A triage classifier needs the complaint and nothing else.
// Putting a phone number in a prompt sends personal data to a third-party processor in another jurisdiction: that needs a decision, a
// contract and a privacy notice, not a developer's convenience. So strip before you send, in ONE place, and test that you did.
//
// Honest limit: a name inside free text cannot be removed reliably by a regular expression. We remove what we KNOW (the author's own name,
// taken from their account) and every pattern we can recognise (phones, emails, links, long numbers).
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const LINK = /https?:\/\/\S+/gi;
const ETHIOPIAN_PHONE = /(?:\+?251|0)[\s-]?[79](?:[\s-]?\d){8}/g; // 09xxxxxxxx, 07xxxxxxxx, +2519xxxxxxxx
const LONG_NUMBER = /\d[\d\s-]{5,}\d/g; // an account, card or reference number: 7 digits or more

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function redactPersonalData(text: string, knownNames: readonly string[] = []): string {
  let out = text.replace(EMAIL, "[EMAIL]").replace(LINK, "[LINK]").replace(ETHIOPIAN_PHONE, "[PHONE]").replace(LONG_NUMBER, "[NUMBER]");
  for (const name of knownNames) {
    if (name.length < 3) continue;
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(name)}(?![\\p{L}\\p{N}])`, "giu"), "[NAME]");
  }
  return out;
}

// "almaz.bekele@example.et" -> ["almaz", "bekele"]
export function namesFromEmail(email: string): string[] {
  const local = email.split("@")[0] ?? "";
  return local.split(/[._+\-\d]+/).filter((part) => part.length >= 3);
}
