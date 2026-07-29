import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Plus, Search } from 'lucide-react';
import { TASK_STATUSES, type Task, type TaskStatus } from '@manifesto/types';
import { isOverdue, taskStatusTone } from '@manifesto/domain';
import { Badge, Button, Card, DataTable, EmptyState, ErrorState, Input, LoadingState, PageHeader, Select } from '@manifesto/ui';
import { useI18n, formatDate, type TranslationKey } from '../../i18n';
import { useSession } from '../../app/session';
import { tasks as taskService } from '../../services';

export default function TaskList(): ReactNode {
  const { t, locale } = useI18n();
  const session = useSession();
  const navigate = useNavigate();
  const organisationId = session.activeOrganisationId!;

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');

  const query = useQuery({
    queryKey: ['tasks', organisationId],
    queryFn: () => taskService.list(organisationId),
  });

  const filtered = useMemo(() => {
    const all = query.data ?? [];
    const term = search.trim().toLowerCase();
    return all.filter((task) => {
      if (statusFilter && task.status !== statusFilter) return false;
      if (!term) return true;
      return (
        task.title.toLowerCase().includes(term) ||
        task.reference.toLowerCase().includes(term) ||
        task.description.toLowerCase().includes(term)
      );
    });
  }, [query.data, search, statusFilter]);

  return (
    <>
      <PageHeader
        title={t('task.tasks')}
        description={`${filtered.length} ${t('common.of')} ${query.data?.length ?? 0}`}
        actions={
          session.can('task.create') ? (
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => navigate('/tasks/new')}>
              {t('task.newTask')}
            </Button>
          ) : null
        }
      />

      <Card className="mb-4 p-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('common.search')}
              aria-label={t('common.search')}
              className="pl-9"
            />
          </div>
          <Select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            aria-label={t('common.filter')}
            className="sm:w-56"
          >
            <option value="">{t('common.all')}</option>
            {TASK_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`status.${status}` as TranslationKey)}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      <Card>
        {query.isLoading ? (
          <LoadingState rows={6} />
        ) : query.isError ? (
          <ErrorState message={(query.error as Error).message} onRetry={() => void query.refetch()} />
        ) : (
          <DataTable<Task>
            rows={filtered}
            getRowKey={(task) => task.id}
            onRowClick={(task) => navigate(`/tasks/${task.id}`)}
            caption={t('task.tasks')}
            emptyState={
              <EmptyState
                icon={<ClipboardList className="size-8" />}
                title={t('task.noTasks')}
                description={t('task.noTasksHint')}
                action={
                  session.can('task.create') ? (
                    <Link to="/tasks/new">
                      <Button variant="primary" size="sm">
                        {t('task.newTask')}
                      </Button>
                    </Link>
                  ) : undefined
                }
              />
            }
            columns={[
              {
                key: 'reference',
                header: t('task.reference'),
                width: '7rem',
                hideOnMobile: true,
                render: (task) => <span className="font-mono text-xs text-muted">{task.reference}</span>,
              },
              {
                key: 'title',
                header: t('task.taskTitle'),
                render: (task) => (
                  <div className="min-w-0">
                    <p className="truncate font-medium">{task.title}</p>
                    <p className="mt-0.5 truncate text-xs text-muted md:hidden">
                      {t(`status.${task.status}` as TranslationKey)}
                    </p>
                  </div>
                ),
              },
              {
                key: 'status',
                header: t('common.details'),
                hideOnMobile: true,
                render: (task) => (
                  <Badge tone={taskStatusTone(task.status as TaskStatus)}>
                    {t(`status.${task.status}` as TranslationKey)}
                  </Badge>
                ),
              },
              {
                key: 'priority',
                header: t('task.priority'),
                hideOnMobile: true,
                render: (task) => (
                  <Badge tone={task.priority === 'urgent' ? 'danger' : task.priority === 'high' ? 'warning' : 'neutral'}>
                    {t(`priority.${task.priority}` as TranslationKey)}
                  </Badge>
                ),
              },
              {
                key: 'due',
                header: t('task.deadline'),
                align: 'right',
                render: (task) => (
                  <span className={isOverdue(task) ? 'text-sm font-medium text-rose-600' : 'text-sm text-muted'}>
                    {formatDate(task.due_at, locale)}
                  </span>
                ),
              },
            ]}
          />
        )}
      </Card>
    </>
  );
}
