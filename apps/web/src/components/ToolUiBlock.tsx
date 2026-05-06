import { useEffect, useState } from 'react';
import { UIResourceRenderer } from '@mcp-ui/client';
import type { UIActionResult } from '@mcp-ui/client';
import type { EmbeddedResource } from '@modelcontextprotocol/sdk/types.js';
import type { CkdEpiResult } from '@mcp-forms/shared';
import { getMcpClient } from '../mcp/client.js';
import { env } from '../env.js';
import styles from '../styles/Tool.module.css';

interface Props {
  toolName: string;
  toolUseId: string;
  resourceUri: string;
  existingResult?: CkdEpiResult;
  onResult(result: CkdEpiResult): void;
}

export function ToolUiBlock({
  toolUseId,
  resourceUri,
  existingResult,
  onResult,
}: Props) {
  const [resource, setResource] = useState<
    Partial<EmbeddedResource['resource']> | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getMcpClient()
      .then((client) => client.readResource({ uri: resourceUri }))
      .then((result) => {
        if (!active) return;
        const first = result.contents[0];
        if (first) {
          setResource({
            uri: first.uri,
            mimeType: first.mimeType,
            text: 'text' in first && typeof first.text === 'string' ? first.text : undefined,
            blob: 'blob' in first && typeof (first as { blob?: string }).blob === 'string'
              ? (first as { blob?: string }).blob
              : undefined,
          });
        }
      })
      .catch((err: unknown) => {
        if (active) setError(String(err));
      });
    return () => {
      active = false;
    };
  }, [resourceUri]);

  if (error) {
    return (
      <div className={styles.fallback} data-testid="ui-block-error">
        Erro ao carregar UI: {error}
      </div>
    );
  }

  if (!resource) {
    return (
      <div className={styles.fallback} data-testid="ui-block-loading">
        Conectando ao servidor MCP…
      </div>
    );
  }

  const proxyUrl = new URL(env.sandboxUrl, window.location.origin).toString();

  async function handleUIAction(action: UIActionResult): Promise<unknown> {
    if (action.type === 'tool') {
      const sc = (action.payload.params as unknown) as CkdEpiResult | undefined;
      if (sc?.formula_version === 'ckd-epi-2021') {
        onResult(sc);
      }
    } else if (action.type === 'link') {
      const url = action.payload.url;
      if (url.startsWith('https://') || url.startsWith('http://')) {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    }
    return { isError: false };
  }

  return (
    <div
      data-testid="ui-block"
      data-tool-use-id={toolUseId}
      data-resource-uri={resourceUri}
    >
      <UIResourceRenderer
        resource={resource}
        onUIAction={handleUIAction}
        htmlProps={{
          proxy: proxyUrl,
          style: { width: '100%', height: '520px', border: 'none' },
          iframeRenderData: existingResult
            ? { structuredContent: existingResult }
            : undefined,
        }}
      />
    </div>
  );
}
