import { Elysia } from 'elysia';

// Elysia's generic type grows with each chained route, so we let TS infer
// the return type rather than constraining it to the bare Elysia type.
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function registerRoutes(app: Elysia) {
  return app.get('/health', () => ({ ok: true }));
}
