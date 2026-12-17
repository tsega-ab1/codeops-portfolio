import { IsInt, Min } from "class-validator";

export class DraftDishDto {
  @IsInt()
  @Min(1)
  dishId!: number;
}
