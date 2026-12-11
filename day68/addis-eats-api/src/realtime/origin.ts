// CORS does NOT apply to a WebSocket upgrade: a page on any site can try to open a socket to us. So we check the Origin ourselves.
// A browser always sends Origin on an upgrade. A non-browser client (a server, curl, a test script) sends none, and gains nothing
// by lying: our sockets are authenticated by a token in the handshake payload, never by a cookie the browser would attach on its own.
export function isAllowedOrigin(origin: string | undefined, host: string | undefined, allowed: readonly string[]): boolean {
  if (origin === undefined || origin === "") return true;
  if (allowed.includes(origin)) return true;
  if (host !== undefined) {
    try {
      if (new URL(origin).host === host) return true; // the page and the API are on the same host (the development test page)
    } catch {
      return false;
    }
  }
  return false;
}
