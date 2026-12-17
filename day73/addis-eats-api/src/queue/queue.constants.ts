// Three queues, one per KIND of work, so a flood of one cannot starve another and each can be watched on its own.
export const NOTIFICATIONS_QUEUE = "notifications";
export const AI_QUEUE = "ai";
export const MAINTENANCE_QUEUE = "maintenance";

export const JOB = {
  orderConfirmed: "order-confirmed",
  orderStatusChanged: "order-status-changed",
  triageSupportMessage: "triage-support-message",
  sweepOrphans: "sweep-orphans",
} as const;

// jobId IS the idempotency key: BullMQ refuses a second job with an id that already exists.
// NO COLONS: BullMQ throws "Custom Id cannot contain :" (the deck's `order-confirmed:4821` would fail), and an id that is
// only digits is refused too. Dashes and a word in front keep both rules happy.
export const jobIds = {
  orderConfirmed: (orderId: number): string => `order-confirmed-${orderId}`,
  orderStatusChanged: (orderId: number, to: string): string => `order-status-${orderId}-${to.toLowerCase()}`,
  triageSupportMessage: (messageId: number): string => `triage-support-message-${messageId}`,
  sweepOrphans: (minute: number): string => `sweep-orphans-${minute}`,
} as const;
