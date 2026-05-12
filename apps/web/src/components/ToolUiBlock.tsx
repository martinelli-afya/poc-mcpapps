import { useEffect, useState } from 'react';
import { UIResourceRenderer } from '@mcp-ui/client';
import type { EmbeddedResource } from '@modelcontextprotocol/sdk/types.js';
import type { CkdEpiResult } from '@mcp-forms/shared';
import { getMcpClient } from '../mcp/client.js';
import { env } from '../env.js';
import styles from '../styles/Tool.module.css';

interface Props {
  toolName: string;
  toolUseId: string;
  resourceUri: string;
  mcpUrl: string;
  existingResult?: CkdEpiResult;
  prefill?: Record<string, unknown>;
  onResult(result: CkdEpiResult): void;
}

interface JsonRpcMessage {
  jsonrpc: '2.0';
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string };
}

export function ToolUiBlock({
  toolUseId,
  resourceUri,
  mcpUrl,
  existingResult,
  prefill,
  onResult,
}: Props) {
  const [resource, setResource] = useState<
    Partial<EmbeddedResource['resource']> | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getMcpClient(mcpUrl)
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
  }, [resourceUri, mcpUrl]);

  // JSON-RPC bridge: intercepts ext-apps messages from any iframe and routes them
  // to the real MCP server. We reply directly to event.source (the iframe window)
  // so we don't need to hold a ref to the iframe element.
  useEffect(() => {
    async function handleMessage(event: MessageEvent) {
      const data = event.data as JsonRpcMessage | null;
      if (!data || data.jsonrpc !== '2.0') return;

      // Only handle requests (have an id and method), not responses or notifications
      if (typeof data.id === 'undefined' || !data.method) return;

      const source = event.source as Window | null;
      if (!source) return;

      const reply = (msg: unknown) => source.postMessage(msg, '*');

      const { id, method, params } = data;

      try {
        if (method === 'ui/initialize') {
          reply({
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: '2025-11-21',
              hostInfo: { name: 'mcp-forms-web', version: '0.1.0' },
              hostCapabilities: { serverTools: {}, updateModelContext: {} },
              hostContext: {},
            },
          });
          return;
        }

        if (method === 'tools/call') {
          const p = params as { name?: string; arguments?: Record<string, unknown> } | undefined;
          const client = await getMcpClient(mcpUrl);
          const toolResult = await client.callTool({
            name: p?.name ?? '',
            arguments: p?.arguments ?? {},
          });

          // If result indicates a CkdEpiResult, call onResult so the chat gets updated
          const sc = (toolResult as { structuredContent?: CkdEpiResult }).structuredContent;
          if (sc && !toolResult.isError && (sc as CkdEpiResult).formula_version === 'ckd-epi-2021') {
            onResult(sc as CkdEpiResult);
          }

          reply({
            jsonrpc: '2.0',
            id,
            result: toolResult,
          });
          return;
        }

        if (method === 'ui/update-model-context') {
          reply({ jsonrpc: '2.0', id, result: {} });
          return;
        }

        // Unknown method — acknowledge to prevent the form from hanging
        reply({
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `method not implemented: ${method}` },
        });
      } catch (err) {
        reply({
          jsonrpc: '2.0',
          id,
          error: { code: -32603, message: String(err) },
        });
      }
    }

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [onResult, mcpUrl]);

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

  const renderData: Record<string, unknown> | undefined = existingResult
    ? { structuredContent: existingResult }
    : prefill
      ? { prefill }
      : undefined;

  return (
    <div
      data-testid="ui-block"
      data-tool-use-id={toolUseId}
      data-resource-uri={resourceUri}
    >
      <UIResourceRenderer
        resource={resource}
        htmlProps={{
          proxy: proxyUrl,
          style: { width: '100%', height: '520px', border: 'none' },
          iframeRenderData: renderData,
          sandboxPermissions: 'allow-forms',
        }}
      />
    </div>
  );
}
