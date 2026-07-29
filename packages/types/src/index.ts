/**
 * @manifesto/types
 *
 * Shared domain vocabulary. These types mirror the PostgreSQL enums and
 * tables defined in supabase/migrations and are consumed by the web app,
 * the edge functions and any future React Native application.
 *
 * Keep this package free of runtime dependencies.
 */

// ---------------------------------------------------------------------------
// Identity and tenancy
// ---------------------------------------------------------------------------

export const MEMBERSHIP_ROLES = [
  'super_admin',
  'org_owner',
  'manager',
  'professional',
  'auditor',
  'mentor',
] as const;
export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

export type MembershipStatus = 'invited' | 'active' | 'suspended' | 'left';
export type OrganisationStatus = 'trial' | 'active' | 'suspended' | 'closed';
export type Locale = 'pt' | 'en';
export type ThemePreference = 'light' | 'dark' | 'system';

export interface Profile {
  id: string;
  technical_id: string;
  display_name: string;
  headline: string | null;
  avatar_url: string | null;
  locale: Locale;
  theme: ThemePreference;
  timezone: string;
  is_platform_admin: boolean;
  onboarding_completed_at: string | null;
  terms_accepted_at: string | null;
  privacy_accepted_at: string | null;
  cross_org_workload_consent: boolean;
  neutral_profile_mode: boolean;
  deletion_requested_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Organisation {
  id: string;
  name: string;
  slug: string;
  status: OrganisationStatus;
  accent_color: string;
  logo_url: string | null;
  default_locale: Locale;
  timezone: string;
  created_at: string;
  updated_at: string;
}

export interface OrganisationMembership {
  id: string;
  organisation_id: string;
  user_id: string | null;
  invited_email: string | null;
  role: MembershipRole;
  status: MembershipStatus;
  job_title: string | null;
  joined_at: string | null;
  created_at: string;
}

export interface OrganisationSettings {
  organisation_id: string;
  workload_warning_hours: number;
  workload_critical_hours: number;
  workload_block_hours: number;
  max_consecutive_workdays: number;
  min_recovery_hours: number;
  allow_workload_override: boolean;
  require_second_reviewer_high_impact: boolean;
  min_confidence_for_auto_progress: ConfidenceLevel;
  min_independent_sources_high_impact: number;
  evidence_retention_days: number;
  reliability_weights: ReliabilityWeights;
  reliability_weights_are_pilot_defaults: boolean;
  ai_assistant_enabled: boolean;
  billing_enforcement_enabled: boolean;
  updated_at: string;
}

export interface Department {
  id: string;
  organisation_id: string;
  name: string;
  code: string | null;
  description: string | null;
  archived_at: string | null;
}

export interface Team {
  id: string;
  organisation_id: string;
  department_id: string | null;
  location_id: string | null;
  name: string;
  description: string | null;
  archived_at: string | null;
}

// ---------------------------------------------------------------------------
// Skills Atómicas
// ---------------------------------------------------------------------------

export type SkillScope = 'global' | 'organisation';
export type SkillStatus = 'active' | 'archived';

export const PROFESSIONAL_SKILL_STATUSES = [
  'not_assessed',
  'in_development',
  'demonstrated',
  'validated',
  'advanced',
  'expired',
  'disputed',
] as const;
export type ProfessionalSkillStatus = (typeof PROFESSIONAL_SKILL_STATUSES)[number];

export interface EvidenceRequirement {
  kind: EvidenceKind;
  label: string;
  mandatory: boolean;
}

export interface Skill {
  id: string;
  organisation_id: string | null;
  category_id: string | null;
  code: string | null;
  name: string;
  description: string;
  scope: SkillScope;
  difficulty: number;
  evidence_requirements: EvidenceRequirement[];
  required_validations: number;
  requires_independent_auditor: boolean;
  validity_months: number | null;
  status: SkillStatus;
  created_at: string;
}

export interface SkillCategory {
  id: string;
  organisation_id: string | null;
  name: string;
  description: string | null;
  color: string | null;
  sort_order: number;
}

export interface ProfessionalSkill {
  id: string;
  organisation_id: string;
  user_id: string;
  skill_id: string;
  status: ProfessionalSkillStatus;
  is_self_declared: boolean;
  validated_count: number;
  last_validated_at: string | null;
  confidence: ConfidenceLevel;
  expires_at: string | null;
  notes: string | null;
}

export interface SkillHistoryEntry {
  id: string;
  organisation_id: string;
  user_id: string;
  skill_id: string;
  previous_status: ProfessionalSkillStatus | null;
  new_status: ProfessionalSkillStatus;
  reason: string;
  task_id: string | null;
  validation_id: string | null;
  evidence_confidence: ConfidenceLevel | null;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export const TASK_STATUSES = [
  'draft',
  'scheduled',
  'assigned',
  'accepted',
  'in_progress',
  'blocked',
  'submitted',
  'under_review',
  'correction_requested',
  'validated',
  'rejected',
  'disputed',
  'non_decision',
  'cancelled',
  'archived',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';
export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export interface Task {
  id: string;
  organisation_id: string;
  reference: string;
  template_id: string | null;
  department_id: string | null;
  team_id: string | null;
  location_id: string | null;
  title: string;
  description: string;
  expected_result: string | null;
  instructions: string | null;
  /** Only present in the manager view (tasks_management). */
  manager_notes?: string | null;
  priority: TaskPriority;
  risk_level: RiskLevel;
  status: TaskStatus;
  starts_at: string | null;
  due_at: string | null;
  estimated_hours: number | null;
  max_hours: number | null;
  evidence_requirements: EvidenceRequirement[];
  required_validations: number;
  requires_independent_auditor: boolean;
  recurrence_rule: string | null;
  tags: string[];
  progress_percent: number;
  blocked_reason: string | null;
  submitted_at: string | null;
  completed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskAssignment {
  id: string;
  organisation_id: string;
  task_id: string;
  user_id: string;
  is_primary: boolean;
  assigned_at: string;
  accepted_at: string | null;
  declined_at: string | null;
  unassigned_at: string | null;
}

export interface TaskStatusHistoryEntry {
  id: string;
  task_id: string;
  previous_status: TaskStatus | null;
  new_status: TaskStatus;
  changed_by: string | null;
  reason: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Evidence
// ---------------------------------------------------------------------------

export const EVIDENCE_KINDS = [
  'text',
  'photo',
  'video',
  'document',
  'checklist',
  'link',
  'time_log',
  'measurement',
  'before_after',
  'comment',
] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const EVIDENCE_SOURCE_KINDS = [
  'professional_submission',
  'manager_validation',
  'independent_auditor',
  'system_event',
  'erp_integration',
  'sensor_device',
  'customer_confirmation',
  'peer_confirmation',
  'public_record',
] as const;
export type EvidenceSourceKind = (typeof EVIDENCE_SOURCE_KINDS)[number];

export type EvidenceIntegrityStatus = 'pending' | 'verified' | 'suspect' | 'quarantined' | 'missing';

export const CONFIDENCE_LEVELS = [
  'insufficient_evidence',
  'low_confidence',
  'medium_confidence',
  'high_confidence',
  'verified',
] as const;
export type ConfidenceLevel = (typeof CONFIDENCE_LEVELS)[number];

export interface Submission {
  id: string;
  organisation_id: string;
  task_id: string;
  submitted_by: string;
  attempt_number: number;
  summary: string;
  hours_spent: number | null;
  self_assessment: string | null;
  confidence: ConfidenceLevel;
  confidence_breakdown: ConfidenceBreakdown;
  is_current: boolean;
  submitted_at: string;
}

export interface ConfidenceBreakdown {
  distinct_sources?: number;
  independent_sources?: number;
  average_source_reliability?: number;
  completeness?: number;
  required_evidence_count?: number;
  provided_evidence_kinds?: number;
  freshness?: number;
  authenticity?: number;
  conflicts?: number;
  evidence_items?: number;
  score?: number;
  weights?: Record<string, number>;
  note?: string;
  calculated_at?: string;
}

export interface EvidenceItem {
  id: string;
  organisation_id: string;
  submission_id: string | null;
  task_id: string | null;
  source_kind: EvidenceSourceKind;
  kind: EvidenceKind;
  label: string;
  description: string | null;
  current_version: number;
  integrity_status: EvidenceIntegrityStatus;
  visibility: 'organisation' | 'reviewers' | 'private';
  is_locked: boolean;
  uploaded_by: string;
  created_at: string;
}

export interface EvidenceVersion {
  id: string;
  evidence_item_id: string;
  version_number: number;
  storage_path: string | null;
  content_text: string | null;
  content_json: Record<string, unknown> | null;
  file_name: string | null;
  mime_type: string | null;
  file_size_bytes: number | null;
  file_hash: string | null;
  captured_at: string | null;
  replaced_reason: string | null;
  uploaded_by: string;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Validation and Non-Decision
// ---------------------------------------------------------------------------

export const VALIDATION_DECISIONS = [
  'approve',
  'approve_with_observations',
  'request_correction',
  'reject',
  'escalate_to_auditor',
  'conflict_of_interest',
  'non_decision',
] as const;
export type ValidationDecision = (typeof VALIDATION_DECISIONS)[number];

export type ValidationState = 'pending' | 'recorded' | 'awaiting_second_reviewer' | 'superseded' | 'reversed';

export interface Validation {
  id: string;
  organisation_id: string;
  submission_id: string | null;
  task_id: string | null;
  reviewer_id: string;
  reviewer_role: MembershipRole;
  decision: ValidationDecision;
  state: ValidationState;
  explanation: string;
  evidence_considered: string[];
  evidence_ignored: string[];
  evidence_ignored_reason: string | null;
  confidence: ConfidenceLevel;
  confidence_breakdown: ConfidenceBreakdown;
  is_high_impact: boolean;
  requires_second_reviewer: boolean;
  second_reviewer_id: string | null;
  second_reviewer_decision: ValidationDecision | null;
  second_reviewer_explanation: string | null;
  second_reviewed_at: string | null;
  reversed_at: string | null;
  reversal_reason: string | null;
  quality_score: number | null;
  was_on_time: boolean | null;
  created_at: string;
}

export const NON_DECISION_REASONS = [
  'insufficient_evidence',
  'contradictory_evidence',
  'conflict_of_interest',
  'reviewer_unavailable',
  'consequence_too_serious',
  'fraud_signal',
  'confidence_below_threshold',
] as const;
export type NonDecisionReason = (typeof NON_DECISION_REASONS)[number];

export type NonDecisionStatus = 'open' | 'evidence_requested' | 'under_review' | 'closed';

export interface NonDecisionCase {
  id: string;
  organisation_id: string;
  subject_user_id: string | null;
  task_id: string | null;
  submission_id: string | null;
  reason: NonDecisionReason;
  explanation: string;
  status: NonDecisionStatus;
  evidence_requested: string | null;
  assigned_reviewer_id: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Reliability
// ---------------------------------------------------------------------------

export const RELIABILITY_FACTORS = [
  'quality',
  'completion_consistency',
  'punctuality',
  'evidence_integrity',
  'procedure_compliance',
  'long_term_consistency',
] as const;
export type ReliabilityFactor = (typeof RELIABILITY_FACTORS)[number];

export type ReliabilityWeights = Record<ReliabilityFactor, number>;

export interface ReliabilityObservations {
  decisions_considered: number;
  approved: number;
  rejected: number;
  corrections_requested: number;
  delivered_on_time: number;
}

export type ReliabilityFactors = Record<ReliabilityFactor, number> & {
  observations: ReliabilityObservations;
};

export interface ReliabilityScore {
  id: string;
  organisation_id: string;
  user_id: string;
  score: number;
  factors: ReliabilityFactors;
  weights: ReliabilityWeights;
  sample_size: number;
  is_provisional: boolean;
  calculated_at: string;
}

export interface ReliabilityEvent {
  id: string;
  organisation_id: string;
  user_id: string;
  previous_score: number | null;
  new_score: number;
  difference: number;
  trigger_event: string;
  calculation_breakdown: Record<string, unknown>;
  rule_version: string;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Tier
// ---------------------------------------------------------------------------

export const TIER_CODES = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
export type TierCode = (typeof TIER_CODES)[number];

export const TIER_SUBLEVELS = [
  'A++', 'A+', 'A', 'A-',
  'B++', 'B+', 'B', 'B-',
  'C++', 'C+', 'C', 'C-',
  'D++', 'D+', 'D', 'D-',
  'E++', 'E+', 'E', 'E-',
  'F', 'F-',
] as const;
export type TierSublevel = (typeof TIER_SUBLEVELS)[number];

export type TierMovement =
  | 'initial'
  | 'progression'
  | 'stable'
  | 'reduction'
  | 'manual_override'
  | 'reversal'
  | 'blocked';

export interface TierFactor {
  value: number;
  normalised: number;
  weight: number;
}

export interface TierFactors {
  validated_skills: TierFactor;
  reliability: TierFactor;
  quality_consistency: TierFactor;
  task_difficulty: TierFactor;
  evidence_confidence: TierFactor;
  long_term_performance: TierFactor;
  formula: string;
  decisions_considered: number;
  band_fraction: number;
}

export interface TierScore {
  id: string;
  organisation_id: string;
  user_id: string;
  tier: TierCode;
  sublevel: TierSublevel;
  composite_score: number;
  factors: TierFactors;
  confidence: ConfidenceLevel;
  is_provisional: boolean;
  last_reviewed_at: string | null;
}

export interface TierHistoryEntry {
  id: string;
  organisation_id: string;
  user_id: string;
  previous_tier: TierCode | null;
  previous_sublevel: TierSublevel | null;
  new_tier: TierCode;
  new_sublevel: TierSublevel;
  movement: TierMovement;
  composite_score: number | null;
  rule_version_label: string | null;
  factors_considered: TierFactors | Record<string, unknown>;
  factors_not_considered: string[];
  evidence_links: unknown[];
  confidence: ConfidenceLevel;
  reason: string;
  is_manual_override: boolean;
  override_reason: string | null;
  reversed_at: string | null;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Workload
// ---------------------------------------------------------------------------

export type WorkloadAlertLevel = 'info' | 'warning' | 'critical' | 'blocking';

export interface WorkloadSnapshot {
  period_start: string;
  period_end: string;
  assigned_hours: number;
  worked_hours: number;
  overtime_hours: number;
  night_hours: number;
  total_hours: number;
  cross_org_hours: number;
  consecutive_workdays: number;
  warning_hours: number;
  critical_hours: number;
  block_hours: number;
  level: WorkloadAlertLevel;
  percent_of_block: number;
}

export interface WorkloadCheck {
  allowed: boolean;
  level: WorkloadAlertLevel;
  current_hours: number;
  projected_hours: number;
  threshold_hours: number;
  message: string;
}

export interface WorkloadAlert {
  id: string;
  organisation_id: string;
  user_id: string;
  level: WorkloadAlertLevel;
  hours_at_alert: number;
  threshold_hours: number;
  message: string;
  attempted_task_id: string | null;
  acknowledged_at: string | null;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Disputes
// ---------------------------------------------------------------------------

export const DISPUTE_STATUSES = [
  'draft',
  'submitted',
  'awaiting_response',
  'evidence_collection',
  'under_independent_review',
  'non_decision',
  'resolved',
  'withdrawn',
  'escalated',
] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export type DisputeOutcome = 'upheld' | 'partially_upheld' | 'rejected' | 'non_decision' | 'withdrawn';

export interface Dispute {
  id: string;
  organisation_id: string;
  reference: string;
  claimant_id: string;
  contested_validation_id: string | null;
  contested_tier_history_id: string | null;
  contested_task_id: string | null;
  subject: string;
  reason: string;
  requested_resolution: string;
  status: DisputeStatus;
  assigned_reviewer_id: string | null;
  respondent_id: string | null;
  submitted_at: string | null;
  response_due_at: string | null;
  resolved_at: string | null;
  created_at: string;
}

export interface DisputeMessage {
  id: string;
  dispute_id: string;
  author_id: string;
  body: string;
  is_internal: boolean;
  created_at: string;
}

export interface DisputeResolution {
  id: string;
  dispute_id: string;
  resolved_by: string;
  outcome: DisputeOutcome;
  original_decision: string;
  final_decision: string;
  decisive_evidence: string | null;
  reasoning: string;
  tier_corrected: boolean;
  reliability_recalculated: boolean;
  compensation_note: string | null;
  resolved_at: string;
}

// ---------------------------------------------------------------------------
// Development
// ---------------------------------------------------------------------------

export type DevelopmentStatus = 'proposed' | 'active' | 'in_review' | 'completed' | 'abandoned';

export interface DevelopmentPlan {
  id: string;
  organisation_id: string;
  user_id: string;
  title: string;
  goal: string;
  rationale: string | null;
  mentor_id: string | null;
  status: DevelopmentStatus;
  starts_on: string;
  target_date: string | null;
  progress_percent: number;
  review_notes: string | null;
  completed_at: string | null;
}

export interface DevelopmentPlanItem {
  id: string;
  development_plan_id: string;
  target_skill_id: string | null;
  recommended_task_id: string | null;
  description: string;
  required_evidence: string | null;
  is_completed: boolean;
  sort_order: number;
}

export interface DevelopmentSuggestion {
  suggestion_type: 'expiring_skill' | 'missing_prerequisite' | 'frequent_correction' | 'next_tier_skill';
  skill_id: string | null;
  skill_name: string | null;
  detail: string;
  priority: number;
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

export type NotificationChannel = 'in_app' | 'email' | 'push';

export interface AppNotification {
  id: string;
  organisation_id: string | null;
  user_id: string;
  kind: string;
  title: string;
  body: string;
  entity_type: string | null;
  entity_id: string | null;
  action_path: string | null;
  severity: 'info' | 'success' | 'warning' | 'critical';
  read_at: string | null;
  created_at: string;
}

export interface NotificationPreference {
  id: string;
  user_id: string;
  organisation_id: string | null;
  kind: string;
  channel: NotificationChannel;
  is_enabled: boolean;
}

// ---------------------------------------------------------------------------
// Audit, portability, billing
// ---------------------------------------------------------------------------

export interface AuditLogEntry {
  id: string;
  organisation_id: string | null;
  actor_id: string | null;
  actor_role: MembershipRole | null;
  impersonated_by: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  previous_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  reason: string | null;
  correlation_id: string;
  created_at: string;
}

export type ClaimProvenance =
  | 'self_declared'
  | 'organisation_validated'
  | 'independently_audited'
  | 'disputed'
  | 'expired';

export type ExportFormat = 'json' | 'csv' | 'pdf' | 'evidence_manifest';
export type ExportStatus = 'requested' | 'processing' | 'ready' | 'failed' | 'expired';

export interface ExportRecord {
  id: string;
  organisation_id: string | null;
  requested_by: string;
  scope: string;
  format: ExportFormat;
  status: ExportStatus;
  included_sections: string[];
  payload: ProfessionalExport | null;
  expires_at: string | null;
  created_at: string;
}

export interface ProfessionalExport {
  generated_at: string;
  format_version: string;
  organisation_id: string | null;
  neutral_mode: boolean;
  provenance_legend: Record<ClaimProvenance, string>;
  profile?: {
    technical_id: string;
    display_name: string | null;
    headline: string | null;
    member_since: string | null;
  };
  skills?: Array<{
    skill: string;
    category: string | null;
    difficulty: number;
    status: ProfessionalSkillStatus;
    validated_count: number;
    last_validated_at: string | null;
    expires_at: string | null;
    evidence_confidence: ConfidenceLevel;
    provenance: ClaimProvenance;
  }>;
  tier_current?: TierScore | null;
  tier_history?: Array<Record<string, unknown>>;
  reliability_current?: Record<string, unknown> | null;
  reliability_history?: Array<Record<string, unknown>>;
  validations?: Array<Record<string, unknown>>;
  tasks?: Array<Record<string, unknown>>;
  disputes?: Array<Record<string, unknown>>;
  evidence_manifest?: Array<Record<string, unknown>>;
  shared_label?: string;
  expires_at?: string;
}

export interface ShareLink {
  id: string;
  organisation_id: string | null;
  owner_id: string;
  label: string | null;
  included_sections: string[];
  neutral_mode: boolean;
  expires_at: string;
  max_views: number | null;
  view_count: number;
  revoked_at: string | null;
  created_at: string;
}

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'cancelled' | 'paused';

export interface Plan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  monthly_price_cents: number;
  currency: string;
}

export interface Subscription {
  id: string;
  organisation_id: string;
  plan_id: string;
  status: SubscriptionStatus;
  provider: 'test' | 'stripe' | 'mollie' | 'manual';
  seats_purchased: number | null;
  trial_ends_at: string | null;
  current_period_end: string;
}

export interface Entitlements {
  plan_code: string;
  status: SubscriptionStatus;
  enforcement_enabled: boolean;
  seat_limit: number | null;
  storage_limit_mb: number | null;
  features: Record<string, { enabled: boolean; limit: number | null }>;
}

// ---------------------------------------------------------------------------
// Pilot analytics
// ---------------------------------------------------------------------------

export interface PilotKpi {
  metric_key: string;
  metric_value: number;
  sample_size: number | null;
  unit: string;
  description: string;
}

export interface PilotGroup {
  id: string;
  organisation_id: string;
  name: string;
  kind: 'pilot' | 'control';
  description: string | null;
  started_on: string;
  ended_on: string | null;
}

// ---------------------------------------------------------------------------
// Dashboards (shapes returned by the app.*_dashboard functions)
// ---------------------------------------------------------------------------

export interface ProfessionalDashboard {
  tier: Pick<TierScore, 'tier' | 'sublevel' | 'composite_score' | 'confidence' | 'is_provisional'> & {
    last_reviewed_at: string | null;
  } | null;
  reliability: Pick<ReliabilityScore, 'score' | 'factors' | 'weights' | 'sample_size' | 'is_provisional'> | null;
  workload: WorkloadSnapshot;
  active_tasks: Array<
    Pick<Task, 'id' | 'reference' | 'title' | 'status' | 'priority' | 'due_at' | 'progress_percent'> & {
      is_overdue: boolean;
    }
  >;
  pending_review: number;
  recent_validations: Array<{
    task_title: string;
    decision: ValidationDecision;
    confidence: ConfidenceLevel;
    explanation: string;
    decided_at: string;
  }>;
  skills_summary: {
    validated: number;
    in_development: number;
    expiring_soon: number;
    expired: number;
  };
  open_disputes: Array<Pick<Dispute, 'id' | 'reference' | 'subject' | 'status'>>;
  non_decision_cases: Array<Pick<NonDecisionCase, 'id' | 'reason' | 'explanation' | 'status'>>;
  development_plans: Array<Pick<DevelopmentPlan, 'id' | 'title' | 'goal' | 'status' | 'progress_percent'>>;
  unread_notifications: number;
}

export interface ManagerDashboard {
  pending_validations: Array<{
    submission_id: string;
    task_id: string;
    task_reference: string;
    task_title: string;
    submitted_by: string;
    submitted_at: string;
    confidence: ConfidenceLevel;
    risk_level: RiskLevel;
    waiting_hours: number;
  }>;
  tasks_at_risk: Array<{
    id: string;
    reference: string;
    title: string;
    status: TaskStatus;
    due_at: string | null;
    days_overdue: number;
  }>;
  team_workload: Array<{
    user_id: string;
    display_name: string;
    total_hours: number;
    level: WorkloadAlertLevel;
    percent_of_block: number;
  }>;
  blocked_workers: Array<{ user_id: string; display_name: string; level: string; message: string }>;
  tier_distribution: Record<string, number>;
  open_disputes: number;
  overturned_decisions: number;
  my_deadline_accuracy: number;
  skill_gaps: Array<{ skill: string; validated_people: number }>;
}

export interface AuditorDashboard {
  awaiting_second_review: Array<{
    validation_id: string;
    task_title: string;
    task_reference: string;
    decision: ValidationDecision;
    confidence: ConfidenceLevel;
    reviewer: string;
    is_high_impact: boolean;
    created_at: string;
  }>;
  non_decision_cases: Array<{
    id: string;
    reason: NonDecisionReason;
    explanation: string;
    status: NonDecisionStatus;
    subject: string | null;
    opened_at: string;
    assigned_to_me: boolean;
  }>;
  open_appeals: Array<{
    id: string;
    reference: string;
    subject: string;
    status: DisputeStatus;
    claimant: string;
    response_due_at: string | null;
    assigned_to_me: boolean;
    days_open: number;
  }>;
  evidence_conflicts: Array<{
    evidence_item_id: string;
    task_title: string;
    kind: EvidenceKind;
    integrity_status: EvidenceIntegrityStatus;
  }>;
  declared_conflicts: Array<{ dispute_reference: string; user: string; note: string | null }>;
  my_review_history: number;
}

export interface OrganisationDashboard {
  members: { total: number; by_role: Record<string, number> };
  kpis: Record<string, { value: number; unit: string; description: string }>;
  tier_distribution: Record<string, number>;
  confidence_distribution: Record<string, number>;
  skill_coverage: Array<{ skill: string; people: number }>;
  workload_risk: { warning: number; critical: number; blocking: number };
  reversed_decisions: number;
}

export interface PlatformDashboard {
  organisations: { total: number; by_status: Record<string, number> };
  active_users: number;
  tasks_total: number;
  validations_total: number;
  disputes_total: number;
  non_decision_total: number;
  storage_bytes: number;
  security_events_7d: Record<string, number>;
  failed_notification_deliveries: number;
  subscriptions: Record<string, number>;
  impersonation_sessions_30d: number;
}

// ---------------------------------------------------------------------------
// Session context shared by every client
// ---------------------------------------------------------------------------

export interface ActiveMembership {
  organisation: Organisation;
  membership: OrganisationMembership;
  roles: MembershipRole[];
}

export interface SessionContext {
  profile: Profile;
  memberships: ActiveMembership[];
  activeOrganisationId: string | null;
}
