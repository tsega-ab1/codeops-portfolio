import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { CATEGORIES, URGENCIES } from "../support.types.js";
import type { Category, TriageStatus, Urgency } from "../support.types.js";

export class TriageAuditResponse {
  @ApiProperty({ example: "a3f9c2d1", description: "A hash of the prompt file used." }) promptVersion!: string;
  @ApiProperty({ example: "gpt-4o-mini" }) model!: string;
  @ApiProperty({ description: "Exactly what was sent to the model, after phone numbers, emails, links and the author's name were removed." }) sentText!: string;
  @ApiPropertyOptional({ description: "What the model replied (cut short). Untrusted text: never render it as HTML." }) rawOutput?: string;
  @ApiPropertyOptional({ enum: ["timeout", "budget", "provider", "not_json", "invalid_values"], description: "Why the fallback was used." }) reason?: string;
  @ApiProperty({ example: 160 }) inTok!: number;
  @ApiProperty({ example: 18 }) outTok!: number;
  @ApiProperty({ example: false }) cached!: boolean;
  @ApiProperty({ example: 412, description: "Milliseconds the model call took." }) ms!: number;
}

export class SupportMessageResponse {
  @ApiProperty({ example: 1 }) id!: number;
  @ApiProperty({ example: 2, description: "The user who wrote it." }) customerId!: number;
  @ApiProperty({ example: "My food never arrived" }) text!: string;
  @ApiProperty({ example: "2026-12-05T09:30:00.000Z" }) createdAt!: string;
  @ApiProperty({ enum: ["PENDING", "CLASSIFIED", "FALLBACK"], description: "PENDING until the triage has run. FALLBACK means the model could not be used, so a human triages it." }) triageStatus!: TriageStatus;
  @ApiPropertyOptional({ enum: CATEGORIES }) category?: Category;
  @ApiPropertyOptional({ enum: URGENCIES }) urgency?: Urgency;
  @ApiPropertyOptional({ type: TriageAuditResponse, description: "Staff only." }) triage?: TriageAuditResponse;
}
