import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsString, Length, Matches, Validate, ValidateIf } from "class-validator";
import { NAME_MESSAGE, NAME_PATTERN } from "../../common/validators/name.pattern.js";
import { IsSantimConstraint } from "../../common/validators/is-santim.constraint.js";

/** Restaurant ownership is immutable; only menu fields can be patched. */
export class UpdateDishDto {
  @ApiPropertyOptional({ example: "Doro Wat" })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Length(2, 80)
  @Matches(NAME_PATTERN, { message: `name ${NAME_MESSAGE}` })
  name?: string;

  @ApiPropertyOptional({ example: 32500, minimum: 1, maximum: 10_000_000, description: "Whole santim. 32500 is 325.00 ETB." })
  @ValidateIf((_object, value) => value !== undefined)
  @Validate(IsSantimConstraint)
  priceSantim?: number;
}
