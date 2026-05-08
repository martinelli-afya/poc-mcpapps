import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { ConsultationsFixtureSchema } from '../../src/domain/types.js';

describe('consultations fixture', () => {
  test('parses with the schema', async () => {
    const raw = await readFile('./fixtures/consultations.json', 'utf8');
    const parsed = ConsultationsFixtureSchema.parse(JSON.parse(raw));
    expect(parsed.length).toBeGreaterThanOrEqual(10);
    const patientIds = new Set(parsed.map((c) => c.patient_id));
    expect(patientIds.size).toBeGreaterThanOrEqual(3);
  });
});
