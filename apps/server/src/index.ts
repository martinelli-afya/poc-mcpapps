import { Elysia } from 'elysia';
import { config } from './config.js';
import { registerRoutes } from './http/routes.js';

const app = new Elysia();
await registerRoutes(app);

app.listen(config.port, ({ port }) => {
  console.log(`mcp-forms server listening on :${port}`);
});
