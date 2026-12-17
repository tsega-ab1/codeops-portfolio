import { BadRequestException } from "@nestjs/common";
import { ImageService } from "../common/images/image.service.js";
import { InMemoryDishRepository } from "./dishes.repository.js";
import { DishesService } from "./dishes.service.js";

describe("DishesService.update", () => {
  const makeService = () => new DishesService(new InMemoryDishRepository(), { exists: () => true }, {} as ImageService);

  it("updates the name without changing the price or restaurant", () => {
    const service = makeService();
    const original = service.findOne(1);
    const updated = service.update(original, { name: "Doro Wat Special" });
    expect(updated).toEqual({ ...original, name: "Doro Wat Special" });
  });

  it("updates price in whole santim without changing the name or restaurant", () => {
    const service = makeService();
    const original = service.findOne(1);
    const updated = service.update(original, { priceSantim: 32500 });
    expect(updated.name).toBe(original.name);
    expect(updated.priceSantim).toBe(32500);
    expect(updated.restaurantId).toBe(original.restaurantId);
  });

  it("rejects an empty patch", () => {
    const service = makeService();
    expect(() => service.update(service.findOne(1), {})).toThrow(BadRequestException);
  });

  it("emits a small dish.updated domain event after a successful menu update", () => {
    const emit = jest.fn();
    const service = new DishesService(
      new InMemoryDishRepository(),
      { exists: () => true },
      {} as ImageService,
      { emit },
    );

    const original = service.findOne(1);
    const updated = service.update(original, { priceSantim: original.priceSantim + 100 });

    expect(updated.priceSantim).toBe(original.priceSantim + 100);
    expect(emit).toHaveBeenCalledWith("dish.updated", {
      dishId: original.id,
      restaurantId: original.restaurantId,
      priceSantim: original.priceSantim + 100,
    });
  });

});
