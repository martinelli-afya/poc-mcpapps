import { z } from 'zod';

export const ConsultationSummarySchema = z.object({
  id: z.string(),
  patient_id: z.string(),
  date: z.string(), // ISO 8601
  specialty: z.string(),
  professional: z.string(),
  reason: z.string(),
});
export type ConsultationSummary = z.infer<typeof ConsultationSummarySchema>;

export const PrescriptionSchema = z.object({
  drug: z.string(),
  dose: z.string(),
  frequency: z.string(),
  duration_days: z.number().int().nullable(),
});
export type Prescription = z.infer<typeof PrescriptionSchema>;

export const ConsultationDetailSchema = ConsultationSummarySchema.extend({
  anamnesis: z.string(),
  hypotheses: z.array(z.string()),
  conduct: z.string(),
  prescriptions: z.array(PrescriptionSchema),
});
export type ConsultationDetail = z.infer<typeof ConsultationDetailSchema>;

export const ConsultationsFixtureSchema = z.array(ConsultationDetailSchema);
export type ConsultationsFixture = z.infer<typeof ConsultationsFixtureSchema>;
