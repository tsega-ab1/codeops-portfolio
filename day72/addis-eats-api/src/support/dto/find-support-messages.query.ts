import { IsIn, IsOptional } from "class-validator";
import { PageQuery } from "../../common/page-query.js";
import { CATEGORIES, URGENCIES } from "../support.types.js";
import type { Category, Urgency } from "../support.types.js";

// ?category=PAYMENT&urgency=HIGH : the staff queue
export class FindSupportMessagesQuery extends PageQuery {
  /** Only messages triaged into this category. */
  @IsOptional()
  @IsIn(CATEGORIES)
  category?: Category;

  /** Only messages with this urgency. */
  @IsOptional()
  @IsIn(URGENCIES)
  urgency?: Urgency;
}
