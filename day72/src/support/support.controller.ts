import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, UseInterceptors } from "@nestjs/common";
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { AuthenticatedUser } from "../common/auth/auth.types.js";
import { CurrentUser } from "../common/decorators/current-user.decorator.js";
import { LocationInterceptor } from "../common/location.interceptor.js";
import type { Page } from "../common/page.js";
import { ApiErrors } from "../common/swagger/api-errors.decorator.js";
import { ApiPaginatedResponse } from "../common/swagger/api-paginated-response.decorator.js";
import { envInt } from "../config/security.config.js";
import { CreateSupportMessageDto } from "./dto/create-support-message.dto.js";
import { FindSupportMessagesQuery } from "./dto/find-support-messages.query.js";
import { SupportMessageResponse } from "./dto/support-message.response.js";
import { SupportService } from "./support.service.js";
import type { SupportMessage } from "./support.types.js";

@ApiBearerAuth("bearer")
@ApiTags("support")
@Controller("support-messages")
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post()
  @UseInterceptors(LocationInterceptor)
  @Throttle({ default: { limit: () => envInt("THROTTLE_SUPPORT_LIMIT", 20), ttl: 3_600_000 } }) // every message is a metered model call (API4)
  @ApiOperation({
    summary: "Send a support message",
    description:
      "Returns at once with `triageStatus: PENDING`. The message is classified in the background (never inside this request), so a slow or failing AI provider cannot fail it. Poll `GET /support-messages/{id}`: the status becomes CLASSIFIED, or FALLBACK when the model could not be used.",
  })
  @ApiCreatedResponse({ type: SupportMessageResponse })
  @ApiErrors({
    400: "The text is missing, shorter than 3 or longer than 1000 characters, or an undeclared field was sent.",
    401: "Missing, invalid or expired access token.",
    429: "Too many messages from this address. Wait the number of seconds in the Retry-After header.",
  })
  create(@Body() dto: CreateSupportMessageDto, @CurrentUser() user: AuthenticatedUser): SupportMessage {
    return this.support.create(dto, user);
  }

  @Get()
  @ApiOperation({ summary: "List support messages", description: "Staff see every message (the triage queue: filter by category and urgency); a customer sees their own." })
  @ApiPaginatedResponse(SupportMessageResponse, "A page of support messages, newest first.")
  @ApiErrors({ 400: "A query parameter is not allowed.", 401: "Missing, invalid or expired access token." })
  findAll(@Query() query: FindSupportMessagesQuery, @CurrentUser() user: AuthenticatedUser): Page<SupportMessage> {
    return this.support.findAll(query, user);
  }

  @Get(":id")
  @ApiOperation({ summary: "Get one support message", description: "Staff also see the audit block: the prompt version, exactly what was sent to the model, and what came back." })
  @ApiOkResponse({ type: SupportMessageResponse })
  @ApiErrors({
    400: "The id is not a whole number.",
    401: "Missing, invalid or expired access token.",
    404: "No message has that id, or it is not yours to see. The two answers are identical on purpose.",
  })
  findOne(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: AuthenticatedUser): SupportMessage {
    return this.support.findOne(id, user);
  }
}
