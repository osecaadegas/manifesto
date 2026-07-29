/**
 * Workload and anti-exhaustion.
 * Shows the person their own load against the organisation's thresholds,
 * which are always labelled as organisational, not legal, limits.
 */
import { type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Moon, Clock, CalendarDays } from 'lucide-react';
import { workloadTone } from '@manifesto/domain';
import { Badge, Card, CardHeader, EmptyState, LoadingState, PageHeader, ProgressBar, Stat } from '@manifesto/ui';
import { useI18n, formatDateTime, type TranslationKey } from '../i18n';
import { useSession } from '../app/session';
import { workload as workloadService } from '../services';

export default function Workload(): ReactNode {
  const { t, locale } = useI18n();
  const session = useSession();
  const organisationId = session.activeOrganisationId!;
  const userId = session.user!.id;

  const snapshotQuery = useQuery({
    queryKey: ['workload', organisationId, userId],
    queryFn: () => workloadService.snapshot(organisationId, userId),
  });

  const alertsQuery = useQuery({
    queryKey: ['workload', organisationId, userId, 'alerts'],
    queryFn: () => workloadService.alerts(organisationId, userId),
  });

  if (snapshotQuery.isLoading) return <LoadingState rows={5} />;
  const snapshot = snapshotQuery.data;
  if (!snapshot) return <EmptyState title={t('common.noResults')} />;

  return (
    <>
      <PageHeader title={t('workload.title')} description={t('workload.thisMonth')} />

      {snapshot.level !== 'info' && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/40">
          <div className="flex gap-3">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                {t(`workload.level.${snapshot.level}` as TranslationKey)}
              </p>
              <p className="mt-0.5 text-sm text-amber-800 dark:text-amber-300">
                Fale com o seu responsável. Estes limites existem para o proteger.
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t('workload.workedHours')} value={`${Math.round(Number(snapshot.worked_hours))}h`} icon={<Clock className="size-4" />} />
        <Stat label={t('workload.assignedHours')} value={`${Math.round(Number(snapshot.assigned_hours))}h`} />
        <Stat label={t('workload.nightWork')} value={`${Math.round(Number(snapshot.night_hours))}h`} icon={<Moon className="size-4" />} />
        <Stat label={t('workload.consecutiveDays')} value={snapshot.consecutive_workdays} icon={<CalendarDays className="size-4" />} />
      </div>

      <Card className="mt-4">
        <CardHeader title={t('workload.thisMonth')} action={<Badge tone={workloadTone(snapshot.level)}>{t(`workload.level.${snapshot.level}` as TranslationKey)}</Badge>} />
        <div className="p-5">
          <ProgressBar
            value={Number(snapshot.total_hours)}
            max={Number(snapshot.block_hours)}
            tone={workloadTone(snapshot.level)}
            label={`${Math.round(Number(snapshot.total_hours))}h / ${Math.round(Number(snapshot.block_hours))}h`}
          />
          <dl className="mt-4 grid grid-cols-3 gap-4 text-sm">
            <div>
              <dt className="text-xs text-muted">{t('workload.warningThreshold')}</dt>
              <dd className="tabular-nums">{Math.round(Number(snapshot.warning_hours))}h</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t('workload.criticalThreshold')}</dt>
              <dd className="tabular-nums">{Math.round(Number(snapshot.critical_hours))}h</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t('workload.blockThreshold')}</dt>
              <dd className="tabular-nums">{Math.round(Number(snapshot.block_hours))}h</dd>
            </div>
          </dl>
          {Number(snapshot.cross_org_hours) > 0 && (
            <p className="mt-3 text-sm text-muted">
              {t('workload.crossOrg')}: {Math.round(Number(snapshot.cross_org_hours))}h
            </p>
          )}
          <p className="mt-3 text-xs italic text-muted">{t('workload.thresholdsHint')}</p>
        </div>
      </Card>

      <Card className="mt-4">
        <CardHeader title={t('nav.workload')} />
        {(alertsQuery.data ?? []).length === 0 ? (
          <EmptyState title={t('workload.noAlerts')} />
        ) : (
          <ul className="divide-y divide-[rgb(var(--border-subtle))]">
            {(alertsQuery.data ?? []).map((alert) => (
              <li key={alert.id} className="px-5 py-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm">{alert.message}</p>
                  <Badge tone={workloadTone(alert.level)}>{t(`workload.level.${alert.level}` as TranslationKey)}</Badge>
                </div>
                <p className="mt-1 text-xs text-muted">{formatDateTime(alert.created_at, locale)}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
