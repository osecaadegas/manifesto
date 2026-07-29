/** Platform administration dashboard. */
import { type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, Users, HardDrive, ShieldAlert } from 'lucide-react';
import { Card, CardHeader, EmptyState, LoadingState, PageHeader, Stat } from '@manifesto/ui';
import { useI18n } from '../i18n';
import { dashboards } from '../services';

export default function PlatformAdmin(): ReactNode {
  const { t } = useI18n();
  const query = useQuery({ queryKey: ['dashboard', 'platform'], queryFn: () => dashboards.platform() });

  if (query.isLoading) return <LoadingState rows={6} />;
  const data = query.data;
  if (!data) return <EmptyState title={t('common.noResults')} />;

  return (
    <>
      <PageHeader title={t('nav.platform')} description="Estado da plataforma e indicadores do piloto." />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Organizações" value={data.organisations?.total ?? 0} icon={<Building2 className="size-4" />} />
        <Stat label="Utilizadores ativos" value={data.active_users} icon={<Users className="size-4" />} />
        <Stat label="Armazenamento" value={`${((data.storage_bytes ?? 0) / 1024 / 1024).toFixed(1)} MB`} icon={<HardDrive className="size-4" />} />
        <Stat label="Impersonações (30d)" value={data.impersonation_sessions_30d} icon={<ShieldAlert className="size-4" />} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Atividade" />
          <dl className="divide-y divide-[rgb(var(--border-subtle))]">
            {[
              ['Tarefas', data.tasks_total],
              ['Validações', data.validations_total],
              ['Disputas', data.disputes_total],
              ['Casos em Não-Decisão', data.non_decision_total],
              ['Entregas de notificação falhadas', data.failed_notification_deliveries],
            ].map(([label, value]) => (
              <div key={String(label)} className="flex items-center justify-between px-5 py-2.5">
                <dt className="text-sm">{label}</dt>
                <dd className="text-sm font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card>
          <CardHeader title="Eventos de segurança (7 dias)" />
          {Object.keys(data.security_events_7d ?? {}).length === 0 ? (
            <EmptyState title={t('common.noResults')} />
          ) : (
            <dl className="divide-y divide-[rgb(var(--border-subtle))]">
              {Object.entries(data.security_events_7d).map(([kind, count]) => (
                <div key={kind} className="flex items-center justify-between px-5 py-2.5">
                  <dt className="font-mono text-xs">{kind}</dt>
                  <dd className="text-sm font-semibold tabular-nums">{count}</dd>
                </div>
              ))}
            </dl>
          )}
        </Card>
      </div>
    </>
  );
}
