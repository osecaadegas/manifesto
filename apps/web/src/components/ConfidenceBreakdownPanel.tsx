/**
 * Evidence convergence, explained.
 *
 * Shows exactly which factors produced the confidence level, so a reviewer or
 * a professional can see *why* the evidence is considered strong or weak.
 */
import { type ReactNode } from 'react';
import { Info } from 'lucide-react';
import type { ConfidenceBreakdown, ConfidenceLevel } from '@manifesto/types';
import { Card, CardHeader, ProgressBar } from '@manifesto/ui';
import { useI18n } from '../i18n';
import { ConfidenceBadge } from './ConfidenceBadge';

export function ConfidenceBreakdownPanel({
  level,
  breakdown,
}: {
  level: ConfidenceLevel;
  breakdown: ConfidenceBreakdown;
}): ReactNode {
  const { t } = useI18n();

  const factors: Array<{ label: string; value: number; detail?: string }> = [
    {
      label: t('confidence.sources'),
      value: Math.min(1, (breakdown.independent_sources ?? 0) / 2),
      detail: `${breakdown.independent_sources ?? 0} independente(s) de ${breakdown.distinct_sources ?? 0} fonte(s)`,
    },
    {
      label: t('confidence.completeness'),
      value: breakdown.completeness ?? 0,
      detail: `${breakdown.provided_evidence_kinds ?? 0} de ${breakdown.required_evidence_count ?? 0} tipo(s) exigido(s)`,
    },
    { label: t('confidence.freshness'), value: breakdown.freshness ?? 0 },
    { label: t('confidence.authenticity'), value: breakdown.authenticity ?? 0 },
  ];

  return (
    <Card>
      <CardHeader
        title={t('confidence.label')}
        action={<ConfidenceBadge level={level} />}
      />

      <div className="space-y-3 p-5">
        {factors.map((factor) => (
          <div key={factor.label}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm">{factor.label}</span>
              <span className="font-mono text-xs tabular-nums text-muted">{(factor.value * 100).toFixed(0)}%</span>
            </div>
            <ProgressBar className="mt-1" value={factor.value * 100} tone={factor.value >= 0.7 ? 'success' : factor.value >= 0.4 ? 'warning' : 'danger'} />
            {factor.detail && <p className="mt-1 text-xs text-muted">{factor.detail}</p>}
          </div>
        ))}

        {(breakdown.conflicts ?? 0) > 0 && (
          <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
            {t('confidence.conflicts')}: {breakdown.conflicts}. A confiança fica limitada enquanto existirem
            contradições por resolver.
          </p>
        )}

        <p className="flex gap-2 border-t border-subtle pt-3 text-xs italic text-muted">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {t('confidence.disclaimer')}
        </p>
      </div>
    </Card>
  );
}
