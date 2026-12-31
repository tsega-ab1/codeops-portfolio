import { Inject, Injectable, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as argon2 from "argon2";
import { USER_REPOSITORY } from "./users.repository.js";
import type { NewUser, UserRepository } from "./users.repository.js";
import type { User } from "./user.types.js";
import { SEED_USERS } from "./users.seed.js";

@Injectable()
export class UsersService implements OnModuleInit {
  constructor(
    @Inject(USER_REPOSITORY) private readonly repo: UserRepository,
    private readonly config: ConfigService,
  ) {}

  // The five development users, one per role plus a second customer. Skipped entirely in production.
  async onModuleInit(): Promise<void> {
    if (this.config.get<string>("NODE_ENV") === "production") return;
    const password = this.config.getOrThrow<string>("SEED_PASSWORD");
    // Seed only missing accounts. A persistent repository must not create duplicate
    // users on every restart or reset their refresh-token state.
    for (const seed of SEED_USERS) {
      if (await this.repo.findByEmail(seed.email)) continue;
      await this.repo.create({
        email: seed.email,
        roles: seed.roles,
        restaurantId: seed.restaurantId,
        passwordHash: await argon2.hash(password),
      });
    }
  }

  findByEmail(email: string): Promise<User | undefined> {
    return this.repo.findByEmail(email);
  }

  findById(id: number): Promise<User | undefined> {
    return this.repo.findById(id);
  }

  create(data: NewUser): Promise<User> {
    return this.repo.create(data);
  }

  setRefreshHash(id: number, hash: string | null): Promise<void> {
    return this.repo.setRefreshHash(id, hash);
  }
}
