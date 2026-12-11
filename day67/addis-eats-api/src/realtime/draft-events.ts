// The /dishes namespace contract. ADD fields, never rename or remove (there is no /v1 to hide behind).
// A draft goes to the person who asked: client.emit, never a room. It is the one case where emitting to a single socket is exactly right.
export const DRAFT_MESSAGES = { draftDescription: "draftDescription" } as const;

export const DRAFT_EVENTS = {
  chunk: "dish.description.chunk", // { dishId, piece }
  done: "dish.description.done", // { dishId }: the draft is COMPLETE
  failed: "dish.description.failed", // { dishId, reason }: discard whatever arrived, half a description is worse than none
} as const;

export interface DraftChunkEvent {
  dishId: number;
  piece: string;
}
export interface DraftDoneEvent {
  dishId: number;
}
export interface DraftFailedEvent {
  dishId: number;
  reason: "timeout" | "budget" | "provider" | "too_long" | "error";
}

export const MAX_DRAFT_CHARS = 1200;
