/**
 * Task detail: the screen where Workflow 1 actually happens.
 *
 * Depending on the role and the task state it offers exactly one main action
 * (accept, progress, submit, review), so nobody has to work out what to do.
 */
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Icons from 'lucide-react';
import type { ConfidenceLevel, EvidenceKind, TaskStatus } from '@manifesto/types';
import { isOverdue, taskStatusTone, toAppError } from '@manifesto/domain';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  ProgressBar,
  Timeline,
  useToast,
} from '@manifesto/ui';
import { useI18n, formatDate, formatDateTime, formatRelative, type TranslationKey } from '../../i18n';
import { useSession } from '../../app/session';
import { evidence as evidenceService, tasks as taskService, validations as validationService } from '../../services';
import { ConfidenceBadge } from '../../components/ConfidenceBadge';
import { EvidenceUploader } from '../../components/EvidenceUploader';
import { SubmitTaskDialog } from '../../components/SubmitTaskDialog';
import { ReviewDialog } from '../../components/ReviewDialog';
import { AssignDialog } from '../../components/AssignDialog';
import { ConfidenceBreakdownPanel } from '../../components/ConfidenceBreakdownPanel';

export default function TaskDetail(): ReactNode {
  const { taskId = '' } = useParams();
  const { t, locale } = useI18n();
  const toast = useToast();
  const session = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [submitOpen, setSubmitOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);

  const canManage = session.can('task.update');

  const taskQuery = useQuery({
    queryKey: ['task', taskId, canManage],
    // Managers read the view that includes private notes.
    queryFn: () => (canManage ? taskService.getForManagement(taskId) : taskService.get(taskId)),
  });

  const assignmentsQuery = useQuery({
    queryKey: ['task', taskId, 'assignments'],
    queryFn: () => taskService.assignments(taskId),
  });

  const evidenceQuery = useQuery({
    queryKey: ['task', taskId, 'evidence'],
    queryFn: () => evidenceService.listForTask(taskId),
  });

  const submissionsQuery = useQuery({
    queryKey: ['task', taskId, 'submissions'],
    queryFn: () => evidenceService.submissionsForTask(taskId),
  });

  const validationsQuery = useQuery({
    queryKey: ['task', taskId, 'validations'],
    queryFn: () => validationService.forTask(taskId),
  });

  const historyQuery = useQuery({
    queryKey: ['task', taskId, 'history'],
    queryFn: () => taskService.history(taskId),
  });

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['task', taskId] });
    void queryClient.invalidateQueries({ queryKey: ['tasks'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const acceptMutation = useMutation({
    mutationFn: () => taskService.accept(taskId),
    onSuccess: () => {
      toast.success(t('task.accept'));
      invalidate();
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  const progressMutation = useMutation({
    mutationFn: (progress: number) => taskService.updateProgress(taskId, progress),
    onSuccess: invalidate,
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  if (taskQuery.isLoading) return <LoadingState rows={6} />;
  if (taskQuery.isError) {
    return <ErrorState message={(taskQuery.error as Error).message} onRetry={() => void taskQuery.refetch()} />;
  }

  const task = taskQuery.data;
  if (!task) {
    return (
      <EmptyState
        icon={<Icons.FileQuestion className="size-8" />}
        title={t('common.noResults')}
        description="Esta tarefa não existe ou não tem acesso a ela."
        action={
          <Button variant="secondary" onClick={() => navigate('/tasks')}>
            {t('common.back')}
          </Button>
        }
      />
    );
  }

  const assignments = assignmentsQuery.data ?? [];
  const myAssignment = assignments.find((a) => a.user_id === session.user?.id);
  const currentSubmission = (submissionsQuery.data ?? []).find((s) => s.is_current);
  const evidenceItems = evidenceQuery.data ?? [];
  const validationList = validationsQuery.data ?? [];

  const canAccept = myAssignment && !myAssignment.accepted_at && task.status === 'assigned';
  const canWork = myAssignment && ['accepted', 'in_progress', 'blocked', 'correction_requested'].includes(task.status);
  const canSubmit = myAssignment && ['assigned', 'accepted', 'in_progress', 'blocked', 'correction_requested'].includes(task.status);
  const canReview =
    session.can('validation.review') &&
    currentSubmission !== undefined &&
    ['submitted', 'under_review'].includes(task.status) &&
    currentSubmission.submitted_by !== session.user?.id;

  return (
    <>
      <PageHeader
        title={task.title}
        description={task.description}
        breadcrumb={
          <Link to="/tasks" className="inline-flex items-center gap-1 text-sm text-muted hover:text-accent">
            <Icons.ChevronLeft className="size-4" />
            {t('task.tasks')}
          </Link>
        }
        actions={
          <>
            {canAccept && (
              <Button variant="primary" isLoading={acceptMutation.isPending} onClick={() => acceptMutation.mutate()}>
                {t('task.accept')}
              </Button>
            )}
            {canSubmit && !canAccept && (
              <Button variant="primary" icon={<Icons.Send className="size-4" />} onClick={() => setSubmitOpen(true)}>
                {t('task.submitWork')}
              </Button>
            )}
            {canReview && (
              <Button variant="primary" icon={<Icons.CheckCircle className="size-4" />} onClick={() => setReviewOpen(true)}>
                {t('validation.review')}
              </Button>
            )}
            {session.can('task.assign') && (
              <Button variant="secondary" icon={<Icons.UserPlus className="size-4" />} onClick={() => setAssignOpen(true)}>
                {assignments.length > 0 ? t('task.reassign') : t('task.assign')}
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {/* Non-Decision notice takes priority over everything else. */}
          {task.status === 'non_decision' && (
            <div className="rounded-xl border border-purple-200 bg-purple-50 p-4 dark:border-purple-900 dark:bg-purple-950/40">
              <div className="flex gap-3">
                <Icons.ShieldQuestion className="mt-0.5 size-5 shrink-0 text-purple-600 dark:text-purple-400" />
                <div>
                  <p className="text-sm font-semibold text-purple-900 dark:text-purple-200">
                    {t('nonDecision.title')}
                  </p>
                  <p className="mt-0.5 text-sm text-purple-800 dark:text-purple-300">{t('nonDecision.noPenalty')}</p>
                </div>
              </div>
            </div>
          )}

          {task.blocked_reason && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/40">
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">{t('task.blocked')}</p>
              <p className="mt-0.5 text-sm text-amber-800 dark:text-amber-300">{task.blocked_reason}</p>
            </div>
          )}

          <Card>
            <CardHeader title={t('common.details')} />
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 p-5 sm:grid-cols-3">
              <Detail label={t('task.reference')} value={<span className="font-mono text-xs">{task.reference}</span>} />
              <Detail
                label={t('common.details')}
                value={
                  <Badge tone={taskStatusTone(task.status as TaskStatus)}>
                    {t(`status.${task.status}` as TranslationKey)}
                  </Badge>
                }
              />
              <Detail
                label={t('task.priority')}
                value={<Badge tone={task.priority === 'urgent' ? 'danger' : 'neutral'}>{t(`priority.${task.priority}` as TranslationKey)}</Badge>}
              />
              <Detail
                label={t('task.riskLevel')}
                value={
                  <Badge tone={task.risk_level === 'critical' || task.risk_level === 'high' ? 'warning' : 'neutral'}>
                    {t(`risk.${task.risk_level}` as TranslationKey)}
                  </Badge>
                }
              />
              <Detail
                label={t('task.deadline')}
                value={
                  <span className={isOverdue(task) ? 'font-medium text-rose-600' : undefined}>
                    {formatDate(task.due_at, locale)}
                    {isOverdue(task) && ` · ${t('task.overdue')}`}
                  </span>
                }
              />
              <Detail
                label={t('task.estimatedEffort')}
                value={task.estimated_hours ? `${task.estimated_hours}h` : '—'}
              />
            </dl>

            {task.expected_result && (
              <div className="border-t border-subtle px-5 py-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{t('task.expectedResult')}</h3>
                <p className="mt-1.5 text-sm text-secondary">{task.expected_result}</p>
              </div>
            )}

            {task.instructions && (
              <div className="border-t border-subtle px-5 py-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{t('task.instructions')}</h3>
                <p className="mt-1.5 whitespace-pre-line text-sm text-secondary">{task.instructions}</p>
              </div>
            )}

            {/* Only rendered when the manager view supplied it. */}
            {task.manager_notes && (
              <div className="border-t border-subtle bg-surface-sunken px-5 py-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                  <Icons.Lock className="size-3" />
                  {t('task.managerNotes')}
                </h3>
                <p className="mt-1.5 whitespace-pre-line text-sm text-secondary">{task.manager_notes}</p>
                <p className="mt-1 text-xs italic text-muted">{t('task.managerNotesHint')}</p>
              </div>
            )}

            {task.evidence_requirements.length > 0 && (
              <div className="border-t border-subtle px-5 py-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{t('task.requiredEvidence')}</h3>
                <ul className="mt-2 space-y-1.5">
                  {task.evidence_requirements.map((requirement, index) => {
                    const provided = evidenceItems.some((item) => item.kind === requirement.kind);
                    return (
                      <li key={index} className="flex items-center gap-2 text-sm">
                        {provided ? (
                          <Icons.CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                        ) : (
                          <Icons.Circle className="size-4 shrink-0 text-muted" />
                        )}
                        <span className={provided ? 'text-secondary' : ''}>{requirement.label}</span>
                        {requirement.mandatory && (
                          <span className="text-xs text-muted">({t('common.required')})</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </Card>

          {canWork && (
            <Card>
              <CardHeader title={t('task.progress')} />
              <div className="p-5">
                <ProgressBar value={task.progress_percent} showValue label={t('task.progress')} />
                <div className="mt-3 flex flex-wrap gap-2">
                  {[25, 50, 75, 100].map((value) => (
                    <Button
                      key={value}
                      size="sm"
                      variant={task.progress_percent === value ? 'primary' : 'secondary'}
                      onClick={() => progressMutation.mutate(value)}
                      disabled={progressMutation.isPending}
                    >
                      {value}%
                    </Button>
                  ))}
                </div>
              </div>
            </Card>
          )}

          <Card>
            <CardHeader
              title={t('evidence.title')}
              description={
                currentSubmission ? `${t('confidence.label')}: ` : undefined
              }
              action={currentSubmission ? <ConfidenceBadge level={currentSubmission.confidence} /> : undefined}
            />
            {evidenceItems.length === 0 ? (
              <EmptyState icon={<Icons.Paperclip className="size-8" />} title={t('evidence.noEvidence')} />
            ) : (
              <ul className="divide-y divide-[rgb(var(--border-subtle))]">
                {evidenceItems.map((item) => (
                  <EvidenceRow key={item.id} item={item} />
                ))}
              </ul>
            )}

            {(myAssignment || session.can('evidence.upload')) && task.status !== 'validated' && (
              <div className="border-t border-subtle p-5">
                <EvidenceUploader taskId={taskId} onUploaded={invalidate} />
              </div>
            )}
          </Card>

          {currentSubmission && (
            <ConfidenceBreakdownPanel
              level={currentSubmission.confidence as ConfidenceLevel}
              breakdown={currentSubmission.confidence_breakdown}
            />
          )}

          {validationList.length > 0 && (
            <Card>
              <CardHeader title={t('validation.title')} />
              <ul className="divide-y divide-[rgb(var(--border-subtle))]">
                {validationList.map((validation) => (
                  <li key={validation.id} className="px-5 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        tone={
                          validation.decision.startsWith('approve')
                            ? 'success'
                            : validation.decision === 'reject'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {t(`validation.${validation.decision}` as TranslationKey)}
                      </Badge>
                      <ConfidenceBadge level={validation.confidence} />
                      {validation.is_high_impact && <Badge tone="caution">{t('validation.highImpact')}</Badge>}
                      {validation.reversed_at && <Badge tone="caution">{t('dashboard.overturnedDecisions')}</Badge>}
                      <span className="ml-auto text-xs text-muted">
                        {formatDateTime(validation.created_at, locale)}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-secondary">{validation.explanation}</p>

                    {validation.requires_second_reviewer && !validation.second_reviewed_at && (
                      <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                        <Icons.Clock className="size-3.5" />
                        {t('validation.awaitingSecondReview')} — {t('validation.highImpactHint')}
                      </p>
                    )}

                    {validation.second_reviewed_at && (
                      <p className="mt-2 text-xs text-muted">
                        {t('validation.secondReview')}:{' '}
                        {t(`validation.${validation.second_reviewer_decision}` as TranslationKey)} —{' '}
                        {validation.second_reviewer_explanation}
                      </p>
                    )}

                    {validation.evidence_ignored.length > 0 && (
                      <p className="mt-2 text-xs text-muted">
                        {t('validation.evidenceIgnored')}: {validation.evidence_ignored_reason}
                      </p>
                    )}

                    <Link
                      to={`/disputes?contest=validation:${validation.id}`}
                      className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                    >
                      <Icons.Scale className="size-3.5" />
                      {t('dispute.contest')}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title={t('task.assignees')} />
            {assignments.length === 0 ? (
              <EmptyState title={t('common.none')} />
            ) : (
              <ul className="divide-y divide-[rgb(var(--border-subtle))]">
                {assignments.map((assignment) => (
                  <li key={assignment.id} className="flex items-center gap-2 px-5 py-3">
                    <Icons.User className="size-4 text-muted" />
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {assignment.user_id === session.user?.id ? 'Você' : assignment.user_id.slice(0, 8)}
                    </span>
                    {assignment.accepted_at ? (
                      <Badge tone="success">{t('status.accepted')}</Badge>
                    ) : (
                      <Badge tone="neutral">{t('status.assigned')}</Badge>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title={t('task.statusHistory')} />
            <div className="p-5">
              {historyQuery.isLoading ? (
                <LoadingState rows={3} />
              ) : (
                <Timeline
                  entries={(historyQuery.data ?? []).map((entry) => ({
                    id: entry.id,
                    title: t(`status.${entry.new_status}` as TranslationKey),
                    description: entry.reason === 'deadline_changed' ? t('task.deadline') : undefined,
                    timestamp: entry.created_at,
                    tone: taskStatusTone(entry.new_status as TaskStatus),
                  }))}
                />
              )}
            </div>
          </Card>
        </div>
      </div>

      <SubmitTaskDialog
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
        taskId={taskId}
        evidenceCount={evidenceItems.length}
        requirements={task.evidence_requirements}
        onSubmitted={invalidate}
      />

      {currentSubmission && (
        <ReviewDialog
          open={reviewOpen}
          onClose={() => setReviewOpen(false)}
          submissionId={currentSubmission.id}
          taskTitle={task.title}
          riskLevel={task.risk_level}
          evidenceItems={evidenceItems}
          confidence={currentSubmission.confidence}
          onReviewed={invalidate}
        />
      )}

      <AssignDialog
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        taskId={taskId}
        estimatedHours={task.estimated_hours}
        onAssigned={invalidate}
      />
    </>
  );
}

function Detail({ label, value }: { label: string; value: ReactNode }): ReactNode {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-1 text-sm text-[rgb(var(--text-primary))]">{value}</dd>
    </div>
  );
}

function EvidenceRow({
  item,
}: {
  item: { id: string; kind: string; label: string; source_kind: string; current_version: number; is_locked: boolean; created_at: string };
}): ReactNode {
  const { t, locale } = useI18n();
  const [expanded, setExpanded] = useState(false);

  const versionsQuery = useQuery({
    queryKey: ['evidence', item.id, 'versions'],
    queryFn: () => evidenceService.versions(item.id),
    enabled: expanded,
  });

  return (
    <li className="px-5 py-3">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-start gap-3 text-left"
        aria-expanded={expanded}
      >
        <Icons.Paperclip className="mt-0.5 size-4 shrink-0 text-muted" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{item.label}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{t(`evidence.${item.kind as EvidenceKind}` as TranslationKey)}</Badge>
            <span className="text-xs text-muted">{t(`source.${item.source_kind}` as TranslationKey)}</span>
            {item.current_version > 1 && (
              <span className="text-xs text-muted">
                v{item.current_version} · {t('evidence.originalPreserved')}
              </span>
            )}
            {item.is_locked && (
              <span className="inline-flex items-center gap-1 text-xs text-muted">
                <Icons.Lock className="size-3" />
                {t('evidence.locked')}
              </span>
            )}
          </div>
        </div>
        <Icons.ChevronDown className={'size-4 shrink-0 text-muted transition-transform ' + (expanded ? 'rotate-180' : '')} />
      </button>

      {expanded && (
        <div className="mt-3 space-y-2 rounded-lg bg-surface-sunken p-3">
          {versionsQuery.isLoading ? (
            <LoadingState rows={2} />
          ) : (
            (versionsQuery.data ?? []).map((version) => (
              <div key={version.id} className="text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">
                    {t('evidence.version')} {version.version_number}
                  </span>
                  <span className="text-muted">{formatRelative(version.created_at, locale)}</span>
                </div>
                {version.content_text && <p className="mt-1 text-secondary">{version.content_text}</p>}
                {version.content_json && (
                  <pre className="mt-1 overflow-x-auto text-[11px] text-secondary">
                    {JSON.stringify(version.content_json, null, 2)}
                  </pre>
                )}
                {version.file_name && <p className="mt-1 text-secondary">{version.file_name}</p>}
                {version.file_hash && (
                  <p className="mt-0.5 truncate font-mono text-[10px] text-muted" title={version.file_hash}>
                    {t('evidence.hash')}: {version.file_hash.slice(0, 24)}…
                  </p>
                )}
                {version.replaced_reason && (
                  <p className="mt-1 italic text-muted">{version.replaced_reason}</p>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </li>
  );
}
