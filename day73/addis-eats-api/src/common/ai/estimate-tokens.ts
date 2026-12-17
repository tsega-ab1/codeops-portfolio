// A rough token estimate, for the fake and for streams (which carry no usage block). English is about 4 characters a token;
// Amharic is about ONE token per character, so the same sentence costs several times more and uses the context window faster.
// That is not a neutral fact for an Ethiopian product: measure it (a tokeniser playground), never assume it.
export function estimateTokens(text: string): number {
  let ascii = 0;
  let other = 0;
  for (const character of text) {
    if ((character.codePointAt(0) ?? 0) < 128) ascii++;
    else other++;
  }
  return Math.ceil(ascii / 4) + other;
}
