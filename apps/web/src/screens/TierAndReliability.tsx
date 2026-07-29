/**
 * Tier and Reliability — the explainability screen.
 *
 * Everything the platform concluded about a person, with the arithmetic that
 * produced it, the factors deliberately excluded, and a way to contest it.
 */
import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Icons from 'lucide-react';
import type { TierFactor } from '@manifesto/types';
import { explainWeightedScore, reliabilityPercent, toAppError } from '@manifesto/domain';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  ExplanationPanel,
  LoadingState,
  PageHeader,
  Timeline,
  useToast,
} from '@manifesto/ui';
import { useI18n, formatDateTime, type TranslationKey } from '../i18n';
import { useSession } from '../app/session';
import { reliability as reliabilityService, tier as tierService } from '../services';
import { TierBadge } from '../components/TierBadge';
import { ConfidenceBadge } from '../components/ConfidenceBadge';
import { OpenDisputeDialog } from '../components/OpenDisputeDialog';

export default function TierAndReliability(): ReactNode {
  const { t, locale } = useI18n();
  const toast = useToast();
  const session = useSession();
  const queryClient = useQueryClient();
  const organisationId = session.activeOrganisationId!;
  const userId = session.user!.id;

  const [contesting, setContesting] = useState<{ tierHistoryId?: string } | null>(null);

  const tierQuery = useQuery({
    queryKey: ['tier', organisationId, userId],
    queryFn: () => tierService.current(organisationId, userId),
  });

  const historyQuery = useQuery({
    queryKey: ['tier', organisationId, userId, 'history'],
    queryFn: () => tierService.history(organisationId, userId),
  });

  const reliabilityQuery = useQuery({
    queryKey: ['reliability', organisationId, userId],
    queryFn: () => reliabilityService.current(organisationId, userId),
  });

  const eventsQuery = useQuery({
    queryKey: ['reliability', organisationId, userId, 'events'],
    queryFn: () => reliabilityService.events(organisationId, userId),
  });

  const previewQuery = useQuery({
    queryKey: ['tier', organisationId, userId, 'preview'],
    queryFn: () => tierService.preview(organisationId, userId),
  });

  const reviewMutation = useMutation({
    mutationFn: () => tierService.runReview(organisationId, userId, 'Revisão pedida a partir do painel'),
    onSuccess: (result) => {
      toast.success(t('tier.runReview'), result.reason);
      void queryClient.invalidateQueries({ queryKey: ['tier'] });
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  if (tierQuery.isLoading || reliabilityQuery.isLoading) return <LoadingState rows={6} />;
  if (tierQuery.isError) {
    return <ErrorState message={(tierQuery.error as Error).message} onRetry={() => void tierQuery.refetch()} />;
  }

  const tierScore = tierQuery.data;
  const reliabilityScore = reliabilityQuery.data;
  const preview = previewQuery.data;
  const latestTierEntry = historyQuery.data?.[0];

  // Turn the stored factor map into the exact arithmetic that produced it.
  const tierRows = tierScore
    ? Object.entries(tierScore.factors)
        .filter(([, value]) => typeof value === 'object' && value !== null && 'weight' in (value as object))
        .map(([factor, raw]) => {
          const detail = raw as TierFactor;
          return {
            factor,
            label: t(`reliability.${factor}` as TranslationKey) ?? factor,
            value: Number(detail.normalised),
            weight: Number(detail.weight),
            contribution: Number(detail.normalised) * Number(detail.weight),
          };
        })
    : [];

  const reliabilityRows = reliabilityScore
    ? explainWeightedScore(
        reliabilityScore.factors as unknown as Record<string, unknown>,
        reliabilityScore.weights,
      ).map((row) => ({
        factor: row.factor,
        label: t(`reliability.${row.factor}` as TranslationKey),
        value: row.value,
        weight: row.weight,
        contribution: row.contribution,
      }))
    : [];

  return (
    <>
      <PageHeader
        title={t('tier.title')}
        description="Como a plataforma chegou a esta avaliação, e o que não foi considerado."
        actions={
          session.can('tier.run_review') ? (
            <Button
              variant="secondary"
              icon={<Icons.RefreshCw className="size-4" />}
              isLoading={reviewMutation.isPending}
              onClick={() => reviewMutation.mutate()}
            >
              {t('tier.runReview')}
            </Button>
          ) : null
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader title={t('tier.current')} />
            <div className="p-5">
              {tierScore ? (
                <>
                  <div className="flex flex-wrap items-center gap-3">
                    <TierBadge tier={tierScore.tier} sublevel={tierScore.sublevel} size="lg" showName />
                    <ConfidenceBadge level={tierScore.confidence} />
                    {tierScore.is_provisional && <Badge tone="neutral">{t('tier.provisional')}</Badge>}
                  </div>
                  <p className="mt-3 text-sm text-secondary">
                    {t(`tier.${tierScore.tier.toLowerCase()}.description` as TranslationKey)}
                  </p>
                  {tierScore.is_provisional && (
                    <p className="mt-2 rounded-lg bg-surface-sunken p-3 text-sm text-muted">
                      {t('tier.provisionalHint')}
                    </p>
                  )}
                </>
              ) : (
                <EmptyState title={t('common.none')} description="Ainda não foi executada uma avaliação de Tier." />
              )}
            </div>
          </Card>

          {/* A blocked reduction must be visible: the person should know the
              system considered a drop and why it refused to apply it. */}
          {latestTierEntry?.movement === 'blocked' && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-900 dark:bg-emerald-950/40">
              <div className="flex gap-3">
                <Icons.ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                    {t('tier.blockedNotice')}
                  </p>
                  <p className="mt-0.5 text-sm text-emerald-800 dark:text-emerald-300">{latestTierEntry.reason}</p>
                </div>
              </div>
            </div>
          )}

          {tierRows.length > 0 && (
            <ExplanationPanel
              title={t('tier.factorsConsidered')}
              formula="pontuação = soma(fator × peso)"
              rows={tierRows}
              total={Number(tierScore?.composite_score ?? 0)}
              totalLabel={t('tier.compositeScore')}
              notConsidered={preview?.factors_not_considered}
              footnote={`${t('tier.ruleVersion')}: ${preview?.rule_version_label ?? '—'}. Um Tier é uma leitura baseada em evidência, não um juízo definitivo sobre a pessoa.`}
            />
          )}

          {reliabilityRows.length > 0 && (
            <ExplanationPanel
              title={t('reliability.title')}
              formula={t('reliability.formula')}
              rows={reliabilityRows}
              total={Number(reliabilityScore?.score ?? 0)}
              totalLabel={t('reliability.score')}
              footnote={
                reliabilityScore?.is_provisional
                  ? t('reliability.provisionalHint')
                  : `${t('reliability.sampleSize')}: ${reliabilityScore?.sample_size ?? 0}`
              }
            />
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title={t('reliability.title')} />
            <div className="p-5 text-center">
              <p className="text-4xl font-semibold tabular-nums">
                {reliabilityScore ? `${reliabilityPercent(Number(reliabilityScore.score))}%` : '—'}
              </p>
              {reliabilityScore?.is_provisional && (
                <Badge tone="neutral" className="mt-2">
                  {t('reliability.provisional')}
                </Badge>
              )}
              <p className="mt-2 text-xs text-muted">
                {t('reliability.sampleSize')}: {reliabilityScore?.sample_size ?? 0}
              </p>
            </div>
          </Card>

          <Card>
            <CardHeader title={t('tier.history')} />
            <div className="p-5">
              {historyQuery.isLoading ? (
                <LoadingState rows={3} />
              ) : (historyQuery.data ?? []).length === 0 ? (
                <EmptyState title={t('common.noResults')} />
              ) : (
                <Timeline
                  entries={(historyQuery.data ?? []).map((entry) => ({
                    id: entry.id,
                    title: (
                      <span className="flex flex-wrap items-center gap-1.5">
                        {entry.previous_sublevel && (
                          <>
                            <span className="text-muted">{entry.previous_sublevel}</span>
                            <Icons.ArrowRight className="size-3 text-muted" />
                          </>
                        )}
                        <TierBadge tier={entry.new_tier} sublevel={entry.new_sublevel} size="sm" />
                        <Badge
                          tone={
                            entry.movement === 'progression'
                              ? 'success'
                              : entry.movement === 'reduction'
                                ? 'danger'
                                : entry.movement === 'blocked'
                                  ? 'info'
                                  : 'neutral'
                          }
                        >
                          {t(`tier.movement.${entry.movement}` as TranslationKey)}
                        </Badge>
                      </span>
                    ),
                    description: (
                      <>
                        <span>{entry.reason}</span>
                        {entry.is_manual_override && (
                          <span className="mt-1 block text-xs italic text-muted">
                            {t('tier.override')} — {entry.override_reason}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setContesting({ tierHistoryId: entry.id })}
                          className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                        >
                          <Icons.Scale className="size-3" />
                          {t('tier.appeal')}
                        </button>
                      </>
                    ),
                    timestamp: entry.created_at,
                    tone:
                      entry.movement === 'progression'
                        ? 'success'
                        : entry.movement === 'reduction'
                          ? 'danger'
                          : 'neutral',
                  }))}
                />
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title={t('reliability.history')} />
            <div className="p-5">
              {(eventsQuery.data ?? []).length === 0 ? (
                <p className="text-sm text-muted">{t('reliability.noChanges')}</p>
              ) : (
                <ul className="space-y-3">
                  {(eventsQuery.data ?? []).slice(0, 8).map((event) => (
                    <li key={event.id} className="text-sm">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="tabular-nums">
                          {event.previous_score !== null
                            ? `${reliabilityPercent(Number(event.previous_score))}% → `
                            : ''}
                          <strong>{reliabilityPercent(Number(event.new_score))}%</strong>
                        </span>
                        <span
                          className={
                            'text-xs tabular-nums ' +
                            (Number(event.difference) >= 0 ? 'text-emerald-600' : 'text-rose-600')
                          }
                        >
                          {Number(event.difference) >= 0 ? '+' : ''}
                          {(Number(event.difference) * 100).toFixed(1)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-muted">{event.trigger_event}</p>
                      <p className="text-xs text-muted">{formatDateTime(event.created_at, locale)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>
      </div>

      <OpenDisputeDialog
        open={contesting !== null}
        onClose={() => setContesting(null)}
        contestedTierHistoryId={contesting?.tierHistoryId}
      />
    </>
  );
}
