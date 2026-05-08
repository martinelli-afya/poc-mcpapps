import { describe, expect, test } from 'bun:test';
import { InMemoryConsultationsRepo } from '../../src/domain/consultations-repo.js';
import type { ConsultationDetail } from '../../src/domain/types.js';

const SAMPLE: ConsultationDetail[] = [
  {
    id: 'c-1', patient_id: 'p-1', date: '2025-01-10T10:00:00Z',
    specialty: 'Clínica', professional: 'Dr X', reason: 'r1',
    anamnesis: 'a', hypotheses: [], conduct: 'c', prescriptions: [],
  },
  {
    id: 'c-2', patient_id: 'p-1', date: '2025-03-15T10:00:00Z',
    specialty: 'Endo', professional: 'Dra Y', reason: 'r2',
    anamnesis: 'a', hypotheses: [], conduct: 'c', prescriptions: [],
  },
  {
    id: 'c-3', patient_id: 'p-2', date: '2025-02-20T10:00:00Z',
    specialty: 'Cardio', professional: 'Dr Z', reason: 'r3',
    anamnesis: 'a', hypotheses: [], conduct: 'c', prescriptions: [],
  },
];

describe('InMemoryConsultationsRepo', () => {
  const repo = new InMemoryConsultationsRepo(SAMPLE);

  test('list filters by patient_id', () => {
    const r = repo.list({ patient_id: 'p-1' });
    expect(r.map((c) => c.id).sort()).toEqual(['c-1', 'c-2']);
  });

  test('list returns summaries (without anamnesis/hypotheses/conduct)', () => {
    const r = repo.list({ patient_id: 'p-1' });
    expect(r[0]).not.toHaveProperty('anamnesis');
    expect(r[0]).toHaveProperty('reason');
  });

  test('list filters by since (inclusive)', () => {
    const r = repo.list({ patient_id: 'p-1', since: '2025-02-01T00:00:00Z' });
    expect(r.map((c) => c.id)).toEqual(['c-2']);
  });

  test('list filters by until (inclusive)', () => {
    const r = repo.list({ patient_id: 'p-1', until: '2025-02-01T00:00:00Z' });
    expect(r.map((c) => c.id)).toEqual(['c-1']);
  });

  test('list respects limit', () => {
    const r = repo.list({ patient_id: 'p-1', limit: 1 });
    expect(r.length).toBe(1);
  });

  test('list returns most recent first', () => {
    const r = repo.list({ patient_id: 'p-1' });
    expect(r[0]!.id).toBe('c-2');
  });

  test('get returns full detail', () => {
    const c = repo.get('c-2');
    expect(c?.anamnesis).toBe('a');
    expect(c?.id).toBe('c-2');
  });

  test('get returns undefined for unknown id', () => {
    expect(repo.get('nope')).toBeUndefined();
  });
});
