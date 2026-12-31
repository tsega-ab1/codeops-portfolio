// Money rule: prices are integers of santim (100 santim = 1 ETB).
import type { Area } from "../common/area.js";

export { AREAS } from "../common/area.js";
export type { Area } from "../common/area.js";

export const ORDER_STATUSES = [
  "PENDING",
  "PREPARING",
  "ON_THE_WAY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_METHODS = ["CASH", "TELEBIRR"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type Dish = {
  dishId?: number;
  name: string;
  priceSantim: number;
};

export type Order = {
  readonly id: number;
  customer: string;
  customerId?: number;
  courierId?: number;
  area: Area;
  status: OrderStatus;
  restaurantId: number;
  paymentMethod: PaymentMethod;
  dishes: Dish[];
  telebirrPhone?: string;
  totalSantim: number;
};
