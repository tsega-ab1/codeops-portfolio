// A stranger's message and a missing one give the same answer (existence is a secret: Day 62), so there is only ONE error.
export class SupportMessageNotFoundError extends Error {
  constructor(public readonly messageId: number) {
    super(`Support message ${messageId} was not found`);
    this.name = "SupportMessageNotFoundError";
  }
}
