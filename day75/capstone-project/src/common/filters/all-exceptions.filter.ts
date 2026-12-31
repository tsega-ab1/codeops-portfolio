import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { InvalidCredentialsError, InvalidRefreshTokenError } from "../../auth/auth.errors.js";
import { EmailAlreadyRegisteredError } from "../../users/user.errors.js";
import { SupportMessageNotFoundError } from "../../support/support.errors.js";
import { DishNotFoundError, DishNotOnMenuError } from "../../dishes/dish.errors.js";
import {
  InvalidTransitionError,
  OrderNotFoundError,
  PaymentDeclinedError,
} from "../../orders/order.errors.js";
import {
  RestaurantClosedError,
  RestaurantNotFoundError,
} from "../../restaurants/restaurant.errors.js";

// Just the parts of the HTTP objects we use, so we need no `any`
interface HttpResponse {
  status(code: number): { json(body: unknown): void };
}
interface HttpRequest {
  url: string;
  headers: Record<string, string | string[] | undefined>;
}

// THE ERROR CONTRACT, as code. docs/api-standard.md says the same thing in prose.
// When a domain error is added, exactly two places change: this table and that page.
const STATUS_BY_ERROR: ReadonlyArray<readonly [new (...args: never[]) => Error, number]> = [
  [OrderNotFoundError, 404],
  [RestaurantNotFoundError, 404],
  [DishNotFoundError, 404],
  [InvalidTransitionError, 409],
  [RestaurantClosedError, 409],
  [DishNotOnMenuError, 422],
  [PaymentDeclinedError, 402],
  [InvalidCredentialsError, 401],
  [InvalidRefreshTokenError, 401],
  [EmailAlreadyRegisteredError, 409],
  [SupportMessageNotFoundError, 404],
];

// The body parser (and anything built on the http-errors package) throws plain Errors that carry a status.
// A 413 or a malformed-JSON 400 is the CLIENT's mistake, so it must not be reported as our bug.
function isClientHttpError(e: unknown): e is { status: number } {
  return (
    typeof e === "object" && e !== null &&
    "status" in e && typeof (e as { status: unknown }).status === "number" &&
    (e as { status: number }).status >= 400 && (e as { status: number }).status < 500 &&
    "expose" in e && (e as { expose: unknown }).expose === true
  );
}

const CLIENT_MESSAGES: Readonly<Record<number, string>> = {
  400: "Malformed request body",
  413: "Request body is too large (the limit is 100 kb)",
  415: "Unsupported content type",
};

type ErrorRecord = Record<string, unknown>;

function asRecord(value: unknown): ErrorRecord | undefined {
  return typeof value === "object" && value !== null ? value as unknown as ErrorRecord : undefined;
}

function postgresDetails(error: unknown): { sqlState?: string; constraint?: string; column?: string } {
  const seen = new Set<unknown>();
  const visit = (value: unknown): { sqlState?: string; constraint?: string; column?: string } => {
    if (!value || seen.has(value)) return {};
    seen.add(value);
    const record = asRecord(value);
    if (!record) return {};
    const code = typeof record["code"] === "string" ? record["code"] as string : undefined;
    const meta = asRecord(record["meta"]);
    const sqlState =
      (code && /^[0-9A-Z]{5}$/.test(code) && !code.startsWith("P") ? code : undefined) ??
      (typeof meta?.["code"] === "string" ? meta["code"] as string : undefined);
    const constraint =
      (typeof record["constraint"] === "string" ? record["constraint"] as string : undefined) ??
      (typeof record["constraint_name"] === "string" ? record["constraint_name"] as string : undefined) ??
      (typeof meta?.["constraint"] === "string" ? meta["constraint"] as string : undefined) ??
      (typeof meta?.["constraint_name"] === "string" ? meta["constraint_name"] as string : undefined);
    const column =
      (typeof record["column"] === "string" ? record["column"] as string : undefined) ??
      (typeof meta?.["column"] === "string" ? meta["column"] as string : undefined);
    if (sqlState || constraint || column) return { sqlState, constraint, column };
    const caused = visit(record["cause"]);
    if (caused.sqlState || caused.constraint || caused.column) return caused;
    return visit(meta?.["cause"]);
  };
  return visit(error);
}

function databaseField(constraint?: string, column?: string, target?: unknown): string | undefined {
  const name = [constraint, column, ...(Array.isArray(target) ? target : [target])]
    .filter((part): part is string => typeof part === "string")
    .join(" ");
  const normalized = name.toLowerCase();
  if (/email/.test(normalized)) return "email";
  if (/area/.test(normalized)) return "area";
  if (/status/.test(normalized)) return "status";
  if (/payment_method/.test(normalized)) return "paymentMethod";
  if (/telebirr_phone|phone/.test(normalized)) return "phone";
  if (/sku/.test(normalized)) return "sku";
  if (/customer_user_id|customer_fk/.test(normalized)) return "customerId";
  if (/restaurant_id|restaurant_fk/.test(normalized)) return "restaurantId";
  if (/dish_id|dish_fk/.test(normalized)) return "dishId";
  if (/quantity/.test(normalized)) return "quantity";
  if (/customer_name/.test(normalized)) return "customer";
  if (/total_santim/.test(normalized)) return "totalSantim";
  return undefined;
}

@Catch() // no argument = everything, including errors nobody wrote a class for
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<HttpResponse>();
    const req = http.getRequest<HttpRequest>();

    const { status, message } = this.translate(exception);

    // Only OUR bugs are logged as errors: the detail goes to the log, never to the client
    if (status >= 500) {
      this.logger.error(
        exception instanceof Error ? exception.message : String(exception),
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    // Five fields on every error, whatever went wrong
    res.status(status).json({
      statusCode: status,
      message,
      path: req.url,
      timestamp: new Date().toISOString(),
      requestId: this.requestId(req),
    });
  }

  private translate(e: unknown): { status: number; message: unknown } {
    // 1 - Nest's own exceptions (validation, ParseIntPipe, unknown route) already carry a status
    if (e instanceof HttpException) {
      const body = e.getResponse();
      const message =
        typeof body === "object" && body !== null && "message" in body
          ? (body as { message: unknown }).message
          : e.message;
      return { status: e.getStatus(), message };
    }

    // 2 - our domain errors
    for (const [type, status] of STATUS_BY_ERROR) {
      if (e instanceof type) return { status, message: e.message };
    }

    // 3 - Prisma known errors. Keep these mappings in one global place so every route
    // preserves the Module 4 five-field envelope.
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === "P2002") {
        const field = databaseField(undefined, undefined, e.meta?.target);
        return { status: 409, message: field ? `${field} already exists` : "A record with these values already exists" };
      }
      if (e.code === "P2003") {
        const field = databaseField(undefined, undefined, e.meta?.field_name);
        return { status: 422, message: field ? `${field} refers to a record that does not exist` : "A related record does not exist" };
      }
      if (e.code === "P2025") return { status: 404, message: "The requested record was not found" };
      if (e.code === "P2011") return { status: 422, message: "A required database value is missing" };
      if (e.code === "P2024" || e.code === "P2034" || e.code === "P2037") {
        return { status: 503, message: "The database is busy or unavailable; retry the request" };
      }
      if (e.code === "P2004") {
        const field = databaseField(undefined, undefined, e.meta?.database_error);
        return { status: 422, message: field ? `${field} is invalid` : "The submitted data violates a database constraint" };
      }
      if (e.code === "P2000") {
        const field = databaseField(undefined, undefined, e.meta?.column_name);
        return { status: 422, message: field ? `${field} is too long` : "A value is too long for its database column" };
      }
    }

    // Raw PostgreSQL constraint errors may be wrapped by the Prisma engine. Inspect
    // structured SQLSTATE/constraint metadata; never parse the human error message.
    const pg = postgresDetails(e);
    if (pg.sqlState) {
      if (pg.sqlState === "23505") {
        const field = databaseField(pg.constraint, pg.column);
        return { status: 409, message: field ? `${field} already exists` : "A record with these values already exists" };
      }
      if (["23503", "23502", "23514", "22001"].includes(pg.sqlState)) {
        const field = databaseField(pg.constraint, pg.column);
        return { status: 422, message: field ? `${field} is invalid` : "The submitted data violates a database rule" };
      }
      if (["40001", "40P01"].includes(pg.sqlState)) {
        return { status: 503, message: "The database transaction could not be completed; retry the request" };
      }
    }

    // 4 - the body parser's own client errors: 413 too large, 400 malformed JSON
    if (isClientHttpError(e)) return { status: e.status, message: CLIENT_MESSAGES[e.status] ?? "Bad request" };

    // 5 - anything else is OUR bug, and the client learns nothing about it
    return { status: 500, message: "Internal server error" };
  }

  private requestId(req: HttpRequest): string | null {
    const header = req.headers["x-request-id"];
    return (Array.isArray(header) ? header[0] : header) ?? null;
  }
}
