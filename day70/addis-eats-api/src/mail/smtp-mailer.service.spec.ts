import { createTransport } from "nodemailer";
import { SmtpMailerService } from "./smtp-mailer.service.js";

describe("SmtpMailerService", () => {
  const options = { host: "smtp.example-provider.com", port: 465, user: "u", pass: "p", from: "Addis Eats <orders@addiseats.et>" };

  it("sends from the configured address, with both the HTML and the text, through the transport", async () => {
    const transport = createTransport({ jsonTransport: true }); // builds the message and sends NOTHING
    const spy = jest.spyOn(transport, "sendMail");
    await new SmtpMailerService(options, transport).send({ to: "almaz@example.et", subject: "S", html: "<p>h</p>", text: "t", idempotencyKey: "order-confirmed:1" });
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ from: options.from, to: "almaz@example.et", subject: "S", html: "<p>h</p>", text: "t", headers: { "X-Idempotency-Key": "order-confirmed:1" } }),
    );
  });

  it("lets a provider failure reach the caller (the NotificationsService is what catches it)", async () => {
    const transport = createTransport({ jsonTransport: true });
    (jest.spyOn(transport, "sendMail") as jest.SpyInstance).mockRejectedValue(new Error("connect ETIMEDOUT"));
    await expect(new SmtpMailerService(options, transport).send({ to: "a@example.et", subject: "S", html: "h", text: "t" })).rejects.toThrow("ETIMEDOUT");
  });
});
