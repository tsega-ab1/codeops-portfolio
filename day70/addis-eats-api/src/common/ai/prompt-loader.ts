import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface Prompt {
  text: string;
  version: string; // the first 8 hex characters of the file's hash: change a word and the version changes
}

// A PROMPT IS CODE: it decides what the endpoint does, so it lives in a file, in version control, reviewed in a pull request,
// diffable, and testable against a case set. Loaded at STARTUP, so a missing file stops the app now and not at the first customer.
export function loadPrompt(directory: string, file: string): Prompt {
  const text = readFileSync(join(directory, file), "utf8").trim();
  if (text === "") throw new Error(`The prompt file ${file} is empty.`);
  return { text, version: createHash("sha256").update(text).digest("hex").slice(0, 8) };
}
