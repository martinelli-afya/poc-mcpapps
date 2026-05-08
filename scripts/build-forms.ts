import { spawn } from 'node:child_process';
import { copyFile, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';

interface FormBuild {
  /** Nome lógico, usado em audit logs e URI MCP. */
  name: string;
  /** Path absoluto do pacote do form. */
  pkgPath: string;
  /** Filename do output do Vite, dentro de dist/. */
  output: string;
  /** Path final no servidor (dentro de apps/mcp-forms/resources/). */
  destination: string;
}

const ROOT = new URL('..', import.meta.url).pathname;

const FORMS: FormBuild[] = [
  {
    name: 'ckd-epi',
    pkgPath: join(ROOT, 'packages/forms/ckd-epi'),
    output: 'index.html',
    destination: join(ROOT, 'apps/mcp-forms/resources/ckd-epi.html'),
  },
];

const SIZE_BUDGET_GZIPPED_BYTES = 200 * 1024; // 200 KB

async function runVite(pkgPath: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn('bun', ['run', 'build'], {
      cwd: pkgPath,
      stdio: 'inherit',
    });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`vite build exit ${code}`))));
  });
}

async function ensureBudget(filePath: string, name: string): Promise<void> {
  const buf = await readFile(filePath);
  const gzipped = gzipSync(buf).length;
  const kb = (gzipped / 1024).toFixed(1);
  const budgetKb = (SIZE_BUDGET_GZIPPED_BYTES / 1024).toFixed(0);
  if (gzipped > SIZE_BUDGET_GZIPPED_BYTES) {
    throw new Error(`[budget] ${name} = ${kb} KB gz, acima do budget de ${budgetKb} KB`);
  }
  console.log(`[budget] ${name} = ${kb} KB gz (orçamento ${budgetKb} KB)`);
}

async function buildOne(form: FormBuild): Promise<void> {
  console.log(`\n=== building ${form.name} ===`);
  await runVite(form.pkgPath);
  const built = join(form.pkgPath, 'dist', form.output);
  await stat(built);
  await mkdir(join(form.destination, '..'), { recursive: true });
  await copyFile(built, form.destination);
  console.log(`copied → ${form.destination}`);
  await ensureBudget(form.destination, form.name);
}

for (const form of FORMS) {
  await buildOne(form);
}

console.log('\n✓ todos os forms construídos.');
