const BACKEND_URL =
  (import.meta.env.VITE_BACKEND_URL as string | undefined) ?? '';

export const env = {
  /** Vazio = same origin (dev usa proxy do Vite). */
  backendUrl: BACKEND_URL,
  chatUrl: `${BACKEND_URL}/chat`,
  mcpUrl: `${BACKEND_URL}/mcp`,
  sandboxUrl: `${BACKEND_URL}/sandbox_proxy.html`,
};
