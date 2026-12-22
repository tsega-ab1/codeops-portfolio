export const CATEGORIES = ["DELIVERY_FAILURE", "FOOD_QUALITY", "PAYMENT", "ACCOUNT", "OTHER"] as const;
export type Category = (typeof CATEGORIES)[number];
export const URGENCIES = ["LOW", "HIGH"] as const;
export type Urgency = (typeof URGENCIES)[number];

export type TriageStatus = "PENDING" | "CLASSIFIED" | "FALLBACK";

// Store what it produced, so that in six months "why was this ticket buried?" has an answer.
export interface TriageAudit {
  promptVersion: string; // a hash of the prompt file: change a word and it changes
  model: string;
  sentText: string; // exactly what left the system, AFTER personal data was removed
  rawOutput?: string; // what the model said (cut short): untrusted text, never rendered as HTML
  reason?: "timeout" | "budget" | "provider" | "not_json" | "invalid_values"; // why the fallback was used
  inTok: number;
  outTok: number;
  cached: boolean;
  ms: number;
}

export interface SupportMessage {
  id: number;
  customerId: number;
  text: string;
  createdAt: string;
  triageStatus: TriageStatus;
  category?: Category;
  urgency?: Urgency;
  triage?: TriageAudit;
}
