// Domain events describe facts. Infrastructure listeners decide who hears them and where work goes.
export const DISH_DOMAIN_EVENTS = {
  updated: "dish.updated",
} as const;

export interface DishUpdated {
  dishId: number;
  restaurantId: number;
  priceSantim: number;
}
