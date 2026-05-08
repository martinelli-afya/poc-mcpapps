import type { ConsultationDetail, ConsultationSummary } from './types.js';

export interface ListConsultationsArgs {
  patient_id: string;
  since?: string;
  until?: string;
  limit?: number;
}

export interface ConsultationsRepo {
  list(args: ListConsultationsArgs): ConsultationSummary[];
  get(id: string): ConsultationDetail | undefined;
}

function toSummary(c: ConsultationDetail): ConsultationSummary {
  return {
    id: c.id,
    patient_id: c.patient_id,
    date: c.date,
    specialty: c.specialty,
    professional: c.professional,
    reason: c.reason,
  };
}

export class InMemoryConsultationsRepo implements ConsultationsRepo {
  constructor(private readonly data: ConsultationDetail[]) {}

  list(args: ListConsultationsArgs): ConsultationSummary[] {
    let rows = this.data.filter((c) => c.patient_id === args.patient_id);
    if (args.since) {
      rows = rows.filter((c) => c.date >= args.since!);
    }
    if (args.until) {
      rows = rows.filter((c) => c.date <= args.until!);
    }
    rows.sort((a, b) => (a.date < b.date ? 1 : -1));
    if (args.limit && args.limit > 0) rows = rows.slice(0, args.limit);
    return rows.map(toSummary);
  }

  get(id: string): ConsultationDetail | undefined {
    return this.data.find((c) => c.id === id);
  }
}
