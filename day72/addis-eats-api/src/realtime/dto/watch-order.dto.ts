import { IsInt, Min } from "class-validator";

// The global ValidationPipe from main.ts applies to HTTP only. A gateway needs its own, or this is a type annotation with nothing behind it.
export class WatchOrderDto {
  @IsInt()
  @Min(1)
  orderId!: number;
}
