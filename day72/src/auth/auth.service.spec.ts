import { AuthService } from "./auth.service.js";

describe("AuthService.logout", () => {
  it("clears the current refresh-token hash and records the user id", async () => {
    const users = { setRefreshHash: jest.fn().mockResolvedValue(undefined) };
    const logger = { info: jest.fn() };
    const service = new AuthService(logger as never, users as never, {} as never, {} as never);

    await service.logout(17);

    expect(users.setRefreshHash).toHaveBeenCalledTimes(1);
    expect(users.setRefreshHash).toHaveBeenCalledWith(17, null);
    expect(logger.info).toHaveBeenCalledWith({ userId: 17 }, "user logged out");
  });
});
