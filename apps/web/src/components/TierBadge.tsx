import { type ReactNode } from 'react';
import clsx from 'clsx';
import type { TierCode, TierSublevel } from '@manifesto/types';
import { useI18n, type TranslationKey } from '../i18n';

const TIER_STYLES: Record<TierCode, string> = {
  A: 'bg-violet-100 text-violet-800 ring-violet-300 dark:bg-violet-950 dark:text-violet-300 dark:ring-violet-800',
  B: 'bg-blue-100 text-blue-800 ring-blue-300 dark:bg-blue-950 dark:text-blue-300 dark:ring-blue-800',
  C: 'bg-sky-100 text-sky-800 ring-sky-300 dark:bg-sky-950 dark:text-sky-300 dark:ring-sky-800',
  D: 'bg-teal-100 text-teal-800 ring-teal-300 dark:bg-teal-950 dark:text-teal-300 dark:ring-teal-800',
  E: 'bg-lime-100 text-lime-800 ring-lime-300 dark:bg-lime-950 dark:text-lime-300 dark:ring-lime-800',
  F: 'bg-orange-100 text-orange-800 ring-orange-300 dark:bg-orange-950 dark:text-orange-300 dark:ring-orange-800',
};

/**
 * A Tier badge always carries its meaning in the accessible name: a letter on
 * its own tells the user nothing, and Tier F must never read as a punishment.
 */
export function TierBadge({
  tier,
  sublevel,
  size = 'md',
  showName,
}: {
  tier: TierCode;
  sublevel?: TierSublevel | string;
  size?: 'sm' | 'md' | 'lg';
  showName?: boolean;
}): ReactNode {
  const { t } = useI18n();
  const name = t(`tier.${tier.toLowerCase()}.name` as TranslationKey);

  return (
    <span className="inline-flex items-center gap-2">
      <span
        className={clsx(
          'inline-flex items-center justify-center rounded-lg font-bold ring-1 ring-inset tabular-nums',
          TIER_STYLES[tier],
          {
            'px-1.5 py-0.5 text-xs': size === 'sm',
            'px-2 py-1 text-sm': size === 'md',
            'px-3 py-1.5 text-lg': size === 'lg',
          },
        )}
        title={name}
      >
        {sublevel ?? tier}
        <span className="sr-only"> — {name}</span>
      </span>
      {showName && <span className="text-sm text-secondary">{name}</span>}
    </span>
  );
}
