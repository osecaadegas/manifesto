/** Development plans and advisory recommendations. */
import { type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TrendingUp, Lightbulb } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState, LoadingState, PageHeader, ProgressBar } from '@manifesto/ui';
import { useI18n, formatDate, type TranslationKey } from '../i18n';
import { useSession } from '../app/session';
import { development as developmentService } from '../services';

export default function Development(): ReactNode {
  const { t, locale } = useI18n();
  const session = useSession();
  const organisationId = session.activeOrganisationId!;
  const userId = session.user!.id;

  const plansQuery = useQuery({
    queryKey: ['development', organisationId, userId],
    queryFn: () => developmentService.plans(organisationId, userId),
  });

  const suggestionsQuery = useQuery({
    queryKey: ['development', organisationId, userId, 'suggestions'],
    queryFn: () => developmentService.suggestions(organisationId, userId),
  });

  return (
    <>
      <PageHeader title={t('development.title')} description={t('development.suggestionsHint')} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {plansQuery.isLoading ? (
            <Card><LoadingState rows={4} /></Card>
          ) : (plansQuery.data ?? []).length === 0 ? (
            <Card><EmptyState icon={<TrendingUp className="size-8" />} title={t('development.noPlans')} /></Card>
          ) : (
            (plansQuery.data ?? []).map((plan) => <PlanCard key={plan.id} plan={plan} />)
          )}
        </div>

        <Card>
          <CardHeader title={t('development.suggestions')} description={t('development.suggestionsHint')} />
          {suggestionsQuery.isLoading ? (
            <LoadingState rows={3} />
          ) : (suggestionsQuery.data ?? []).length === 0 ? (
            <EmptyState icon={<Lightbulb className="size-8" />} title={t('common.noResults')} />
          ) : (
            <ul className="divide-y divide-[rgb(var(--border-subtle))]">
              {(suggestionsQuery.data ?? []).map((suggestion, index) => (
                <li key={index} className="px-5 py-3">
                  <Badge tone={suggestion.suggestion_type === 'expiring_skill' ? 'warning' : 'info'}>
                    {t(`development.${suggestion.suggestion_type}` as TranslationKey)}
                  </Badge>
                  <p className="mt-1.5 text-sm font-medium">{suggestion.skill_name}</p>
                  <p className="mt-0.5 text-xs text-muted">{suggestion.detail}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );

  function PlanCard({ plan }: { plan: { id: string; title: string; goal: string; status: string; progress_percent: number; target_date: string | null } }): ReactNode {
    const itemsQuery = useQuery({
      queryKey: ['development', plan.id, 'items'],
      queryFn: () => developmentService.items(plan.id),
    });

    return (
      <Card>
        <CardHeader
          title={plan.title}
          description={plan.goal}
          action={<Badge tone={plan.status === 'active' ? 'info' : 'neutral'}>{t(`development.status.${plan.status}` as TranslationKey)}</Badge>}
        />
        <div className="p-5">
          <ProgressBar value={plan.progress_percent} showValue label={t('task.progress')} />
          {plan.target_date && (
            <p className="mt-2 text-xs text-muted">{t('development.targetDate')}: {formatDate(plan.target_date, locale)}</p>
          )}
          <ul className="mt-4 space-y-2">
            {(itemsQuery.data ?? []).map((item) => (
              <li key={item.id} className="flex items-start gap-2 text-sm">
                <span className={'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] ' + (item.is_completed ? 'bg-emerald-500 text-white' : 'bg-surface-sunken text-muted ring-1 ring-[rgb(var(--border-strong))]')}>
                  {item.is_completed ? '✓' : ''}
                </span>
                <span className={item.is_completed ? 'text-muted line-through' : ''}>{item.description}</span>
              </li>
            ))}
          </ul>
        </div>
      </Card>
    );
  }
}
