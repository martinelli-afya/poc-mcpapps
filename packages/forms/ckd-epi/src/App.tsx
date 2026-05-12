import { useEffect, useState } from 'react';
import type { CkdEpiInputs, CkdEpiResult as CkdEpiResultData } from '@mcp-forms/shared';
import { CkdEpiForm } from './components/CkdEpiForm.js';
import { CkdEpiResult } from './components/CkdEpiResult.js';
import { Disclaimer } from './components/Disclaimer.js';
import { connectMcpApp, type McpAppHandle } from './lib/mcp-app.js';
import styles from './styles/App.module.css';

type State =
  | { kind: 'connecting' }
  | { kind: 'ready' }
  | { kind: 'submitting' }
  | { kind: 'result'; data: CkdEpiResultData }
  | { kind: 'error'; message: string };

export function App() {
  const [state, setState] = useState<State>({ kind: 'connecting' });
  const [handle, setHandle] = useState<McpAppHandle | null>(null);
  const [serverError, setServerError] = useState<string | undefined>();
  const [prefill, setPrefill] = useState<Partial<CkdEpiInputs> | undefined>();

  useEffect(() => {
    function handler(e: MessageEvent) {
      const data = e.data as
        | { type?: string; payload?: { renderData?: Record<string, unknown> } }
        | null;
      if (data?.type === 'ui-lifecycle-iframe-render-data') {
        const renderData = data.payload?.renderData ?? {};
        if (
          'prefill' in renderData &&
          renderData.prefill &&
          typeof renderData.prefill === 'object'
        ) {
          setPrefill(renderData.prefill as Partial<CkdEpiInputs>);
        }
      }
    }
    window.addEventListener('message', handler);
    // Ask the host explicitly in case its initial post already fired before we attached.
    window.parent.postMessage(
      { type: 'ui-request-render-data', messageId: 'req-prefill-1' },
      '*',
    );
    return () => window.removeEventListener('message', handler);
  }, []);

  useEffect(() => {
    let active = true;
    connectMcpApp().then(
      (h) => {
        if (!active) return;
        setHandle(h);
        setState({ kind: 'ready' });
      },
      (err) => {
        if (!active) return;
        setState({ kind: 'error', message: `Falha de conexão: ${String(err)}` });
      },
    );
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(inputs: CkdEpiInputs) {
    if (!handle) return;
    setServerError(undefined);
    setState({ kind: 'submitting' });
    const outcome = await handle.calculateCkdEpi(inputs);
    if (outcome.ok) {
      setState({ kind: 'result', data: outcome.result });
      void handle.announceResult(outcome.result);
    } else {
      setServerError(outcome.message);
      setState({ kind: 'ready' });
    }
  }

  return (
    <main className={styles.root}>
      <h1 className={styles.title}>CKD-EPI 2021</h1>
      <p className={styles.subtitle}>Estimativa de TFG (race-free).</p>
      {state.kind === 'connecting' && <p>Conectando ao host…</p>}
      {state.kind === 'error' && (
        <p data-testid="connection-error" style={{ color: '#b91c1c' }}>
          {state.message}
        </p>
      )}
      {(state.kind === 'ready' || state.kind === 'submitting') && (
        <CkdEpiForm
          initial={prefill}
          isSubmitting={state.kind === 'submitting'}
          serverError={serverError}
          onSubmit={handleSubmit}
        />
      )}
      {state.kind === 'result' && (
        <CkdEpiResult
          data={state.data}
          onAgain={() => setState({ kind: 'ready' })}
        />
      )}
      <Disclaimer />
    </main>
  );
}
