import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { EmailAlreadyRegisteredError } from "./user.errors.js";
import type { Role } from "../common/auth/auth.types.js";
import type { User } from "./user.types.js";

export const USER_REPOSITORY = "USER_REPOSITORY";
export type NewUser = Pick<User, "email" | "passwordHash" | "roles" | "restaurantId">;

export interface UserRepository {
  findByEmail(email: string): Promise<User | undefined>;
  findById(id: number): Promise<User | undefined>;
  create(data: NewUser): Promise<User>;
  setRefreshHash(id: number, hash: string | null): Promise<void>;
}

function toSafeNumber(value: bigint, field: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error(`${field} exceeds JavaScript's safe integer range`);
  return number;
}

function toBigInt(value: number, field: string): bigint {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${field} must be a safe positive integer`);
  return BigInt(value);
}

function toDomain(row: {
  id: bigint;
  email: string;
  passwordHash: string;
  refreshHash: string | null;
  restaurantId: bigint | null;
  roles: Array<{ role: string }>;
}): User {
  return {
    id: toSafeNumber(row.id, "users.id"),
    email: row.email,
    passwordHash: row.passwordHash,
    refreshHash: row.refreshHash,
    roles: row.roles.map((item) => item.role as Role),
    ...(row.restaurantId !== null ? { restaurantId: toSafeNumber(row.restaurantId, "users.restaurant_id") } : {}),
  };
}

function isUniqueEmailViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: unknown }).code === "P2002";
}

@Injectable()
export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByEmail(email: string): Promise<User | undefined> {
    const row = await this.prisma.user.findUnique({
      where: { email },
      include: { roles: { select: { role: true } } },
    });
    return row ? toDomain(row) : undefined;
  }

  async findById(id: number): Promise<User | undefined> {
    if (!Number.isSafeInteger(id) || id < 1) return undefined;
    const row = await this.prisma.user.findUnique({
      where: { id: toBigInt(id, "users.id") },
      include: { roles: { select: { role: true } } },
    });
    return row ? toDomain(row) : undefined;
  }

  async create(data: NewUser): Promise<User> {
    try {
      const row = await this.prisma.user.create({
        data: {
          email: data.email,
          passwordHash: data.passwordHash,
          restaurantId: data.restaurantId === undefined ? null : toBigInt(data.restaurantId, "users.restaurant_id"),
          roles: { create: data.roles.map((role) => ({ role })) },
        },
        include: { roles: { select: { role: true } } },
      });
      return toDomain(row);
    } catch (error) {
      if (isUniqueEmailViolation(error)) throw new EmailAlreadyRegisteredError();
      throw error;
    }
  }

  async setRefreshHash(id: number, hash: string | null): Promise<void> {
    if (!Number.isSafeInteger(id) || id < 1) return;
    await this.prisma.user.updateMany({
      where: { id: BigInt(id) },
      data: { refreshHash: hash },
    });
  }
}

// Kept for focused unit tests. Production binds PrismaUserRepository in UsersModule.
@Injectable()
export class InMemoryUserRepository implements UserRepository {
  private readonly users = new Map<number, User>();
  private nextId = 1;

  findByEmail(email: string): Promise<User | undefined> {
    return Promise.resolve([...this.users.values()].find((u) => u.email === email));
  }

  findById(id: number): Promise<User | undefined> {
    return Promise.resolve(this.users.get(id));
  }

  create(data: NewUser): Promise<User> {
    if ([...this.users.values()].some((u) => u.email === data.email)) {
      return Promise.reject(new EmailAlreadyRegisteredError());
    }
    const user: User = { id: this.nextId++, ...data, refreshHash: null };
    this.users.set(user.id, user);
    return Promise.resolve(user);
  }

  setRefreshHash(id: number, hash: string | null): Promise<void> {
    const user = this.users.get(id);
    if (user) user.refreshHash = hash;
    return Promise.resolve();
  }
}
