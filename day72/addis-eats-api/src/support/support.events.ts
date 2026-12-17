// The service says what happened and forgets. TODAY a listener classifies the message in-process, off the request path;
// Day 68 replaces the listener with a durable queue (retries, scheduling) and nothing else changes.
export const SUPPORT_EVENTS = { created: "support.message.created" } as const;

export interface SupportMessageCreated {
  messageId: number;
  authorEmail: string; // used ONLY to strip the author's own name from the text before it leaves the system
}
