/**
 * Overview: the role-specific dashboard.
 *
 * Every figure on this page comes from a database read model. There is no
 * static content and no placeholder: an empty section says so explicitly.
 */
import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import * as Icons from 'lucide-react';
import type { ConfidenceLevel, TaskStatus } from '@manifesto/types';
import { reliabilityPercent, taskStatusTone, workloadTone } from '@manifesto/domain';
import { Badge, Card, CardHeader, EmptyState, ErrorState, LoadingState, PageHeader, ProgressBar, Stat } from '@manifesto/ui';
import { useI18n, formatRelative, type TranslationKey } from '../i18n';
import { useSession } from '../app/session';
import { dashboards } from '../services';
import { TierBadge } from '../components/TierBadge';
import { ConfidenceBadge } from '../components/ConfidenceBadge';

export default function Overview(): ReactNode {
  const { t } = useI18n();
  const session = useSession();
  const organisationId = session.activeOrganisationId!;

  return (
    <>
      <PageHeader
        title={t('dashboard.welcome', { name: session.context?.profile.display_name.split(' ')[0] ?? '' })}
        description={t('auth.signInSubtitle')}
      />

      <div className="space-y-6">
        <ProfessionalSection organisationId={organisationId} />
        {session.can('validation.review') && <ManagerSection organisationId={organisationId} />}
        {session.can('dispute.review_independently') && <AuditorSection organisationId={organisationId} />}
        {session.can('organisation.view_analytics') && <OrganisationSection organisationId={organisationId} />}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Professional
// ---------------------------------------------------------------------------

function ProfessionalSection({ organisationId }: { organisationId: string }): ReactNode {
  const { t, locale } = useI18n();
  const query = useQuery({
    queryKey: ['dashboard', 'professional', organisationId],
    queryFn: () => dashboards.professional(organisationId),
  });

  if (query.isLoading) return <Card><LoadingState rows={4} /></Card>;
  if (query.isError) {
    return (
      <Card>
        <ErrorState message={(query.error as Error).message} onRetry={() => void query.refetch()} />
      </Card>
    );
  }

  const data = query.data!;
  const workload = data.workload;

  return (
    <section aria-labelledby="my-work">
      <h2 id="my-work" className="sr-only">
        {t('task.myTasks')}
      </h2>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="surface-card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">{t('tier.current')}</p>
          <div className="mt-2 flex items-center gap-2">
            {data.tier ? (
              <TierBadge tier={data.tier.tier} sublevel={data.tier.sublevel} size="lg" />
            ) : (
              <span className="text-sm text-muted">{t('common.none')}</span>
            )}
          </div>
          {data.tier?.is_provisional && (
            <p className="mt-1.5 text-xs text-muted">{t('tier.provisionalHint')}</p>
          )}
        </div>

        <div className="surface-card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">{t('reliability.title')}</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums">
            {data.reliability ? `${reliabilityPercent(Number(data.reliability.score))}%` : '—'}
          </p>
          {data.reliability?.is_provisional ? (
            <p className="mt-1 text-xs text-muted">{t('reliability.provisional')}</p>
          ) : (
            <Link to="/tier" className="mt-1 inline-block text-xs text-accent hover:underline">
              {t('common.explanation')}
            </Link>
          )}
        </div>

        <div className="surface-card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">{t('workload.title')}</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums">
            {Math.round(Number(workload.total_hours))}
            <span className="text-sm font-normal text-muted"> / {Math.round(Number(workload.block_hours))}h</span>
          </p>
          <ProgressBar
            className="mt-2"
            value={Number(workload.percent_of_block)}
            tone={workloadTone(workload.level)}
          />
        </div>

        <Stat label={t('dashboard.activeTasks')} value={data.active_tasks.length} />
      </div>

      {/* Protective notices come first: the user must not miss them. */}
      {data.non_decision_cases.length > 0 && (
        <div className="mt-4 rounded-xl border border-purple-200 bg-purple-50 p-4 dark:border-purple-900 dark:bg-purple-950/40">
          <div className="flex gap-3">
            <Icons.ShieldQuestion className="mt-0.5 size-5 shrink-0 text-purple-600 dark:text-purple-400" />
            <div>
              <p className="text-sm font-semibold text-purple-900 dark:text-purple-200">
                {t('nonDecision.title')}
              </p>
              <p className="mt-0.5 text-sm text-purple-800 dark:text-purple-300">{t('nonDecision.noPenalty')}</p>
              <ul className="mt-2 space-y-1">
                {data.non_decision_cases.map((ndCase) => (
                  <li key={ndCase.id} className="text-sm text-purple-800 dark:text-purple-300">
                    · {ndCase.explanation}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {workload.level !== 'info' && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/40">
          <div className="flex gap-3">
            <Icons.AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                {t(`workload.level.${workload.level}` as TranslationKey)}
              </p>
              <p className="mt-0.5 text-sm text-amber-800 dark:text-amber-300">
                {Math.round(Number(workload.total_hours))} h {t('common.of')}{' '}
                {Math.round(Number(workload.block_hours))} h. {t('workload.thresholdsHint')}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={t('dashboard.activeTasks')}
            action={
              <Link to="/tasks" className="text-sm text-accent hover:underline">
                {t('common.view')}
              </Link>
            }
          />
          {data.active_tasks.length === 0 ? (
            <EmptyState
              icon={<Icons.ClipboardCheck className="size-8" />}
              title={t('task.noTasks')}
              description={t('task.noTasksHint')}
            />
          ) : (
            <ul className="divide-y divide-[rgb(var(--border-subtle))]">
              {data.active_tasks.slice(0, 6).map((task) => (
                <li key={task.id}>
                  <Link to={`/tasks/${task.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-surface-sunken">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{task.title}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <Badge tone={taskStatusTone(task.status as TaskStatus)}>
                          {t(`status.${task.status}` as TranslationKey)}
                        </Badge>
                        {task.due_at && (
                          <span className={'text-xs ' + (task.is_overdue ? 'font-medium text-rose-600' : 'text-muted')}>
                            {task.is_overdue ? t('task.overdue') : formatRelative(task.due_at, locale)}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-muted">{task.progress_percent}%</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title={t('dashboard.recentValidations')} />
          {data.recent_validations.length === 0 ? (
            <EmptyState icon={<Icons.CheckCheck className="size-8" />} title={t('common.noResults')} />
          ) : (
            <ul className="divide-y divide-[rgb(var(--border-subtle))]">
              {data.recent_validations.map((validation, index) => (
                <li key={index} className="px-5 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-medium">{validation.task_title}</p>
                    <Badge
                      tone={
                        validation.decision === 'approve' || validation.decision === 'approve_with_observations'
                          ? 'success'
                          : validation.decision === 'reject'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      {t(`validation.${validation.decision}` as TranslationKey)}
                    </Badge>
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-muted">{validation.explanation}</p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <ConfidenceBadge level={validation.confidence as ConfidenceLevel} />
                    <span className="text-xs text-muted">{formatRelative(validation.decided_at, locale)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Manager
// ---------------------------------------------------------------------------

function ManagerSection({ organisationId }: { organisationId: string }): ReactNode {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: ['dashboard', 'manager', organisationId],
    queryFn: () => dashboards.manager(organisationId),
  });

  if (query.isLoading) return <Card><LoadingState rows={3} /></Card>;
  if (query.isError) return null;

  const data = query.data!;

  return (
    <section aria-labelledby="manager-section">
      <h2 id="manager-section" className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">
        {t('nav.validations')}
      </h2>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t('dashboard.pendingValidations')} value={data.pending_validations.length} />
        <Stat label={t('dashboard.tasksAtRisk')} value={data.tasks_at_risk.length} />
        <Stat label={t('dashboard.openDisputes')} value={data.open_disputes} />
        <Stat
          label={t('dashboard.deadlineAccuracy')}
          value={`${Math.round(Number(data.my_deadline_accuracy))}%`}
          hint={t('dashboard.overturnedDecisions') + `: ${data.overturned_decisions}`}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={t('validation.pending')}
            action={
              <Link to="/validations" className="text-sm text-accent hover:underline">
                {t('common.view')}
              </Link>
            }
          />
          {data.pending_validations.length === 0 ? (
            <EmptyState icon={<Icons.Inbox className="size-8" />} title={t('validation.noPending')} />
          ) : (
            <ul className="divide-y divide-[rgb(var(--border-subtle))]">
              {data.pending_validations.slice(0, 5).map((item) => (
                <li key={item.submission_id}>
                  <Link
                    to={`/tasks/${item.task_id}`}
                    className="flex items-start gap-3 px-5 py-3 hover:bg-surface-sunken"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{item.task_title}</p>
                      <p className="mt-0.5 text-xs text-muted">
                        {t('validation.submittedBy')} {item.submitted_by} ·{' '}
                        {t('validation.waitingFor')} {Math.round(Number(item.waiting_hours))}h
                      </p>
                    </div>
                    <ConfidenceBadge level={item.confidence} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title={t('dashboard.teamWorkload')} />
          {data.team_workload.length === 0 ? (
            <EmptyState icon={<Icons.Users className="size-8" />} title={t('common.noResults')} />
          ) : (
            <ul className="divide-y divide-[rgb(var(--border-subtle))]">
              {data.team_workload.slice(0, 6).map((member) => (
                <li key={member.user_id} className="px-5 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-medium">{member.display_name}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted">
                      {Math.round(Number(member.total_hours))}h
                    </span>
                  </div>
                  <ProgressBar
                    className="mt-1.5"
                    value={Number(member.percent_of_block)}
                    tone={workloadTone(member.level)}
                  />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Auditor
// ---------------------------------------------------------------------------

function AuditorSection({ organisationId }: { organisationId: string }): ReactNode {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: ['dashboard', 'auditor', organisationId],
    queryFn: () => dashboards.auditor(organisationId),
  });

  if (query.isLoading || query.isError) return null;
  const data = query.data!;

  return (
    <section aria-labelledby="auditor-section">
      <h2 id="auditor-section" className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">
        {t('nav.reviewQueue')}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t('dashboard.awaitingSecondReview')} value={data.awaiting_second_review.length} />
        <Stat label={t('nonDecision.title')} value={data.non_decision_cases.length} />
        <Stat label={t('dispute.title')} value={data.open_appeals.length} />
        <Stat label={t('dashboard.evidenceConflicts')} value={data.evidence_conflicts.length} />
      </div>
      {(data.awaiting_second_review.length > 0 || data.open_appeals.length > 0) && (
        <Link
          to="/review-queue"
          className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
        >
          {t('nav.reviewQueue')} <Icons.ArrowRight className="size-4" />
        </Link>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Organisation
// ---------------------------------------------------------------------------

function OrganisationSection({ organisationId }: { organisationId: string }): ReactNode {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: ['dashboard', 'organisation', organisationId],
    queryFn: () => dashboards.organisation(organisationId),
  });

  if (query.isLoading || query.isError) return null;
  const data = query.data!;
  const kpis = data.kpis ?? {};

  return (
    <section aria-labelledby="organisation-section">
      <h2 id="organisation-section" className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">
        {t('organisation.title')}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t('organisation.members')} value={data.members?.total ?? 0} />
        <Stat
          label={t('dashboard.completionRate')}
          value={`${Math.round(Number(kpis.task_completion_rate?.value ?? 0))}%`}
        />
        <Stat
          label={t('dashboard.overturnedDecisions')}
          value={data.reversed_decisions}
          hint="Decisões corrigidas por revisão humana"
        />
        <Stat
          label={t('dashboard.workloadRisk')}
          value={(data.workload_risk?.critical ?? 0) + (data.workload_risk?.blocking ?? 0)}
          hint={`${data.workload_risk?.warning ?? 0} em aviso`}
        />
      </div>
      <Link
        to="/analytics"
        className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
      >
        {t('analytics.title')} <Icons.ArrowRight className="size-4" />
      </Link>
    </section>
  );
}
