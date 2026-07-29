/**
 * Shared validation schemas.
 *
 * Every form in the web app and every edge function validates against these,
 * so a rule is written once. Limits deliberately match the CHECK constraints
 * in the migrations: the user gets a helpful message before the round trip,
 * and the database still refuses bad data if the client is bypassed.
 */
import { z } from 'zod';
import {
  CONFIDENCE_LEVELS,
  EVIDENCE_KINDS,
  EVIDENCE_SOURCE_KINDS,
  MEMBERSHIP_ROLES,
  NON_DECISION_REASONS,
  TIER_CODES,
  TIER_SUBLEVELS,
  VALIDATION_DECISIONS,
} from '@manifesto/types';

const uuid = z.string().uuid();
const nonEmpty = (min: number, max: number) => z.string().trim().min(min).max(max);

// ---------------------------------------------------------------------------
// Authentication and onboarding
// ---------------------------------------------------------------------------

export const emailSchema = z.string().trim().toLowerCase().email();

/**
 * Password policy. Length is the dominant factor in resisting brute force,
 * so the minimum is 12 rather than the more common 8.
 */
export const passwordSchema = z
  .string()
  .min(12, 'A palavra-passe deve ter pelo menos 12 caracteres')
  .max(128)
  .refine((v) => /[a-z]/.test(v), 'Inclua pelo menos uma letra minúscula')
  .refine((v) => /[A-Z]/.test(v), 'Inclua pelo menos uma letra maiúscula')
  .refine((v) => /[0-9]/.test(v), 'Inclua pelo menos um número');

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Introduza a palavra-passe'),
});

export const signUpSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: nonEmpty(2, 120),
});

export const magicLinkSchema = z.object({ email: emailSchema });

export const onboardingSchema = z.object({
  displayName: nonEmpty(2, 120),
  headline: z.string().trim().max(200).optional().or(z.literal('')),
  locale: z.enum(['pt', 'en']),
  timezone: z.string().min(1).default('Europe/Lisbon'),
  acceptTerms: z.literal(true, { message: 'É necessário aceitar os termos' }),
  acceptPrivacy: z.literal(true, { message: 'É necessário aceitar a política de privacidade' }),
});

export type OnboardingInput = z.infer<typeof onboardingSchema>;

// ---------------------------------------------------------------------------
// Organisation
// ---------------------------------------------------------------------------

export const createOrganisationSchema = z.object({
  name: nonEmpty(2, 120),
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/, 'Use apenas letras minúsculas, números e hífens')
    .optional()
    .or(z.literal('')),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#2563eb'),
  timezone: z.string().default('Europe/Lisbon'),
});

export const inviteMemberSchema = z.object({
  email: emailSchema,
  role: z.enum(MEMBERSHIP_ROLES).refine((r) => r !== 'super_admin', {
    message: 'Não é possível convidar administradores da plataforma',
  }),
  jobTitle: z.string().trim().max(120).optional().or(z.literal('')),
  departmentId: uuid.optional().nullable(),
  teamId: uuid.optional().nullable(),
});

export const changeRoleSchema = z.object({
  membershipId: uuid,
  newRole: z.enum(MEMBERSHIP_ROLES),
  reason: nonEmpty(5, 500).describe('Motivo escrito, obrigatório e auditado'),
});

/** Mirrors the workload + weights constraints in organisation_settings. */
export const organisationSettingsSchema = z
  .object({
    workloadWarningHours: z.number().positive().max(400),
    workloadCriticalHours: z.number().positive().max(400),
    workloadBlockHours: z.number().positive().max(400),
    maxConsecutiveWorkdays: z.number().int().min(1).max(31),
    minRecoveryHours: z.number().min(0).max(48),
    allowWorkloadOverride: z.boolean(),
    requireSecondReviewerHighImpact: z.boolean(),
    minConfidenceForAutoProgress: z.enum(CONFIDENCE_LEVELS),
    minIndependentSourcesHighImpact: z.number().int().min(1).max(5),
    evidenceRetentionDays: z.number().int().min(30).max(36500),
    aiAssistantEnabled: z.boolean(),
  })
  .refine((v) => v.workloadWarningHours <= v.workloadCriticalHours, {
    message: 'O limite de aviso deve ser inferior ou igual ao limite crítico',
    path: ['workloadWarningHours'],
  })
  .refine((v) => v.workloadCriticalHours <= v.workloadBlockHours, {
    message: 'O limite crítico deve ser inferior ou igual ao limite de bloqueio',
    path: ['workloadCriticalHours'],
  });

/** Reliability weights must sum to 1, exactly as the DB trigger requires. */
export const reliabilityWeightsSchema = z
  .object({
    quality: z.number().min(0).max(1),
    completion_consistency: z.number().min(0).max(1),
    punctuality: z.number().min(0).max(1),
    evidence_integrity: z.number().min(0).max(1),
    procedure_compliance: z.number().min(0).max(1),
    long_term_consistency: z.number().min(0).max(1),
  })
  .refine(
    (w) => Math.abs(Object.values(w).reduce((a, b) => a + b, 0) - 1) < 0.0001,
    { message: 'Os pesos têm de somar exatamente 100%' },
  );

// ---------------------------------------------------------------------------
// Skills
// ---------------------------------------------------------------------------

export const evidenceRequirementSchema = z.object({
  kind: z.enum(EVIDENCE_KINDS),
  label: nonEmpty(2, 160),
  mandatory: z.boolean().default(true),
});

export const skillSchema = z.object({
  name: nonEmpty(3, 160),
  description: z.string().trim().max(2000).default(''),
  categoryId: uuid.optional().nullable(),
  difficulty: z.number().int().min(1).max(5),
  requiredValidations: z.number().int().min(1).max(5).default(1),
  requiresIndependentAuditor: z.boolean().default(false),
  validityMonths: z.number().int().min(1).max(240).optional().nullable(),
  evidenceRequirements: z.array(evidenceRequirementSchema).default([]),
});

export type SkillInput = z.infer<typeof skillSchema>;

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export const taskSchema = z
  .object({
    title: nonEmpty(3, 200),
    description: z.string().trim().max(5000).default(''),
    expectedResult: z.string().trim().max(2000).optional().or(z.literal('')),
    instructions: z.string().trim().max(5000).optional().or(z.literal('')),
    managerNotes: z.string().trim().max(5000).optional().or(z.literal('')),
    departmentId: uuid.optional().nullable(),
    teamId: uuid.optional().nullable(),
    locationId: uuid.optional().nullable(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
    riskLevel: z.enum(['low', 'medium', 'high', 'critical']).default('low'),
    startsAt: z.string().datetime({ offset: true }).optional().nullable(),
    dueAt: z.string().datetime({ offset: true }).optional().nullable(),
    estimatedHours: z.number().min(0).max(1000).optional().nullable(),
    maxHours: z.number().min(0).max(1000).optional().nullable(),
    evidenceRequirements: z.array(evidenceRequirementSchema).default([]),
    requiredValidations: z.number().int().min(1).max(5).default(1),
    requiresIndependentAuditor: z.boolean().default(false),
    skillIds: z.array(uuid).default([]),
    tags: z.array(z.string().trim().min(1).max(40)).default([]),
  })
  .refine((v) => !v.startsAt || !v.dueAt || new Date(v.dueAt) >= new Date(v.startsAt), {
    message: 'O prazo tem de ser posterior ao início',
    path: ['dueAt'],
  })
  .refine(
    (v) => v.estimatedHours == null || v.maxHours == null || v.maxHours >= v.estimatedHours,
    { message: 'O esforço máximo tem de ser maior ou igual ao estimado', path: ['maxHours'] },
  );

export type TaskInput = z.infer<typeof taskSchema>;

export const assignTaskSchema = z.object({
  taskId: uuid,
  userId: uuid,
  isPrimary: z.boolean().default(true),
});

/** A workload override always demands a substantial written justification. */
export const workloadOverrideSchema = z.object({
  justification: nonEmpty(20, 1000).describe('Justificação obrigatória, registada no log de auditoria'),
  isEmergency: z.boolean().default(false),
});

export const updateProgressSchema = z.object({
  progress: z.number().int().min(0).max(100),
  blockedReason: z.string().trim().max(500).optional().nullable(),
});

export const submitTaskSchema = z.object({
  summary: z.string().trim().max(4000).default(''),
  hoursSpent: z.number().min(0).max(1000).optional().nullable(),
  selfAssessment: z.string().trim().max(2000).optional().or(z.literal('')),
});

// ---------------------------------------------------------------------------
// Evidence
// ---------------------------------------------------------------------------

export const MAX_EVIDENCE_FILE_BYTES = 50 * 1024 * 1024;

export const ALLOWED_EVIDENCE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

export const evidenceUploadSchema = z.object({
  kind: z.enum(EVIDENCE_KINDS),
  label: nonEmpty(1, 160),
  sourceKind: z.enum(EVIDENCE_SOURCE_KINDS).default('professional_submission'),
  contentText: z.string().trim().max(10000).optional().nullable(),
  contentJson: z.record(z.string(), z.unknown()).optional().nullable(),
  fileName: z.string().max(255).optional().nullable(),
  mimeType: z.string().max(160).optional().nullable(),
  fileSizeBytes: z.number().int().min(0).max(MAX_EVIDENCE_FILE_BYTES).optional().nullable(),
  fileHash: z
    .string()
    .regex(/^[a-f0-9]{64}$/, 'Hash SHA-256 inválido')
    .optional()
    .nullable(),
  capturedAt: z.string().datetime({ offset: true }).optional().nullable(),
  /** Set when replacing an existing item: a new version, never an overwrite. */
  evidenceItemId: uuid.optional().nullable(),
  replacedReason: z.string().trim().max(500).optional().nullable(),
});

export function validateEvidenceFile(file: { size: number; type: string }): { ok: true } | { ok: false; error: string } {
  if (file.size > MAX_EVIDENCE_FILE_BYTES) {
    return { ok: false, error: `O ficheiro excede o limite de ${MAX_EVIDENCE_FILE_BYTES / 1024 / 1024} MB` };
  }
  if (file.type && !(ALLOWED_EVIDENCE_MIME_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, error: `Tipo de ficheiro não permitido: ${file.type}` };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Validation decisions
// ---------------------------------------------------------------------------

export const reviewSubmissionSchema = z
  .object({
    submissionId: uuid,
    decision: z.enum(VALIDATION_DECISIONS),
    explanation: nonEmpty(10, 4000).describe('Explicação obrigatória: toda a decisão tem de ser explicável'),
    qualityScore: z.number().int().min(1).max(5).optional().nullable(),
    evidenceConsidered: z.array(uuid).default([]),
    evidenceIgnored: z.array(uuid).default([]),
    evidenceIgnoredReason: z.string().trim().max(1000).optional().nullable(),
  })
  .refine(
    (v) => v.evidenceIgnored.length === 0 || (v.evidenceIgnoredReason ?? '').trim().length >= 5,
    { message: 'Indique porque é que a evidência foi ignorada', path: ['evidenceIgnoredReason'] },
  );

export type ReviewSubmissionInput = z.infer<typeof reviewSubmissionSchema>;

export const secondReviewSchema = z.object({
  validationId: uuid,
  decision: z.enum(VALIDATION_DECISIONS),
  explanation: nonEmpty(10, 4000),
});

export const openNonDecisionSchema = z.object({
  reason: z.enum(NON_DECISION_REASONS),
  explanation: nonEmpty(10, 2000),
  subjectUserId: uuid.optional().nullable(),
  taskId: uuid.optional().nullable(),
  submissionId: uuid.optional().nullable(),
  evidenceRequested: z.string().trim().max(1000).optional().nullable(),
});

// ---------------------------------------------------------------------------
// Tier
// ---------------------------------------------------------------------------

export const tierOverrideSchema = z.object({
  userId: uuid,
  tier: z.enum(TIER_CODES),
  sublevel: z.enum(TIER_SUBLEVELS),
  reason: nonEmpty(20, 2000).describe('Ajuste manual: justificação escrita obrigatória e auditada'),
});

// ---------------------------------------------------------------------------
// Disputes
// ---------------------------------------------------------------------------

export const openDisputeSchema = z
  .object({
    subject: nonEmpty(5, 200),
    reason: nonEmpty(20, 4000),
    requestedResolution: nonEmpty(5, 2000),
    contestedValidationId: uuid.optional().nullable(),
    contestedTierHistoryId: uuid.optional().nullable(),
    contestedTaskId: uuid.optional().nullable(),
    contestedReliabilityEventId: uuid.optional().nullable(),
  })
  .refine(
    (v) =>
      Boolean(
        v.contestedValidationId ??
          v.contestedTierHistoryId ??
          v.contestedTaskId ??
          v.contestedReliabilityEventId,
      ),
    { message: 'Indique a decisão que está a contestar' },
  );

export const disputeMessageSchema = z.object({
  body: nonEmpty(1, 4000),
  isInternal: z.boolean().default(false),
});

export const resolveDisputeSchema = z.object({
  outcome: z.enum(['upheld', 'partially_upheld', 'rejected', 'non_decision', 'withdrawn']),
  finalDecision: nonEmpty(5, 2000),
  reasoning: nonEmpty(20, 4000),
  decisiveEvidence: z.string().trim().max(2000).optional().nullable(),
  compensationNote: z.string().trim().max(2000).optional().nullable(),
});

// ---------------------------------------------------------------------------
// Development
// ---------------------------------------------------------------------------

export const developmentPlanSchema = z.object({
  userId: uuid,
  title: nonEmpty(3, 200),
  goal: nonEmpty(5, 2000),
  rationale: z.string().trim().max(2000).optional().or(z.literal('')),
  mentorId: uuid.optional().nullable(),
  targetDate: z.string().date().optional().nullable(),
});

export const developmentPlanItemSchema = z.object({
  description: nonEmpty(3, 1000),
  targetSkillId: uuid.optional().nullable(),
  recommendedTaskId: uuid.optional().nullable(),
  requiredEvidence: z.string().trim().max(1000).optional().or(z.literal('')),
});

// ---------------------------------------------------------------------------
// Portability
// ---------------------------------------------------------------------------

export const EXPORT_SECTIONS = [
  'profile',
  'skills',
  'tier',
  'reliability',
  'validations',
  'tasks',
  'disputes',
  'evidence_manifest',
] as const;

export const exportRequestSchema = z.object({
  scope: z
    .enum([
      'professional_history',
      'skills_report',
      'tier_history',
      'reliability_history',
      'validation_history',
      'evidence_manifest',
      'personal_data_gdpr',
    ])
    .default('professional_history'),
  format: z.enum(['json', 'csv', 'pdf', 'evidence_manifest']).default('json'),
  sections: z.array(z.enum(EXPORT_SECTIONS)).min(1, 'Escolha pelo menos uma secção'),
});

export const shareLinkSchema = z.object({
  label: z.string().trim().max(120).optional().or(z.literal('')),
  sections: z.array(z.enum(EXPORT_SECTIONS)).min(1, 'Escolha pelo menos uma secção'),
  daysValid: z.number().int().min(1).max(365).default(30),
  neutralMode: z.boolean().default(true),
  maxViews: z.number().int().min(1).max(1000).optional().nullable(),
});

// ---------------------------------------------------------------------------
// Search / filtering
// ---------------------------------------------------------------------------

export const taskFilterSchema = z.object({
  query: z.string().trim().max(200).optional(),
  status: z.array(z.string()).optional(),
  priority: z.array(z.string()).optional(),
  riskLevel: z.array(z.string()).optional(),
  assigneeId: uuid.optional().nullable(),
  departmentId: uuid.optional().nullable(),
  teamId: uuid.optional().nullable(),
  dueFrom: z.string().optional().nullable(),
  dueTo: z.string().optional().nullable(),
  confidence: z.array(z.enum(CONFIDENCE_LEVELS)).optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(5).max(100).default(25),
});

export type TaskFilter = z.infer<typeof taskFilterSchema>;
