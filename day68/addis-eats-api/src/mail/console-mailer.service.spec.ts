import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Logger } from "@nestjs/common";
import { ConsoleMailerService } from "./console-mailer.service.js";

describe("ConsoleMailerService", () => {
  let dir: string;
  let log: jest.SpyInstance;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "addis-mail-"));
    log = jest.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
  });
  afterEach(() => {
    log.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  });
  const input = { to: "almaz@example.et", subject: "Your Yod Abyssinia order is confirmed", html: "<p>hello</p>", text: "hello", idempotencyKey: "order-confirmed:4821" };

  it("writes the HTML and the plain text to files, and sends nothing anywhere", async () => {
    await new ConsoleMailerService(dir).send(input);
    const files = readdirSync(dir).sort();
    expect(files).toHaveLength(2);
    expect(files[0]).toMatch(/^\d+-order-confirmed_4821\.html$/);
    expect(readFileSync(join(dir, files[0]!), "utf8")).toBe("<p>hello</p>");
    expect(readFileSync(join(dir, files[1]!), "utf8")).toBe("hello");
  });

  it("logs a MASKED address and the subject, and never the full address or the body", async () => {
    await new ConsoleMailerService(dir).send(input);
    const line = String(log.mock.calls[0]?.[0]);
    expect(line).toBe('to=alm***@example.et subject="Your Yod Abyssinia order is confirmed"');
    expect(line).not.toContain("almaz@");
    expect(line).not.toContain("hello");
  });

  it("builds the file name from a SANITISED key, so a hostile key cannot write outside the folder", async () => {
    await new ConsoleMailerService(dir).send({ ...input, idempotencyKey: "../../etc/passwd" });
    const files = readdirSync(dir);
    expect(files).toHaveLength(2);
    expect(files.every((f) => !f.includes("/") && !f.includes(".."))).toBe(true);
    expect(existsSync(join(dir, "..", "etc"))).toBe(false);
  });

  it("can be made slow (development only), to show that a slow provider does not slow an order", async () => {
    const started = Date.now();
    await new ConsoleMailerService(dir, 60).send(input);
    expect(Date.now() - started).toBeGreaterThanOrEqual(50);
  });
});
