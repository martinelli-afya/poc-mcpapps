import { validateCkdEpiInputsPartial } from '@mcp-forms/shared';

export type PrefillSanitizer = (
  raw: Record<string, unknown>,
) => Record<string, unknown>;

const sanitizers: Map<string, PrefillSanitizer> = new Map([
  [
    'forms__calculate_ckd_epi',
    ((raw) =>
      validateCkdEpiInputsPartial(raw as never) as Record<
        string,
        unknown
      >) as PrefillSanitizer,
  ],
]);

export function sanitizePrefill(
  prefixedToolName: string,
  raw: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const fn = sanitizers.get(prefixedToolName);
  if (!fn) return undefined;
  return fn(raw);
}
