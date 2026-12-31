import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiProperty, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import { Public } from "../common/decorators/public.decorator.js";
import { ApiErrors } from "../common/swagger/api-errors.decorator.js";
import { PrismaService } from "../prisma/prisma.service.js";

class HealthResponse {
  @ApiProperty({ example: true })
  ok!: boolean;

  @ApiProperty({ example: true })
  database!: boolean;
}

@ApiTags("health")
@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @SkipThrottle()
  @Get()
  @ApiOperation({ summary: "Is the API and its PostgreSQL database ready?", description: "Runs SELECT 1 against the application pool; it is not an unconditional process-only check." })
  @ApiOkResponse({ type: HealthResponse })
  @ApiErrors({ 503: "PostgreSQL is unreachable or the health query failed." })
  async check(): Promise<HealthResponse> {
    try {
      await this.prisma.databaseReady();
      return { ok: true, database: true };
    } catch {
      throw new ServiceUnavailableException("Database unavailable");
    }
  }
}
