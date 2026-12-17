import { InjectQueue } from "@nestjs/bullmq";
import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { OnEvent } from "@nestjs/event-emitter";
import { Queue } from "bullmq";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { withTimeout } from "../common/with-timeout.js";
import { envMs } from "../config/queue.config.js";
import { AI_QUEUE, JOB, jobIds } from "../queue/queue.constants.js";
import { SUPPORT_EVENTS } from "./support.events.js";
import type { SupportMessageCreated } from "./support.events.js";
import { SUPPORT_REPOSITORY } from "./support.repository.js";
import type { SupportRepository } from "./support.repository.js";
import { TriageListener } from "./support.service.js";
import { TriageService } from "./triage.service.js";

// Day 67's TriageListener classified in-process: fast, but a restart lost the message's triage and a provider outage became FALLBACK at once.
// Today the same event enqueues a job instead (the TODO in support.events.ts). The payload is the message ID: the author's email stays out of Redis.
@Injectable()
export class TriageEnqueuer {
  // Day 67's listener, kept as the FALLBACK when Redis is unreachable. It is built by hand, not registered as a provider,
  // so its @OnEvent does not subscribe a second time.
  private readonly inProcess: TriageListener;

  constructor(
    @InjectPinoLogger(TriageEnqueuer.name) private readonly logger: PinoLogger,
    @Inject(SUPPORT_REPOSITORY) repo: SupportRepository,
    triage: TriageService,
    private readonly config: ConfigService,
    @InjectQueue(AI_QUEUE) private readonly queue: Queue,
  ) {
    this.inProcess = new TriageListener(repo, triage);
  }

  @OnEvent(SUPPORT_EVENTS.created)
  async onCreated(event: SupportMessageCreated): Promise<void> {
    try {
      await withTimeout(
        // 3 attempts, not 5: every attempt is a metered model call
        this.queue.add(JOB.triageSupportMessage, { messageId: event.messageId }, { jobId: jobIds.triageSupportMessage(event.messageId), attempts: 3 }),
        envMs(this.config.get<string>("QUEUE_ADD_TIMEOUT_MS"), 1_500),
        "queue.add",
      );
      this.logger.info({ messageId: event.messageId }, "triage queued");
    } catch (error) {
      this.logger.error({ messageId: event.messageId, error: error instanceof Error ? error.message : String(error) }, "queue unavailable: triaging in-process instead");
      await this.inProcess.onCreated(event).catch((inner: unknown) => {
        this.logger.error({ messageId: event.messageId, error: inner instanceof Error ? inner.message : String(inner) }, "in-process triage failed too: the message stays PENDING for a human");
      });
    }
  }
}
