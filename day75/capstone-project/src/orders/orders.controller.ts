import {
  Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseIntPipe,
  Patch, Post, Query, Req, UseInterceptors,
} from "@nestjs/common";
import {
  ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiOperation,
  ApiBearerAuth, ApiTags,
} from "@nestjs/swagger";
import type { Request } from "express";
import type { AuthenticatedUser } from "../common/auth/auth.types.js";
import { CheckPolicy } from "../common/decorators/check-policy.decorator.js";
import { CurrentOrder } from "../common/decorators/current-order.decorator.js";
import { CurrentUser } from "../common/decorators/current-user.decorator.js";
import { Roles } from "../common/decorators/roles.decorator.js";
import { LocationInterceptor } from "../common/location.interceptor.js";
import type { Page } from "../common/page.js";
import { ApiErrors } from "../common/swagger/api-errors.decorator.js";
import { ApiPaginatedResponse } from "../common/swagger/api-paginated-response.decorator.js";
import { CreateOrderDto } from "./dto/create-order.dto.js";
import { FindOrdersQuery } from "./dto/find-orders.query.js";
import { OrderResponse } from "./dto/order.response.js";
import { UpdateStatusDto } from "./dto/update-status.dto.js";
import type { Order } from "./order.types.js";
import { OrdersService } from "./orders.service.js";

@ApiBearerAuth("bearer")
@ApiTags("orders")
@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @ApiOperation({
    summary: "List the orders you may read, filtered, sorted and paged",
    description: "Staff see every order; a customer sees the orders they placed; a courier sees the orders assigned to them. Filter by status and area (several values each), sort by one or more fields, page with limit and offset, and shrink the response with fields. total counts every match, before paging.",
  })
  @ApiPaginatedResponse(OrderResponse, "One page of orders")
  @ApiErrors({ 400: "A query parameter is not allowed.", 401: "Missing, invalid or expired access token." })
  findAll(@Query() query: FindOrdersQuery, @CurrentUser() user: AuthenticatedUser): Promise<Page<Partial<Order>>> {
    return this.orders.findAll(query, user);
  }

  @Get(":id")
  @CheckPolicy("read")
  @ApiOperation({ summary: "Get one order by id" })
  @ApiOkResponse({ type: OrderResponse })
  @ApiErrors({ 400: "The id is not a whole number.", 401: "Missing, invalid or expired access token.", 404: "No order has that id, or it is not yours to see." })
  findOne(@Param("id", ParseIntPipe) _id: number, @CurrentOrder() order: Order): Order {
    return order;
  }

  @Post()
  @Roles("customer", "staff")
  @UseInterceptors(LocationInterceptor)
  @ApiOperation({
    summary: "Place an order",
    description: "The server prices the order from the menu and records the caller as owner. Restaurant existence and state are checked before menu membership and persistence.",
  })
  @ApiCreatedResponse({
    type: OrderResponse,
    description: "The order was created. The Location header points at it.",
    headers: { Location: { description: "Where the new order lives, for example /api/v1/orders/15", schema: { type: "string" } } },
  })
  @ApiErrors({
    400: "Validation failed or an undeclared field was sent.",
    401: "Missing, invalid or expired access token.",
    403: "Only customers and staff may create orders.",
    404: "The restaurant does not exist.",
    409: "The restaurant is closed and is not taking orders.",
    422: "A dish in the lines is not on that restaurant's menu.",
  })
  create(@Req() request: Request, @Body() dto: CreateOrderDto, @CurrentUser() user: AuthenticatedUser): Promise<Order> {
    const header = request.headers["x-request-id"];
    const requestId = Array.isArray(header) ? header[0] : header;
    return this.orders.create(dto, user, requestId);
  }

  @Patch(":id/status")
  @Roles("courier", "staff")
  @CheckPolicy("updateStatus")
  @ApiOperation({ summary: "Move an order to its next status" })
  @ApiOkResponse({ type: OrderResponse })
  @ApiErrors({ 400: "The id or status is malformed.", 401: "Missing, invalid or expired access token.", 403: "The caller may not perform this move.", 404: "The order does not exist or is not visible.", 409: "The order's current status does not allow that move." })
  updateStatus(@Param("id", ParseIntPipe) _id: number, @Body() dto: UpdateStatusDto, @CurrentOrder() order: Order): Promise<Order> {
    return this.orders.updateStatus(order.id, dto.status);
  }

  @Delete(":id")
  @CheckPolicy("cancel")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Cancel an order" })
  @ApiNoContentResponse({ description: "Done. The body is empty." })
  @ApiErrors({ 400: "The id is not a whole number.", 401: "Missing, invalid or expired access token.", 403: "The order cannot be cancelled by this caller.", 404: "The order does not exist or is not visible." })
  cancel(@Param("id", ParseIntPipe) id: number): Promise<void> {
    return this.orders.cancel(id);
  }
}
