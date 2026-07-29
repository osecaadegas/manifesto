import { type ReactNode } from 'react';
import type { ConfidenceLevel } from '@manifesto/types';
import { confidenceTone } from '@manifesto/domain';
import { Badge } from '@manifesto/ui';
import { useI18n, type TranslationKey } from '../i18n';

/**
 * Evidence confidence. Never rendered as a bare percentage: the platform must
 * not let a computed level read as certainty.
 */
export function ConfidenceBadge({
  level,
  withDisclaimer,
}: {
  level: ConfidenceLevel;
  withDisclaimer?: boolean;
}): ReactNode {
  const { t } = useI18n();

  return (
    <span className="inline-flex items-center gap-1.5">
      <Badge tone={confidenceTone(level)}>{t(`confidence.${level}` as TranslationKey)}</Badge>
      {withDisclaimer && <span className="text-xs italic text-muted">{t('confidence.disclaimer')}</span>}
    </span>
  );
}
