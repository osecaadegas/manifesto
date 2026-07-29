/** Manager view of the team: workload, tiers and skill gaps. */
import { type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { workloadTone } from '@manifesto/domain';
import { Badge, Card, CardHeader, EmptyState, LoadingState, PageHeader, ProgressBar } from '@manifesto/ui';
import { useI18n } from '../i18n';
import { useSession } from '../app/session';
import { dashboards } from '../services';

export default function Team(): ReactNode {
  const { t } = useI18n();
  const session = useSession();
  const organisationId = session.activeOrganisationId!;

  const query = useQuery({
    queryKey: ['dashboard', 'manager', organisationId],
    queryFn: () => dashboards.manager(organisationId),
  });

  if (query.isLoading) return <LoadingState rows={6} />;
  const data = query.data;
  if (!data) return <EmptyState title={t('common.noResults')} />;

  return (
    <>
      <PageHeader title={t('nav.team')} description={t('dashboard.teamWorkload')} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t('dashboard.teamWorkload')} />
          {data.team_workload.length === 0 ? (
            <EmptyState icon={<Users className="size-8" />} title={t('common.noResults')} />
          ) : (
            <ul className="divide-y divide-[rgb(var(--border-subtle))]">
              {data.team_workload.map((member) => (
                <li key={member.user_id} className="px-5 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-medium">{member.display_name}</span>
                    <Badge tone={workloadTone(member.level)}>{Math.round(Number(member.total_hours))}h</Badge>
                  </div>
                  <ProgressBar className="mt-1.5" value={Number(member.percent_of_block)} tone={workloadTone(member.level)} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title={t('dashboard.tierDistribution')} />
            <div className="p-5">
              {Object.keys(data.tier_distribution ?? {}).length === 0 ? (
                <EmptyState title={t('common.noResults')} />
              ) : (
                <ul className="space-y-2">
                  {Object.entries(data.tier_distribution).map(([tierCode, count]) => (
                    <li key={tierCode} className="flex items-center gap-3">
                      <span className="w-6 text-sm font-semibold">{tierCode}</span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                        <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, (count / Math.max(...Object.values(data.tier_distribution))) * 100)}%` }} />
                      </div>
                      <span className="w-8 text-right text-sm tabular-nums text-muted">{count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title={t('dashboard.skillGaps')} description="Competências com pouca cobertura na equipa." />
            {data.skill_gaps.length === 0 ? (
              <EmptyState title={t('common.noResults')} />
            ) : (
              <ul className="divide-y divide-[rgb(var(--border-subtle))]">
                {data.skill_gaps.map((gap) => (
                  <li key={gap.skill} className="flex items-center justify-between gap-2 px-5 py-2.5">
                    <span className="truncate text-sm">{gap.skill}</span>
                    <Badge tone={gap.validated_people === 0 ? 'danger' : 'warning'}>
                      {gap.validated_people} {t('organisation.members').toLowerCase()}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {data.blocked_workers.length > 0 && (
            <Card>
              <CardHeader title={t('workload.assignmentBlocked')} />
              <ul className="divide-y divide-[rgb(var(--border-subtle))]">
                {data.blocked_workers.map((worker) => (
                  <li key={worker.user_id} className="px-5 py-3">
                    <p className="text-sm font-medium">{worker.display_name}</p>
                    <p className="mt-0.5 text-xs text-muted">{worker.message}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
