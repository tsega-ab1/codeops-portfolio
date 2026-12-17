import { isAllowedOrigin } from "./origin.js";

const allowed = ["http://localhost:5173", "https://addiseats.et"];

describe("isAllowedOrigin (CORS does not stop a WebSocket upgrade, so we check)", () => {
  it("allows a client that sends no Origin: not a browser, so no ambient credentials to abuse", () => {
    expect(isAllowedOrigin(undefined, "localhost:3000", allowed)).toBe(true);
    expect(isAllowedOrigin("", "localhost:3000", allowed)).toBe(true);
  });
  it("allows an origin on the list", () => expect(isAllowedOrigin("https://addiseats.et", "api.addiseats.et", allowed)).toBe(true));
  it("allows the same host (the development test page)", () => expect(isAllowedOrigin("http://localhost:3000", "localhost:3000", allowed)).toBe(true));

  describe("what is refused", () => {
    it("refuses a stranger's site", () => expect(isAllowedOrigin("https://evil.example", "localhost:3000", allowed)).toBe(false));
    it("refuses a lookalike of an allowed origin", () => {
      expect(isAllowedOrigin("https://addiseats.et.evil.example", "localhost:3000", allowed)).toBe(false);
      expect(isAllowedOrigin("http://addiseats.et", "localhost:3000", allowed)).toBe(false); // the wrong scheme
    });
    it("refuses an Origin that is not a URL", () => expect(isAllowedOrigin("not a url", "localhost:3000", allowed)).toBe(false));
    it("refuses everything not listed when nothing is allowed and no host matches", () => expect(isAllowedOrigin("http://localhost:5173", undefined, [])).toBe(false));
  });
});
