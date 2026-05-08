import { Elysia } from 'elysia';

export async function registerRoutes(app: Elysia) {
  app.get('/health', () => ({ ok: true }));
  return app;
}
