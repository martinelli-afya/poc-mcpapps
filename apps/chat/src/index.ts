import { Elysia } from 'elysia';
import { config } from './config.js';

const app = new Elysia();
app.get('/health', () => ({ ok: true, mcps: [] }));

app.listen(config.port, ({ port }) => {
  console.log(`chat listening on :${port} (orchestrator wired in Task 8)`);
});
