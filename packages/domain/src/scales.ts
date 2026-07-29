/**
 * Presentation rules for the platform's scores and levels.
 *
 * These functions decide how a number becomes a human statement. They live in
 * the domain package (not in components) so the web app, the exports and any
 * future mobile app all describe the same value in exactly the same words.
 *
 * Guiding rule from the Manifesto: never present a score as certainty.
 */
import type { ConfidenceLevel, TierCode, TierSublevel, WorkloadAlertLevel } from '@manifesto/types';

// ---------------------------------------------------------------------------
// Confidence
// ---------------------------------------------------------------------------

export const CONFIDENCE_ORDER: readonly ConfidenceLevel[] = [
  'insufficient_evidence',
  'low_confidence',
  'medium_confidence',
  'high_confidence',
  'verified',
];

export function confidenceRank(level: ConfidenceLevel): number {
  return CONFIDENCE_ORDER.indexOf(level);
}

export function isAtLeastConfidence(actual: ConfidenceLevel, required: ConfidenceLevel): boolean {
  return confidenceRank(actual) >= confidenceRank(required);
}

export function confidenceTone(level: ConfidenceLevel): 'neutral' | 'danger' | 'warning' | 'info' | 'success' {
  switch (level) {
    case 'insufficient_evidence':
      return 'neutral';
    case 'low_confidence':
      return 'danger';
    case 'medium_confidence':
      return 'warning';
    case 'high_confidence':
      return 'info';
    case 'verified':
      return 'success';
  }
}

// ---------------------------------------------------------------------------
// Tier
// ---------------------------------------------------------------------------

export const TIER_ORDER: readonly TierCode[] = ['F', 'E', 'D', 'C', 'B', 'A'];

export function tierRank(tier: TierCode): number {
  return TIER_ORDER.indexOf(tier);
}

/** Descriptions come straight from the Manifesto's tier definitions. */
export const TIER_DESCRIPTION_KEYS: Record<TierCode, string> = {
  A: 'tier.a.description',
  B: 'tier.b.description',
  C: 'tier.c.description',
  D: 'tier.d.description',
  E: 'tier.e.description',
  F: 'tier.f.description',
};

export function tierFromSublevel(sublevel: TierSublevel): TierCode {
  return sublevel.charAt(0) as TierCode;
}

export function tierTone(tier: TierCode): string {
  switch (tier) {
    case 'A':
      return 'tier-a';
    case 'B':
      return 'tier-b';
    case 'C':
      return 'tier-c';
    case 'D':
      return 'tier-d';
    case 'E':
      return 'tier-e';
    case 'F':
      return 'tier-f';
  }
}

// ---------------------------------------------------------------------------
// Reliability
// ---------------------------------------------------------------------------

/** 0..1 -> percentage, rounded for display. */
export function reliabilityPercent(score: number): number {
  return Math.round(score * 100);
}

export function reliabilityTone(score: number, isProvisional: boolean): 'neutral' | 'danger' | 'warning' | 'success' {
  if (isProvisional) return 'neutral';
  if (score < 0.5) return 'danger';
  if (score < 0.75) return 'warning';
  return 'success';
}

// ---------------------------------------------------------------------------
// Workload
// ---------------------------------------------------------------------------

export function workloadTone(level: WorkloadAlertLevel): 'success' | 'warning' | 'danger' | 'critical' {
  switch (level) {
    case 'info':
      return 'success';
    case 'warning':
      return 'warning';
    case 'critical':
      return 'danger';
    case 'blocking':
      return 'critical';
  }
}

/**
 * Ordered contribution list for an explainability panel.
 * Turns `{factor: value}` plus `{factor: weight}` into the exact arithmetic
 * that produced the score, so a person can check it by hand.
 */
export interface FactorContribution {
  factor: string;
  value: number;
  weight: number;
  contribution: number;
  percentOfTotal: number;
}

export function explainWeightedScore(
  factors: Record<string, unknown>,
  weights: Record<string, number>,
): FactorContribution[] {
  const rows: FactorContribution[] = [];
  let total = 0;

  for (const [factor, weight] of Object.entries(weights)) {
    const raw = factors[factor];
    const value = typeof raw === 'number' ? raw : 0;
    const contribution = value * weight;
    total += contribution;
    rows.push({ factor, value, weight, contribution, percentOfTotal: 0 });
  }

  return rows
    .map((row) => ({
      ...row,
      percentOfTotal: total > 0 ? (row.contribution / total) * 100 : 0,
    }))
    .sort((a, b) => b.contribution - a.contribution);
}
