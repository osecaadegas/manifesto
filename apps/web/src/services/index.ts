/**
 * Service layer.
 *
 * The only place the UI is allowed to talk to a backend. Components call
 * these functions; they never build SQL, never call RPCs directly and never
 * decide business outcomes.
 *
 * Every function here is a thin, typed wrapper over a database function that
 * already validates, authorises and audits the operation server-side.
 */
import type {
  AppNotification,
  AuditLogEntry,
  AuditorDashboard,
  Dispute,
  DisputeMessage,
  DevelopmentPlan,
  DevelopmentSuggestion,
  EvidenceItem,
  ManagerDashboard,
  NonDecisionCase,
  OrganisationDashboard,
  PilotKpi,
  PlatformDashboard,
  ProfessionalDashboard,
  ProfessionalSkill,
  ProfessionalExport,
  ReliabilityEvent,
  ReliabilityScore,
  ShareLink,
  Skill,
  Submission,
  Task,
  TaskStatusHistoryEntry,
  TierHistoryEntry,
  TierScore,
  Validation,
  WorkloadAlert,
  WorkloadCheck,
  WorkloadSnapshot,
} from '@manifesto/types';
import { AppError, WorkloadBlockedError } from '@manifesto/domain';
import { getBackend } from '../lib/backend';

const backend = () => getBackend();

// ---------------------------------------------------------------------------
// Dashboards
// ---------------------------------------------------------------------------

export const dashboards = {
  professional: (organisationId: string, userId?: string) =>
    backend().rpc<ProfessionalDashboard>('app.professional_dashboard', {
      p_organisation_id: organisationId,
      p_user_id: userId ?? null,
    }),

  manager: (organisationId: string) =>
    backend().rpc<ManagerDashboard>('app.manager_dashboard', { p_organisation_id: organisationId }),

  auditor: (organisationId: string) =>
    backend().rpc<AuditorDashboard>('app.auditor_dashboard', { p_organisation_id: organisationId }),

  organisation: (organisationId: string) =>
    backend().rpc<OrganisationDashboard>('app.organisation_dashboard', { p_organisation_id: organisationId }),

  platform: () => backend().rpc<PlatformDashboard>('app.platform_dashboard', {}),
};

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export const tasks = {
  async list(organisationId: string, filters: { status?: string[]; assigneeId?: string } = {}): Promise<Task[]> {
    const query: Record<string, unknown> = { organisation_id: organisationId };
    if (filters.status?.length) query.status = filters.status;
    return backend().select<Task>('public.tasks', {
      filters: query,
      order: { column: 'created_at', ascending: false },
      limit: 200,
    });
  },

  async get(taskId: string): Promise<Task | null> {
    const rows = await backend().select<Task>('public.tasks', { filters: { id: taskId } });
    return rows[0] ?? null;
  },

  /** Manager view including private notes. Returns null when not permitted. */
  async getForManagement(taskId: string): Promise<Task | null> {
    const rows = await backend().select<Task>('public.tasks_management', { filters: { id: taskId } });
    return rows[0] ?? null;
  },

  async history(taskId: string): Promise<TaskStatusHistoryEntry[]> {
    return backend().select<TaskStatusHistoryEntry>('public.task_status_history', {
      filters: { task_id: taskId },
      order: { column: 'created_at', ascending: true },
    });
  },

  async create(organisationId: string, input: Record<string, unknown>): Promise<Task> {
    return backend().insert<Task>('public.tasks', { ...input, organisation_id: organisationId });
  },

  async update(taskId: string, values: Record<string, unknown>): Promise<Task> {
    return backend().update<Task>('public.tasks', taskId, values);
  },

  /**
   * Assigns work. The workload gate runs server-side: when the projected load
   * exceeds the organisation's block threshold the call returns a refusal
   * (so the attempt stays on record) which is converted here into a typed
   * error the UI can turn into an override dialog.
   */
  async assign(
    taskId: string,
    userId: string,
    options: { isPrimary?: boolean; overrideJustification?: string; isEmergency?: boolean } = {},
  ): Promise<{ assignmentId: string; workloadLevel: string; message: string; overrideId: string | null }> {
    const rows = await backend().rpc<
      Array<{
        assignment_id: string | null;
        workload_level: string;
        workload_message: string;
        override_id: string | null;
      }>
    >('public.assign_task', {
      p_task_id: taskId,
      p_user_id: userId,
      p_is_primary: options.isPrimary ?? true,
      p_override_justification: options.overrideJustification ?? null,
      p_is_emergency: options.isEmergency ?? false,
    });

    const result = rows[0];
    if (!result) throw new AppError('server_error', 'A atribuição não devolveu resultado.');

    if (!result.assignment_id) {
      const projected = Number(/([\d.]+) h previstas/.exec(result.workload_message)?.[1] ?? 0);
      const threshold = Number(/limite de ([\d.]+) h/.exec(result.workload_message)?.[1] ?? 0);
      throw new WorkloadBlockedError(result.workload_message, {
        projectedHours: projected,
        thresholdHours: threshold,
        canOverride: true,
      });
    }

    return {
      assignmentId: result.assignment_id,
      workloadLevel: result.workload_level,
      message: result.workload_message,
      overrideId: result.override_id,
    };
  },

  async accept(taskId: string): Promise<void> {
    await backend().rpc('public.accept_task', { p_task_id: taskId });
  },

  async updateProgress(taskId: string, progress: number, blockedReason?: string | null): Promise<Task> {
    const rows = await backend().rpc<Task[]>('public.update_task_progress', {
      p_task_id: taskId,
      p_progress: progress,
      p_blocked_reason: blockedReason ?? null,
    });
    return Array.isArray(rows) ? rows[0]! : (rows as unknown as Task);
  },

  async submit(
    taskId: string,
    input: { summary: string; hoursSpent?: number | null; selfAssessment?: string | null },
  ): Promise<Submission> {
    const rows = await backend().rpc<Submission[]>('public.submit_task', {
      p_task_id: taskId,
      p_summary: input.summary,
      p_hours_spent: input.hoursSpent ?? null,
      p_self_assessment: input.selfAssessment ?? null,
    });
    return Array.isArray(rows) ? rows[0]! : (rows as unknown as Submission);
  },

  async assignments(taskId: string) {
    return backend().select<{ id: string; user_id: string; accepted_at: string | null }>(
      'public.task_assignments',
      { filters: { task_id: taskId } },
    );
  },

  async skills(taskId: string) {
    return backend().select<{ skill_id: string }>('public.task_skills', { filters: { task_id: taskId } });
  },

  /** Replaces the whole set of associated Skills Atómicas in one audited call. */
  async setSkills(taskId: string, skillIds: string[]): Promise<void> {
    await backend().rpc('public.set_task_skills', { p_task_id: taskId, p_skill_ids: skillIds });
  },
};

// ---------------------------------------------------------------------------
// Evidence and submissions
// ---------------------------------------------------------------------------

export const evidence = {
  async listForTask(taskId: string): Promise<EvidenceItem[]> {
    return backend().select<EvidenceItem>('public.evidence_items', {
      filters: { task_id: taskId },
      order: { column: 'created_at', ascending: true },
    });
  },

  async versions(evidenceItemId: string) {
    return backend().select<{
      id: string;
      version_number: number;
      content_text: string | null;
      content_json: Record<string, unknown> | null;
      storage_path: string | null;
      file_name: string | null;
      file_hash: string | null;
      replaced_reason: string | null;
      created_at: string;
    }>('public.evidence_versions', {
      filters: { evidence_item_id: evidenceItemId },
      order: { column: 'version_number', ascending: false },
    });
  },

  /** Computes the SHA-256 of a file in the browser, for integrity checking. */
  async hashFile(file: Blob): Promise<string> {
    const buffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  },

  async add(
    taskId: string,
    input: {
      kind: string;
      label: string;
      contentText?: string | null;
      contentJson?: Record<string, unknown> | null;
      file?: File | null;
      capturedAt?: string | null;
      evidenceItemId?: string | null;
      replacedReason?: string | null;
      sourceKind?: string;
    },
  ): Promise<EvidenceItem> {
    let storagePath: string | null = null;
    let fileHash: string | null = null;

    if (input.file) {
      fileHash = await this.hashFile(input.file);
      storagePath = `${taskId}/${crypto.randomUUID()}-${input.file.name}`;
      // Upload first: the evidence row must never claim a file that is absent.
      await backend().uploadEvidence(storagePath, input.file, input.file.type);
    }

    const rows = await backend().rpc<EvidenceItem[]>('public.add_evidence', {
      p_task_id: taskId,
      p_kind: input.kind,
      p_label: input.label,
      p_content_text: input.contentText ?? null,
      p_content_json: input.contentJson ?? null,
      p_storage_path: storagePath,
      p_file_name: input.file?.name ?? null,
      p_mime_type: input.file?.type ?? null,
      p_file_size_bytes: input.file?.size ?? null,
      p_file_hash: fileHash,
      p_captured_at: input.capturedAt ?? null,
      p_evidence_item_id: input.evidenceItemId ?? null,
      p_replaced_reason: input.replacedReason ?? null,
      p_source_kind: input.sourceKind ?? 'professional_submission',
    });

    return Array.isArray(rows) ? rows[0]! : (rows as unknown as EvidenceItem);
  },

  getSignedUrl: (path: string) => backend().getSignedUrl(path),

  async submissionsForTask(taskId: string): Promise<Submission[]> {
    return backend().select<Submission>('public.submissions', {
      filters: { task_id: taskId },
      order: { column: 'attempt_number', ascending: false },
    });
  },
};

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export const validations = {
  async forTask(taskId: string): Promise<Validation[]> {
    return backend().select<Validation>('public.validations', {
      filters: { task_id: taskId },
      order: { column: 'created_at', ascending: false },
    });
  },

  async review(input: {
    submissionId: string;
    decision: string;
    explanation: string;
    qualityScore?: number | null;
    evidenceConsidered?: string[];
    evidenceIgnored?: string[];
    evidenceIgnoredReason?: string | null;
  }): Promise<Validation> {
    const rows = await backend().rpc<Validation[]>('public.review_submission', {
      p_submission_id: input.submissionId,
      p_decision: input.decision,
      p_explanation: input.explanation,
      p_quality_score: input.qualityScore ?? null,
      p_evidence_considered: input.evidenceConsidered ?? [],
      p_evidence_ignored: input.evidenceIgnored ?? [],
      p_evidence_ignored_reason: input.evidenceIgnoredReason ?? null,
    });
    return Array.isArray(rows) ? rows[0]! : (rows as unknown as Validation);
  },

  async secondReview(validationId: string, decision: string, explanation: string): Promise<Validation> {
    const rows = await backend().rpc<Validation[]>('public.second_review', {
      p_validation_id: validationId,
      p_decision: decision,
      p_explanation: explanation,
    });
    return Array.isArray(rows) ? rows[0]! : (rows as unknown as Validation);
  },

  async openNonDecision(input: {
    organisationId: string;
    reason: string;
    explanation: string;
    subjectUserId?: string | null;
    taskId?: string | null;
    submissionId?: string | null;
    evidenceRequested?: string | null;
  }): Promise<NonDecisionCase> {
    const rows = await backend().rpc<NonDecisionCase[]>('public.open_non_decision', {
      p_organisation_id: input.organisationId,
      p_reason: input.reason,
      p_explanation: input.explanation,
      p_subject_user_id: input.subjectUserId ?? null,
      p_task_id: input.taskId ?? null,
      p_submission_id: input.submissionId ?? null,
      p_evidence_requested: input.evidenceRequested ?? null,
    });
    return Array.isArray(rows) ? rows[0]! : (rows as unknown as NonDecisionCase);
  },

  async nonDecisionCases(organisationId: string): Promise<NonDecisionCase[]> {
    return backend().select<NonDecisionCase>('public.non_decision_cases', {
      filters: { organisation_id: organisationId },
      order: { column: 'created_at', ascending: false },
    });
  },
};

// ---------------------------------------------------------------------------
// Skills
// ---------------------------------------------------------------------------

export const skills = {
  async catalogue(organisationId: string): Promise<Skill[]> {
    return backend().select<Skill>('public.skills', {
      filters: { organisation_id: organisationId, status: 'active' },
      order: { column: 'name', ascending: true },
      limit: 500,
    });
  },

  async categories(organisationId: string) {
    return backend().select<{ id: string; name: string; color: string | null }>('public.skill_categories', {
      filters: { organisation_id: organisationId },
      order: { column: 'sort_order', ascending: true },
    });
  },

  async forUser(organisationId: string, userId: string): Promise<ProfessionalSkill[]> {
    return backend().select<ProfessionalSkill>('public.professional_skills', {
      filters: { organisation_id: organisationId, user_id: userId },
    });
  },

  async history(organisationId: string, userId: string) {
    return backend().select<{
      id: string;
      skill_id: string;
      previous_status: string | null;
      new_status: string;
      reason: string;
      created_at: string;
    }>('public.skill_history', {
      filters: { organisation_id: organisationId, user_id: userId },
      order: { column: 'created_at', ascending: false },
      limit: 100,
    });
  },

  async create(organisationId: string, input: Record<string, unknown>): Promise<Skill> {
    return backend().insert<Skill>('public.skills', {
      ...input,
      organisation_id: organisationId,
      scope: 'organisation',
    });
  },

  async declare(organisationId: string, skillId: string, notes?: string): Promise<ProfessionalSkill> {
    const rows = await backend().rpc<ProfessionalSkill[]>('public.declare_skill', {
      p_organisation_id: organisationId,
      p_skill_id: skillId,
      p_notes: notes ?? null,
    });
    return Array.isArray(rows) ? rows[0]! : (rows as unknown as ProfessionalSkill);
  },
};

// ---------------------------------------------------------------------------
// Tier and reliability
// ---------------------------------------------------------------------------

export const tier = {
  async current(organisationId: string, userId: string): Promise<TierScore | null> {
    const rows = await backend().select<TierScore>('public.tier_scores', {
      filters: { organisation_id: organisationId, user_id: userId },
    });
    return rows[0] ?? null;
  },

  async history(organisationId: string, userId: string): Promise<TierHistoryEntry[]> {
    return backend().select<TierHistoryEntry>('public.tier_history', {
      filters: { organisation_id: organisationId, user_id: userId },
      order: { column: 'created_at', ascending: false },
    });
  },

  /** Previews the calculation without writing anything. */
  async preview(organisationId: string, userId: string) {
    const rows = await backend().rpc<
      Array<{
        tier: string;
        sublevel: string;
        composite_score: number;
        factors: Record<string, unknown>;
        confidence: string;
        is_provisional: boolean;
        rule_version_label: string;
        factors_not_considered: string[];
        blocking_reasons: string[];
      }>
    >('app.calculate_tier', { p_organisation_id: organisationId, p_user_id: userId });
    return rows[0] ?? null;
  },

  async runReview(organisationId: string, userId: string, reason?: string): Promise<TierHistoryEntry> {
    const rows = await backend().rpc<TierHistoryEntry[]>('public.run_tier_review', {
      p_organisation_id: organisationId,
      p_user_id: userId,
      p_reason: reason ?? 'Revisão de Tier',
    });
    return Array.isArray(rows) ? rows[0]! : (rows as unknown as TierHistoryEntry);
  },

  async override(input: {
    organisationId: string;
    userId: string;
    tier: string;
    sublevel: string;
    reason: string;
  }): Promise<TierHistoryEntry> {
    const rows = await backend().rpc<TierHistoryEntry[]>('public.override_tier', {
      p_organisation_id: input.organisationId,
      p_user_id: input.userId,
      p_tier: input.tier,
      p_sublevel: input.sublevel,
      p_reason: input.reason,
    });
    return Array.isArray(rows) ? rows[0]! : (rows as unknown as TierHistoryEntry);
  },
};

export const reliability = {
  async current(organisationId: string, userId: string): Promise<ReliabilityScore | null> {
    const rows = await backend().select<ReliabilityScore>('public.reliability_scores', {
      filters: { organisation_id: organisationId, user_id: userId },
    });
    return rows[0] ?? null;
  },

  async events(organisationId: string, userId: string): Promise<ReliabilityEvent[]> {
    return backend().select<ReliabilityEvent>('public.reliability_events', {
      filters: { organisation_id: organisationId, user_id: userId },
      order: { column: 'created_at', ascending: false },
      limit: 50,
    });
  },
};

// ---------------------------------------------------------------------------
// Workload
// ---------------------------------------------------------------------------

export const workload = {
  async snapshot(organisationId: string, userId: string): Promise<WorkloadSnapshot | null> {
    const rows = await backend().rpc<WorkloadSnapshot[]>('app.workload_snapshot', {
      p_organisation_id: organisationId,
      p_user_id: userId,
      p_reference_date: null,
    });
    return rows[0] ?? null;
  },

  async check(organisationId: string, userId: string, additionalHours: number): Promise<WorkloadCheck | null> {
    const rows = await backend().rpc<WorkloadCheck[]>('app.check_workload_for_assignment', {
      p_organisation_id: organisationId,
      p_user_id: userId,
      p_additional_hours: additionalHours,
    });
    return rows[0] ?? null;
  },

  async alerts(organisationId: string, userId?: string): Promise<WorkloadAlert[]> {
    const filters: Record<string, unknown> = { organisation_id: organisationId };
    if (userId) filters.user_id = userId;
    return backend().select<WorkloadAlert>('public.workload_alerts', {
      filters,
      order: { column: 'created_at', ascending: false },
      limit: 50,
    });
  },

  async logHours(organisationId: string, taskId: string | null, hours: number, date: string): Promise<void> {
    await backend().insert('public.workload_entries', {
      organisation_id: organisationId,
      task_id: taskId,
      entry_date: date,
      worked_hours: hours,
      source: 'time_log',
    });
  },
};

// ---------------------------------------------------------------------------
// Disputes
// ---------------------------------------------------------------------------

export const disputes = {
  async list(organisationId: string): Promise<Dispute[]> {
    return backend().select<Dispute>('public.disputes', {
      filters: { organisation_id: organisationId },
      order: { column: 'created_at', ascending: false },
    });
  },

  async get(disputeId: string): Promise<Dispute | null> {
    const rows = await backend().select<Dispute>('public.disputes', { filters: { id: disputeId } });
    return rows[0] ?? null;
  },

  async messages(disputeId: string): Promise<DisputeMessage[]> {
    return backend().select<DisputeMessage>('public.dispute_messages', {
      filters: { dispute_id: disputeId },
      order: { column: 'created_at', ascending: true },
    });
  },

  async resolution(disputeId: string) {
    const rows = await backend().select<Record<string, unknown>>('public.dispute_resolutions', {
      filters: { dispute_id: disputeId },
    });
    return rows[0] ?? null;
  },

  async open(input: {
    organisationId: string;
    subject: string;
    reason: string;
    requestedResolution: string;
    contestedValidationId?: string | null;
    contestedTierHistoryId?: string | null;
    contestedTaskId?: string | null;
    contestedReliabilityEventId?: string | null;
  }): Promise<Dispute> {
    const rows = await backend().rpc<Dispute[]>('public.open_dispute', {
      p_organisation_id: input.organisationId,
      p_subject: input.subject,
      p_reason: input.reason,
      p_requested_resolution: input.requestedResolution,
      p_validation_id: input.contestedValidationId ?? null,
      p_tier_history_id: input.contestedTierHistoryId ?? null,
      p_task_id: input.contestedTaskId ?? null,
      p_reliability_event_id: input.contestedReliabilityEventId ?? null,
    });
    return Array.isArray(rows) ? rows[0]! : (rows as unknown as Dispute);
  },

  async addMessage(disputeId: string, body: string, isInternal = false): Promise<DisputeMessage> {
    const rows = await backend().rpc<DisputeMessage[]>('public.add_dispute_message', {
      p_dispute_id: disputeId,
      p_body: body,
      p_is_internal: isInternal,
    });
    return Array.isArray(rows) ? rows[0]! : (rows as unknown as DisputeMessage);
  },

  async declareConflict(disputeId: string, note: string): Promise<void> {
    await backend().rpc('public.declare_dispute_conflict', { p_dispute_id: disputeId, p_note: note });
  },

  async resolve(input: {
    disputeId: string;
    outcome: string;
    finalDecision: string;
    reasoning: string;
    decisiveEvidence?: string | null;
    compensationNote?: string | null;
  }) {
    return backend().rpc('public.resolve_dispute', {
      p_dispute_id: input.disputeId,
      p_outcome: input.outcome,
      p_final_decision: input.finalDecision,
      p_reasoning: input.reasoning,
      p_decisive_evidence: input.decisiveEvidence ?? null,
      p_compensation_note: input.compensationNote ?? null,
    });
  },
};

// ---------------------------------------------------------------------------
// Development
// ---------------------------------------------------------------------------

export const development = {
  async plans(organisationId: string, userId?: string): Promise<DevelopmentPlan[]> {
    const filters: Record<string, unknown> = { organisation_id: organisationId };
    if (userId) filters.user_id = userId;
    return backend().select<DevelopmentPlan>('public.development_plans', {
      filters,
      order: { column: 'created_at', ascending: false },
    });
  },

  async items(planId: string) {
    return backend().select<{
      id: string;
      description: string;
      is_completed: boolean;
      target_skill_id: string | null;
      required_evidence: string | null;
      sort_order: number;
    }>('public.development_plan_items', {
      filters: { development_plan_id: planId },
      order: { column: 'sort_order', ascending: true },
    });
  },

  async suggestions(organisationId: string, userId: string): Promise<DevelopmentSuggestion[]> {
    return backend().rpc<DevelopmentSuggestion[]>('app.suggest_development', {
      p_organisation_id: organisationId,
      p_user_id: userId,
    });
  },

  async createPlan(organisationId: string, input: Record<string, unknown>): Promise<DevelopmentPlan> {
    return backend().insert<DevelopmentPlan>('public.development_plans', {
      ...input,
      organisation_id: organisationId,
    });
  },

  async toggleItem(itemId: string, isCompleted: boolean) {
    return backend().update('public.development_plan_items', itemId, {
      is_completed: isCompleted,
      completed_at: isCompleted ? new Date().toISOString() : null,
    });
  },
};

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

export const notifications = {
  async list(limit = 50): Promise<AppNotification[]> {
    return backend().select<AppNotification>('public.notifications', {
      order: { column: 'created_at', ascending: false },
      limit,
    });
  },

  async markRead(ids?: string[]): Promise<number> {
    return backend().rpc<number>('public.mark_notifications_read', { p_ids: ids ?? null });
  },

  async preferences() {
    return backend().select<{ id: string; kind: string; channel: string; is_enabled: boolean }>(
      'public.notification_preferences',
    );
  },

  async setPreference(kind: string, channel: string, isEnabled: boolean, userId: string) {
    const existing = await backend().select<{ id: string }>('public.notification_preferences', {
      filters: { kind, channel },
    });
    if (existing[0]) {
      return backend().update('public.notification_preferences', existing[0].id, { is_enabled: isEnabled });
    }
    return backend().insert('public.notification_preferences', {
      user_id: userId,
      kind,
      channel,
      is_enabled: isEnabled,
    });
  },
};

// ---------------------------------------------------------------------------
// Organisation
// ---------------------------------------------------------------------------

export const organisations = {
  async create(name: string, options: { slug?: string; accentColor?: string; timezone?: string } = {}) {
    const rows = await backend().rpc<Array<{ id: string }>>('public.create_organisation', {
      p_name: name,
      p_slug: options.slug ?? null,
      p_accent_color: options.accentColor ?? '#2563eb',
      p_timezone: options.timezone ?? 'Europe/Lisbon',
    });
    return Array.isArray(rows) ? rows[0]! : (rows as unknown as { id: string });
  },

  async settings(organisationId: string) {
    const rows = await backend().select<Record<string, unknown>>('public.organisation_settings', {
      filters: { organisation_id: organisationId },
    });
    return rows[0] ?? null;
  },

  async updateSettings(organisationId: string, values: Record<string, unknown>) {
    // organisation_settings is keyed by organisation_id, not id.
    const current = await this.settings(organisationId);
    if (!current) throw new AppError('not_found', 'Definições não encontradas.');
    return backend().update('public.organisation_settings', organisationId, values);
  },

  async members(organisationId: string) {
    return backend().select<{
      id: string;
      user_id: string;
      role: string;
      status: string;
      job_title: string | null;
      joined_at: string | null;
    }>('public.organisation_memberships', { filters: { organisation_id: organisationId } });
  },

  async profiles(userIds: string[]) {
    if (userIds.length === 0) return [];
    return backend().select<{ id: string; display_name: string; technical_id: string; avatar_url: string | null }>(
      'public.profiles',
      { filters: { id: userIds } },
    );
  },

  async invite(organisationId: string, email: string, role: string, jobTitle?: string) {
    const rows = await backend().rpc<Array<{ invitation_id: string; token: string }>>('public.invite_member', {
      p_organisation_id: organisationId,
      p_email: email,
      p_role: role,
      p_job_title: jobTitle ?? null,
      p_department_id: null,
      p_team_id: null,
    });
    return Array.isArray(rows) ? rows[0]! : (rows as unknown as { invitation_id: string; token: string });
  },

  async acceptInvitation(token: string) {
    return backend().rpc('public.accept_invitation', { p_token: token });
  },

  async changeRole(membershipId: string, newRole: string, reason: string) {
    return backend().rpc('public.change_member_role', {
      p_membership_id: membershipId,
      p_new_role: newRole,
      p_reason: reason,
    });
  },

  async departments(organisationId: string) {
    return backend().select<{ id: string; name: string; code: string | null }>('public.departments', {
      filters: { organisation_id: organisationId },
      order: { column: 'name', ascending: true },
    });
  },

  async teams(organisationId: string) {
    return backend().select<{ id: string; name: string; department_id: string | null }>('public.teams', {
      filters: { organisation_id: organisationId },
      order: { column: 'name', ascending: true },
    });
  },
};

// ---------------------------------------------------------------------------
// Analytics, audit, portability
// ---------------------------------------------------------------------------

export const analytics = {
  async kpis(organisationId: string, from?: string, to?: string): Promise<PilotKpi[]> {
    return backend().rpc<PilotKpi[]>('app.pilot_kpis', {
      p_organisation_id: organisationId,
      p_from: from ?? null,
      p_to: to ?? null,
      p_department_id: null,
      p_team_id: null,
    });
  },

  async pilotGroups(organisationId: string) {
    return backend().select<{ id: string; name: string; kind: string }>('public.pilot_groups', {
      filters: { organisation_id: organisationId },
    });
  },
};

export const audit = {
  async list(organisationId: string, limit = 100): Promise<AuditLogEntry[]> {
    return backend().select<AuditLogEntry>('public.audit_logs', {
      filters: { organisation_id: organisationId },
      order: { column: 'created_at', ascending: false },
      limit,
    });
  },
};

export const portability = {
  async requestExport(organisationId: string, scope: string, format: string, sections: string[]) {
    const rows = await backend().rpc<Array<{ id: string; payload: ProfessionalExport }>>('public.request_export', {
      p_organisation_id: organisationId,
      p_scope: scope,
      p_format: format,
      p_sections: sections,
    });
    return Array.isArray(rows) ? rows[0]! : (rows as unknown as { id: string; payload: ProfessionalExport });
  },

  async shareLinks(): Promise<ShareLink[]> {
    return backend().select<ShareLink>('public.share_links', {
      order: { column: 'created_at', ascending: false },
    });
  },

  async createShareLink(input: {
    organisationId: string;
    label: string;
    sections: string[];
    daysValid: number;
    neutralMode: boolean;
    maxViews?: number | null;
  }) {
    const rows = await backend().rpc<Array<{ share_link_id: string; token: string; expires_at: string }>>(
      'public.create_share_link',
      {
        p_organisation_id: input.organisationId,
        p_label: input.label,
        p_sections: input.sections,
        p_days_valid: input.daysValid,
        p_neutral: input.neutralMode,
        p_max_views: input.maxViews ?? null,
      },
    );
    return Array.isArray(rows) ? rows[0]! : (rows as unknown as { share_link_id: string; token: string });
  },

  async revokeShareLink(shareLinkId: string) {
    return backend().rpc('public.revoke_share_link', { p_share_link_id: shareLinkId });
  },

  async resolveShareLink(token: string): Promise<ProfessionalExport> {
    return backend().rpc<ProfessionalExport>('public.resolve_share_link', { p_token: token });
  },

  async shareLinkAccesses(shareLinkId: string) {
    return backend().select<{ id: string; accessed_at: string }>('public.share_link_accesses', {
      filters: { share_link_id: shareLinkId },
      order: { column: 'accessed_at', ascending: false },
    });
  },
};

export const profiles = {
  async update(userId: string, values: Record<string, unknown>) {
    return backend().update('public.profiles', userId, values);
  },

  async completeOnboarding(input: {
    displayName: string;
    headline?: string | null;
    locale: string;
    timezone: string;
  }) {
    return backend().rpc('public.complete_onboarding', {
      p_display_name: input.displayName,
      p_headline: input.headline ?? null,
      p_locale: input.locale,
      p_timezone: input.timezone,
      p_accept_terms: true,
      p_accept_privacy: true,
    });
  },
};
