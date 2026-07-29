import { useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Scale, Plus } from 'lucide-react';
import { Badge, Button, Card, DataTable, EmptyState, ErrorState, LoadingState, PageHeader } from '@manifesto/ui';
import { useI18n, formatDate, type TranslationKey } from '../../i18n';
import { useSession } from '../../app/session';
import { disputes as disputeService } from '../../services';
import { OpenDisputeDialog } from '../../components/OpenDisputeDialog';

export default function DisputeList(): ReactNode {
  const { t, locale } = useI18n();
  const session = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const organisationId = session.activeOrganisationId!;

  // Deep link from a validation: /disputes?contest=validation:<id>
  const contest = params.get('contest');
  const [contestValidationId] = contest?.startsWith('validation:') ? [contest.slice('validation:'.length)] : [undefined];
  const [open, setOpen] = useState(Boolean(contestValidationId));

  const query = useQuery({
    queryKey: ['disputes', organisationId],
    queryFn: () => disputeService.list(organisationId),
  });

  return (
    <>
      <PageHeader
        title={t('dispute.title')}
        description="Qualquer decisão pode ser contestada e revertida quando estiver errada."
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>{t('dispute.open')}</Button>}
      />

      <Card>
        {query.isLoading ? <LoadingState rows={5} /> : query.isError ? (
          <ErrorState message={(query.error as Error).message} onRetry={() => void query.refetch()} />
        ) : (
          <DataTable
            rows={query.data ?? []}
            getRowKey={(row) => row.id}
            onRowClick={(row) => navigate(`/disputes/${row.id}`)}
            caption={t('dispute.title')}
            emptyState={<EmptyState icon={<Scale className="size-8" />} title={t('dispute.noDisputes')} />}
            columns={[
              { key: 'ref', header: t('task.reference'), width: '7rem', hideOnMobile: true,
                render: (row) => <span className="font-mono text-xs text-muted">{row.reference}</span> },
              { key: 'subject', header: t('dispute.subject'), render: (row) => <span className="font-medium">{row.subject}</span> },
              { key: 'status', header: t('common.details'),
                render: (row) => (
                  <Badge tone={row.status === 'resolved' ? 'success' : row.status === 'non_decision' ? 'caution' : 'warning'}>
                    {t(`dispute.status.${row.status}` as TranslationKey)}
                  </Badge>
                ) },
              { key: 'created', header: t('audit.timestamp'), align: 'right', hideOnMobile: true,
                render: (row) => <span className="text-sm text-muted">{formatDate(row.created_at, locale)}</span> },
            ]}
          />
        )}
      </Card>

      <OpenDisputeDialog open={open} onClose={() => setOpen(false)} contestedValidationId={contestValidationId} />
    </>
  );
}
