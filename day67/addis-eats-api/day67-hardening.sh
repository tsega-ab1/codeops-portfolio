#!/usr/bin/env bash
# Day 67 hardening patch: support-message ownership and DTO validation regression.
set -euo pipefail
node <<'NODE'
const fs = require("node:fs");
const sp = "src/support/support.service.ts";
let s = fs.readFileSync(sp, "utf8");
s = s.replace("  id: number;\n  text: string;", "  id: number;\n  userId: number;\n  text: string;");
s = s.replace('create(text: string): { id: number; status: "PENDING" } {', 'create(text: string, userId: number): { id: number; status: "PENDING" } {');
s = s.replace('const record: SupportRecord = { id, text: this.minimise(text),', 'const record: SupportRecord = { id, userId, text: this.minimise(text),');
s = s.replace('find(id: number): SupportRecord | undefined { return this.records.get(id); }', 'find(id: number, userId: number): SupportRecord | undefined { const record = this.records.get(id); return record?.userId === userId ? record : undefined; }');
fs.writeFileSync(sp, s);
const cp = "src/support/support.controller.ts";
let c = fs.readFileSync(cp, "utf8");
c = c.replace('  find(@Param("id", ParseIntPipe) id: number) {\n    const record = this.support.find(id);',
'  find(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: AuthenticatedUser) {\n    const record = this.support.find(id, user.id);');
c = c.replace('return this.support.create(dto.text);','return this.support.create(dto.text, _user.id);');
fs.writeFileSync(cp, c);
NODE
cat > src/support/triage-result.dto.spec.ts <<'EOF'
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { TriageResultDto } from "./triage-result.dto.js";

describe("TriageResultDto", () => {
  it("accepts one of the five categories and two urgency values", async () => {
    const dto = plainToInstance(TriageResultDto, { category: "PAYMENT", urgency: "HIGH" });
    expect(await validate(dto)).toHaveLength(0);
  });
  it("rejects invented categories even if the model returns valid JSON", async () => {
    const dto = plainToInstance(TriageResultDto, { category: "REFUND_APPROVED", urgency: "HIGH" });
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });
  it("rejects missing and wrong-shaped fields", async () => {
    const dto = plainToInstance(TriageResultDto, { category: "OTHER", urgency: "URGENT", extra: true });
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });
});
EOF
echo "Day 67 support ownership and DTO regression tests installed."
