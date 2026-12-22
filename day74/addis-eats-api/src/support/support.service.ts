import { Inject, Injectable } from "@nestjs/common";
import { EventEmitter2, OnEvent } from "@nestjs/event-emitter";
import type { AuthenticatedUser } from "../common/auth/auth.types.js";
import { namesFromEmail } from "../common/ai/redact.js";
import { paginate } from "../common/page.js";
import type { Page } from "../common/page.js";
import type { CreateSupportMessageDto } from "./dto/create-support-message.dto.js";
import type { FindSupportMessagesQuery } from "./dto/find-support-messages.query.js";
import { SupportMessageNotFoundError } from "./support.errors.js";
import { SUPPORT_EVENTS } from "./support.events.js";
import type { SupportMessageCreated } from "./support.events.js";
import { SUPPORT_REPOSITORY } from "./support.repository.js";
import type { SupportRepository } from "./support.repository.js";
import type { SupportMessage } from "./support.types.js";
import { TriageService } from "./triage.service.js";

@Injectable()
export class SupportService {
  constructor(
    @Inject(SUPPORT_REPOSITORY) private readonly repo: SupportRepository,
    private readonly events: EventEmitter2,
  ) {}

  // Returns AT ONCE with triageStatus PENDING: nobody is waiting for the model, and a slow or failing provider must not fail a customer's message.
  create(dto: CreateSupportMessageDto, user: AuthenticatedUser): SupportMessage {
    const saved = this.repo.create({ customerId: user.id, text: dto.text, createdAt: new Date().toISOString(), triageStatus: "PENDING" }); // fields by NAME, never a spread of the body
    this.events.emit(SUPPORT_EVENTS.created, { messageId: saved.id, authorEmail: user.email } satisfies SupportMessageCreated);
    return this.present(saved, user);
  }

  // A stranger's message and a missing one are the SAME error (existence is a secret)
  findOne(id: number, user: AuthenticatedUser): SupportMessage {
    const message = this.repo.byId(id);
    if (!message || !this.canRead(user, message)) throw new SupportMessageNotFoundError(id);
    return this.present(message, user);
  }

  findAll(query: FindSupportMessagesQuery, user: AuthenticatedUser): Page<SupportMessage> {
    const rows = this.repo
      .all()
      .filter((m) => this.canRead(user, m)) // a collection is filtered too: a guard cannot see a list
      .filter((m) => (query.category ? m.category === query.category : true))
      .filter((m) => (query.urgency ? m.urgency === query.urgency : true))
      .sort((a, b) => b.id - a.id) // newest first
      .map((m) => this.present(m, user));
    return paginate(rows, query);
  }

  private canRead(user: AuthenticatedUser, message: SupportMessage): boolean {
    return user.roles.includes("staff") || message.customerId === user.id;
  }

  // The audit block (what was sent, what came back) is for staff: a customer sees the category, not the machinery
  private present(message: SupportMessage, user: AuthenticatedUser): SupportMessage {
    if (user.roles.includes("staff")) return message;
    const { triage: _audit, ...visible } = message;
    return visible;
  }
}

// Off the request path. TODAY: an in-process listener. Day 68: a queue with retries, and this class is what the worker will call.
@Injectable()
export class TriageListener {
  constructor(
    @Inject(SUPPORT_REPOSITORY) private readonly repo: SupportRepository,
    private readonly triage: TriageService,
  ) {}

  @OnEvent(SUPPORT_EVENTS.created)
  async onCreated(event: SupportMessageCreated): Promise<void> {
    const message = this.repo.byId(event.messageId);
    if (!message) return;
    const outcome = await this.triage.classify(message.text, namesFromEmail(event.authorEmail));
    this.repo.save({ ...message, triageStatus: outcome.status, category: outcome.category, urgency: outcome.urgency, triage: outcome.audit });
  }
}
