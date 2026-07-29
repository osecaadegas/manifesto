/**
 * Auditor review queue: second reviews, Non-Decision cases and appeals.
 */
import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ShieldQuestion, Scale, CheckCheck, AlertTriangle } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState, LoadingState, PageHeader, Stat } from '@manifesto/ui';
import { useI18n, formatDateTime, formatRelative, type TranslationKey } from '../i18n';
import { useSession } from '../app/session';
import { dashboards } from '../services';
import { ConfidenceBadge } from '../components/ConfidenceBadge';
import { SecondReviewDialog } from '../components/SecondReviewDialog';
import { useState } from 'react';

export default function ReviewQueue(): ReactNode {
  const { t, locale } = useI18n();
  const session = useSession();
  const organisationId = session.activeOrganisationId!;
  const [reviewing, setReviewing] = useState<{ id: string; title: string } | null>(null);

  const query = useQuery({
    queryKey: ['dashboard', 'auditor', organisationId],
    queryFn: () => dashboards.auditor(organisationId),
  });

  if (query.isLoading) return <LoadingState rows={6} />;
  const data = query.data;
  if (!data) return <EmptyState title={t('common.noResults')} />;

  return (
    <>
      <PageHeader title={t('nav.reviewQueue')} description="Revisão independente de decisões de alto impacto." />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t('dashboard.awaitingSecondReview')} value={data.awaiting_second_review.length} icon={<CheckCheck className="size-4" />} />
        <Stat label={t('nonDecision.title')} value={data.non_decision_cases.length} icon={<ShieldQuestion className="size-4" />} />
        <Stat label={t('dispute.title')} value={data.open_appeals.length} icon={<Scale className="size-4" />} />
        <Stat label={t('dashboard.evidenceConflicts')} value={data.evidence_conflicts.length} icon={<AlertTriangle className="size-4" />} />
      </div>

      <div className="mt-4 space-y-4">
        <Card>
          <CardHeader title={t('validation.awaitingSecondReview')} description={t('validation.highImpactHint')} />
          {data.awaiting_second_review.length === 0 ? (
            <EmptyState title={t('dashboard.nothingPending')} />
          ) : (
            <ul className="divide-y divide-[rgb(var(--border-subtle))]">
              {data.awaiting_second_review.map((item) => (
                <li key={item.validation_id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{item.task_title}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {t('validation.reviewedBy')} {item.reviewer} · {t(`validation.${item.decision}` as TranslationKey)} · {formatRelative(item.created_at, locale)}
                    </p>
                  </div>
                  <ConfidenceBadge level={item.confidence} />
                  <button type="button" onClick={() => setReviewing({ id: item.validation_id, title: item.task_title })}
                    className="text-sm font-medium text-accent hover:underline">
                    {t('validation.secondReview')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title={t('nonDecision.title')} description={t('nonDecision.subtitle')} />
          {data.non_decision_cases.length === 0 ? (
            <EmptyState title={t('nonDecision.noCases')} />
          ) : (
            <ul className="divide-y divide-[rgb(var(--border-subtle))]">
              {data.non_decision_cases.map((ndCase) => (
                <li key={ndCase.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="caution">{t(`nonDecision.${ndCase.reason}` as TranslationKey)}</Badge>
                    {ndCase.assigned_to_me && <Badge tone="info">{t('nonDecision.assignedReviewer')}</Badge>}
                    <span className="ml-auto text-xs text-muted">{formatDateTime(ndCase.opened_at, locale)}</span>
                  </div>
                  <p className="mt-1.5 text-sm">{ndCase.explanation}</p>
                  {ndCase.subject && <p className="mt-0.5 text-xs text-muted">{ndCase.subject}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title={t('dispute.title')} />
          {data.open_appeals.length === 0 ? (
            <EmptyState title={t('dispute.noDisputes')} />
          ) : (
            <ul className="divide-y divide-[rgb(var(--border-subtle))]">
              {data.open_appeals.map((appeal) => (
                <li key={appeal.id}>
                  <Link to={`/disputes/${appeal.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 hover:bg-surface-sunken">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{appeal.subject}</p>
                      <p className="mt-0.5 text-xs text-muted">
                        {appeal.reference} · {t('dispute.claimant')}: {appeal.claimant} · {appeal.days_open} {t('common.days')}
                      </p>
                    </div>
                    <Badge tone={appeal.assigned_to_me ? 'info' : 'neutral'}>
                      {t(`dispute.status.${appeal.status}` as TranslationKey)}
                    </Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {reviewing && (
        <SecondReviewDialog
          open
          onClose={() => setReviewing(null)}
          validationId={reviewing.id}
          taskTitle={reviewing.title}
          onReviewed={() => void query.refetch()}
        />
      )}
    </>
  );
}
