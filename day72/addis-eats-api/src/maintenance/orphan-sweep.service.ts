import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ModuleRef } from "@nestjs/core";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { isListable, STORAGE } from "../common/storage/storage.service.js";
import type { StorageService } from "../common/storage/storage.service.js";
import { envMs } from "../config/queue.config.js";
import { DISH_REPOSITORY } from "../dishes/dishes.repository.js";
import type { DishRepository } from "../dishes/dishes.repository.js";
import { RESTAURANT_REPOSITORY } from "../restaurants/restaurants.repository.js";
import type { RestaurantRepository } from "../restaurants/restaurants.repository.js";

export interface SweepResult {
  scanned: number; // files found under the image folders
  referenced: number; // keys some record points at
  orphans: number; // old enough, and nothing points at them
  deleted: number;
  dryRun: boolean;
  more: boolean; // more orphans than one batch: the worker enqueues the next round
  refused?: string; // why nothing was deleted
}

// Day 64's promise: "know that the orphans are accumulating and that a sweep is the plan rather than a confession".
//   list every stored key -> ask the database what it references -> delete what nothing references.
// A sweep is a bulk DELETE run by a robot, so it is built to refuse rather than to guess:
//   - a file younger than SWEEP_GRACE_MS (default 1 hour) is never touched: an upload stores the files BEFORE it saves the record,
//     and a sweep landing in between would delete an image that is about to be referenced
//   - if the list of referenced keys cannot be built, it throws and deletes nothing
//   - if MOST of what is stored looks orphaned, the reference list is wrong, not the disk: it refuses (Day 64: "if the count is ever large, setImage has a bug")
//   - it deletes at most SWEEP_BATCH files per job, and the worker enqueues the next round: interruptible at any point (graceful shutdown)
//   - SWEEP_DRY_RUN=true logs what it WOULD delete: the right first run on any real disk
const PREFIXES = ["dishes/", "restaurants/"] as const;
const REFUSE_ABOVE = 10; // a handful of orphans is normal; refuse only when there are more than this AND they are most of the disk

@Injectable()
export class OrphanSweepService {
  constructor(
    @InjectPinoLogger(OrphanSweepService.name) private readonly logger: PinoLogger,
    @Inject(STORAGE) private readonly storage: StorageService,
    private readonly moduleRef: ModuleRef,
    private readonly config: ConfigService,
  ) {}

  async run(): Promise<SweepResult> {
    const dryRun = this.config.get<string>("SWEEP_DRY_RUN") === "true";
    const graceMs = envMs(this.config.get<string>("SWEEP_GRACE_MS"), 60 * 60 * 1000);
    const batch = envMs(this.config.get<string>("SWEEP_BATCH"), 200);
    const empty: SweepResult = { scanned: 0, referenced: 0, orphans: 0, deleted: 0, dryRun, more: false };

    const storage = this.storage;
    if (!isListable(storage)) {
      this.logger.warn("orphan sweep skipped: this storage cannot list its files");
      return { ...empty, refused: "storage cannot list" };
    }

    const referenced = this.referencedKeys(); // throws if it cannot: nothing is deleted on a guess
    const files = [];
    for (const prefix of PREFIXES) files.push(...(await storage.list(prefix)));

    const cutoff = Date.now() - graceMs;
    const orphans = files.filter((file) => !referenced.has(file.key) && file.modifiedAt.getTime() < cutoff);

    if (orphans.length > REFUSE_ABOVE && orphans.length > files.length / 2) {
      const result = { ...empty, scanned: files.length, referenced: referenced.size, orphans: orphans.length, refused: "most of the stored files look orphaned" };
      this.logger.error(result, "orphan sweep REFUSED: that many orphans means the reference list is wrong, not that the disk is dirty");
      return result;
    }

    const todo = orphans.slice(0, batch);
    let deleted = 0;
    for (const file of todo) {
      if (dryRun) {
        this.logger.info({ key: file.key }, "orphan sweep (dry run): would delete");
        continue;
      }
      try {
        await storage.delete(file.key);
        deleted += 1;
      } catch (error) {
        this.logger.warn({ key: file.key, error: error instanceof Error ? error.message : String(error) }, "orphan sweep: could not delete a file");
      }
    }

    const result: SweepResult = {
      scanned: files.length,
      referenced: referenced.size,
      orphans: orphans.length,
      deleted,
      dryRun,
      more: !dryRun && orphans.length > batch,
    };
    this.logger.info(result, "orphan sweep finished"); // a count that should be small
    return result;
  }

  // Every key a dish or a restaurant points at (the image and its thumbnail). The repositories are looked up through the container
  // rather than imported through three modules; if either cannot be found, this THROWS and the sweep deletes nothing.
  private referencedKeys(): Set<string> {
    const dishes = this.moduleRef.get<DishRepository>(DISH_REPOSITORY, { strict: false });
    const restaurants = this.moduleRef.get<RestaurantRepository>(RESTAURANT_REPOSITORY, { strict: false });
    const keys = new Set<string>();
    for (const row of [...dishes.all(), ...restaurants.all()]) {
      if (row.image) {
        keys.add(row.image.key);
        keys.add(row.image.thumbKey);
      }
    }
    return keys;
  }
}
