/** Append-only audit trail. */
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ScrollText, Search, Lock } from 'lucide-react';
import { Card, DataTable, EmptyState, ErrorState, Input, LoadingState, PageHeader } from '@manifesto/ui';
import { useI18n, formatDateTime } from '../i18n';
import { useSession } from '../app/session';
import { audit as auditService } from '../services';

export default function AuditLog(): ReactNode {
  const { t, locale } = useI18n();
  const session = useSession();
  const organisationId = session.activeOrganisationId!;
  const [search, setSearch] = useState('');

  const query = useQuery({
    queryKey: ['audit', organisationId],
    queryFn: () => auditService.list(organisationId, 200),
  });

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const rows = query.data ?? [];
    if (!term) return rows;
    return rows.filter((row) => row.action.toLowerCase().includes(term) || row.entity_type.toLowerCase().includes(term) || (row.reason ?? '').toLowerCase().includes(term));
  }, [query.data, search]);

  return (
    <>
      <PageHeader title={t('audit.title')} description={t('audit.immutable')} />

      <Card className="mb-4 p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('common.search')} aria-label={t('common.search')} className="pl-9" />
        </div>
      </Card>

      <Card>
        {query.isLoading ? <LoadingState rows={8} /> : query.isError ? (
          <ErrorState message={(query.error as Error).message} onRetry={() => void query.refetch()} />
        ) : (
          <DataTable
            rows={filtered}
            getRowKey={(row) => row.id}
            caption={t('audit.title')}
            emptyState={<EmptyState icon={<ScrollText className="size-8" />} title={t('audit.noEntries')} />}
            columns={[
              { key: 'time', header: t('audit.timestamp'), width: '11rem',
                render: (row) => <span className="text-xs tabular-nums text-muted">{formatDateTime(row.created_at, locale)}</span> },
              { key: 'action', header: t('audit.action'),
                render: (row) => <span className="font-mono text-xs">{row.action}</span> },
              { key: 'entity', header: t('audit.entity'), hideOnMobile: true,
                render: (row) => <span className="text-xs text-muted">{row.entity_type}</span> },
              { key: 'actor', header: t('audit.actor'), hideOnMobile: true,
                render: (row) => <span className="text-xs">{row.actor_role ? t(`role.${row.actor_role}` as 'role.manager') : '—'}</span> },
              { key: 'reason', header: t('audit.reason'), hideOnMobile: true,
                render: (row) => <span className="line-clamp-1 text-xs text-muted">{row.reason ?? '—'}</span> },
            ]}
          />
        )}
        <p className="flex items-center gap-2 border-t border-subtle px-5 py-3 text-xs text-muted">
          <Lock className="size-3.5" />
          {t('audit.immutable')}
        </p>
      </Card>
    </>
  );
}
