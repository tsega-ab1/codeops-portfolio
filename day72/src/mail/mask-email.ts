// Day 60's redaction, applied at the source: alm***@example.et is enough to debug with, and is not a customer's address
// sitting in a log file that gets shipped to a third party.
export function maskEmail(address: string): string {
  const at = address.lastIndexOf("@");
  if (at < 1) return "***"; // not an address: reveal nothing
  const local = address.slice(0, at);
  const shown = local.length > 3 ? local.slice(0, 3) : local.slice(0, 1);
  return `${shown}***${address.slice(at)}`;
}

// A provider's error message often quotes the recipient ("550 user@example.et: mailbox unavailable"):
// mask any address inside free text before it reaches a log line.
export function maskEmailsIn(text: string): string {
  return text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (match) => maskEmail(match));
}
