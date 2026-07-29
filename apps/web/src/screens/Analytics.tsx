/** Pilot analytics for the 12-18 month validation model, with CSV export. */
import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart, Bar, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, LineChart } from 'lucide-react';
import { Button, Card, CardHeader, EmptyState, Input, LoadingState, PageHeader, Stat } from '@manifesto/ui';
import { useI18n } from '../i18n';
import { useSession } from '../app/session';
import { analytics as analyticsService, dashboards } from '../services';

export default function Analytics(): ReactNode {
  const { t } = useI18n();
  const session = useSession();
  const organisationId = session.activeOrganisationId!;

  const today = new Date().toISOString().slice(0, 10);
  const ninetyDaysAgo = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const [from, setFrom] = useState(ninetyDaysAgo);
  const [to, setTo] = useState(today);

  const kpiQuery = useQuery({
    queryKey: ['analytics', organisationId, from, to],
    queryFn: () => analyticsService.kpis(organisationId, from, to),
  });

  const orgQuery = useQuery({
    queryKey: ['dashboard', 'organisation', organisationId],
    queryFn: () => dashboards.organisation(organisationId),
  });

  const exportCsv = (): void => {
    const rows = kpiQuery.data ?? [];
    const header = 'metric_key,metric_value,unit,sample_size,description\n';
    const body = rows
      .map((row) => [row.metric_key, row.metric_value, row.unit, row.sample_size ?? '', `"${row.description.replace(/"/g, '""')}"`].join(','))
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `manifesto-kpis-${from}-${to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const kpis = kpiQuery.data ?? [];
  const headline = ['task_completion_rate', 'time_to_validate_hours', 'dispute_rate', 'high_confidence_decision_rate'];

  const confidenceData = Object.entries(orgQuery.data?.confidence_distribution ?? {}).map(([level, count]) => ({
    name: t(`confidence.${level}` as 'confidence.verified'),
    value: count,
  }));

  return (
    <>
      <PageHeader
        title={t('analytics.title')}
        description={t('analytics.subtitle')}
        actions={<Button variant="secondary" icon={<Download className="size-4" />} onClick={exportCsv} disabled={kpis.length === 0}>{t('analytics.exportCsv')}</Button>}
      />

      <Card className="mb-4 p-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="mb-1 block text-xs text-muted">{t('analytics.period')}</span>
            <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="w-auto" />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs text-muted">&nbsp;</span>
            <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="w-auto" />
          </label>
        </div>
      </Card>

      {kpiQuery.isLoading ? (
        <LoadingState rows={6} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {headline.map((key) => {
              const kpi = kpis.find((k) => k.metric_key === key);
              if (!kpi) return null;
              return (
                <Stat
                  key={key}
                  label={kpi.description}
                  value={`${Math.round(Number(kpi.metric_value) * 10) / 10}${kpi.unit === '%' ? '%' : ''}`}
                  hint={kpi.unit !== '%' ? kpi.unit : undefined}
                />
              );
            })}
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title="Distribuição de confiança da evidência" />
              <div className="p-5">
                {confidenceData.length === 0 ? (
                  <EmptyState icon={<LineChart className="size-8" />} title={t('common.noResults')} />
                ) : (
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={confidenceData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--border-subtle))" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="rgb(var(--text-muted))" />
                      <YAxis tick={{ fontSize: 11 }} stroke="rgb(var(--text-muted))" allowDecimals={false} />
                      <Tooltip
                        contentStyle={{
                          background: 'rgb(var(--surface-raised))',
                          border: '1px solid rgb(var(--border-subtle))',
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                      />
                      <Bar dataKey="value" fill="rgb(var(--accent))" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>

            <Card>
              <CardHeader title={t('analytics.title')} description="Todos os indicadores do período." />
              <ul className="max-h-80 divide-y divide-[rgb(var(--border-subtle))] overflow-y-auto">
                {kpis.map((kpi) => (
                  <li key={kpi.metric_key} className="flex items-start justify-between gap-3 px-5 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm">{kpi.description}</p>
                      <p className="font-mono text-xs text-muted">{kpi.metric_key}</p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">
                      {Math.round(Number(kpi.metric_value) * 10) / 10}
                      <span className="ml-1 text-xs font-normal text-muted">{kpi.unit}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
