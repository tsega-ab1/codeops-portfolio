// Runtime-mode decisions belong with the validated configuration helpers.
// AppModule needs this value while its metadata is evaluated, before ConfigService can be injected.
export function isProductionRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return env["NODE_ENV"] === "production";
}
