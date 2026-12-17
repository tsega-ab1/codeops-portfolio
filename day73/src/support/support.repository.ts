import { Injectable } from "@nestjs/common";
import type { SupportMessage } from "./support.types.js";

export const SUPPORT_REPOSITORY = Symbol("SUPPORT_REPOSITORY");

export interface SupportRepository {
  create(message: Omit<SupportMessage, "id">): SupportMessage;
  byId(id: number): SupportMessage | undefined;
  all(): SupportMessage[];
  save(message: SupportMessage): SupportMessage;
}

@Injectable()
export class InMemorySupportRepository implements SupportRepository {
  private readonly messages = new Map<number, SupportMessage>();
  private nextId = 1;

  create(message: Omit<SupportMessage, "id">): SupportMessage {
    const saved = { ...message, id: this.nextId++ };
    this.messages.set(saved.id, saved);
    return saved;
  }
  byId(id: number): SupportMessage | undefined {
    return this.messages.get(id);
  }
  all(): SupportMessage[] {
    return [...this.messages.values()];
  }
  save(message: SupportMessage): SupportMessage {
    this.messages.set(message.id, message);
    return message;
  }
}
