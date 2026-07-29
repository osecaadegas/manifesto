/**
 * Validation queue: every submission awaiting a decision, oldest first.
 */
import { type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Inbox } from 'lucide-react';
import { Badge, Card, DataTable, EmptyState, ErrorState, LoadingState, PageHeader } from '@manifesto/ui';
import { useI18n, type TranslationKey } from '../../i18n';
import { useSession } from '../../app/session';
import { dashboards } from '../../services';
import { ConfidenceBadge } from '../../components/ConfidenceBadge';

export default function ValidationQueue(): ReactNode {
  const { t } = useI18n();
  const session = useSession();
  const navigate = useNavigate();
  const organisationId = session.activeOrganisationId!;

  const query = useQuery({
    queryKey: ['dashboard', 'manager', organisationId],
    queryFn: () => dashboards.manager(organisationId),
  });

  if (query.isLoading) return <LoadingState rows={6} />;
  if (query.isError) return <ErrorState message={(query.error as Error).message} onRetry={() => void query.refetch()} />;

  const pending = query.data?.pending_validations ?? [];

  return (
    <>
      <PageHeader title={t('validation.pending')} description={`${pending.length} ${t('validation.pending').toLowerCase()}`} />
      <Card>
        <DataTable
          rows={pending}
          getRowKey={(row) => row.submission_id}
          onRowClick={(row) => navigate(`/tasks/${row.task_id}`)}
          caption={t('validation.pending')}
          emptyState={<EmptyState icon={<Inbox className="size-8" />} title={t('validation.noPending')} description={t('dashboard.nothingPending')} />}
          columns={[
            { key: 'ref', header: t('task.reference'), hideOnMobile: true, width: '7rem',
              render: (row) => <span className="font-mono text-xs text-muted">{row.task_reference}</span> },
            { key: 'title', header: t('task.taskTitle'), render: (row) => <span className="font-medium">{row.task_title}</span> },
            { key: 'by', header: t('validation.submittedBy'), hideOnMobile: true, render: (row) => row.submitted_by },
            { key: 'conf', header: t('confidence.label'), render: (row) => <ConfidenceBadge level={row.confidence} /> },
            { key: 'risk', header: t('task.riskLevel'), hideOnMobile: true,
              render: (row) => <Badge tone={row.risk_level === 'high' || row.risk_level === 'critical' ? 'warning' : 'neutral'}>{t(`risk.${row.risk_level}` as TranslationKey)}</Badge> },
            { key: 'wait', header: t('validation.waitingFor'), align: 'right',
              render: (row) => <span className="tabular-nums text-sm text-muted">{Math.round(Number(row.waiting_hours))}h</span> },
          ]}
        />
      </Card>
    </>
  );
}
