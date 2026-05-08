import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAppResource } from '@modelcontextprotocol/ext-apps/server';
import { createUIResource } from '@mcp-ui/server';

const RESOURCE_URI = 'ui://forms/ckd-epi/v1' as const;
const RESOURCE_PATH = join(import.meta.dir, '../../..', 'resources', 'ckd-epi.html');

export async function registerCkdEpiFormResource(server: McpServer): Promise<string> {
  const html = await readFile(RESOURCE_PATH, 'utf8');
  const ui = createUIResource({
    uri: RESOURCE_URI,
    encoding: 'text',
    content: { type: 'rawHtml', htmlString: html },
  });

  registerAppResource(
    server,
    'ckd_epi_form',
    ui.resource.uri,
    {
      title: 'Formulário CKD-EPI 2021',
      description: 'Calculadora de TFG (CKD-EPI 2021 race-free).',
      mimeType: 'text/html',
    },
    async () => ({ contents: [ui.resource] }),
  );

  return RESOURCE_URI;
}

export const CKD_EPI_RESOURCE_URI = RESOURCE_URI;
