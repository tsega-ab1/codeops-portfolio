import { Transform } from "class-transformer";
import { ApiProperty } from "@nestjs/swagger";
import { IsString, Length } from "class-validator";

export class CreateSupportMessageDto {
  /** What the customer wants to say, in English or Amharic. At most 1000 characters: every character is a token we pay for. */
  @ApiProperty({ example: "My food never arrived", minLength: 3, maxLength: 1000, description: "What the customer wants to say, in English or Amharic. At most 1000 characters: every character is a token we pay for." })
  @Transform(({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Length(3, 1000)
  text!: string;
}
