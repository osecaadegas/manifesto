/**
 * Public, token-gated professional profile.
 * The token is the credential; every access is recorded for the owner.
 */
import { type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { Badge, Card, CardHeader, ErrorState, LoadingState } from '@manifesto/ui';
import { useI18n, formatDate, type TranslationKey } from '../i18n';
import { portability } from '../services';
import { TierBadge } from '../components/TierBadge';

export default function SharedProfile(): ReactNode {
  const { token = '' } = useParams();
  const { t, locale } = useI18n();

  const query = useQuery({
    queryKey: ['shared-profile', token],
    queryFn: () => portability.resolveShareLink(token),
    retry: false,
  });

  if (query.isLoading) return <div className="mx-auto max-w-3xl p-6"><LoadingState rows={6} /></div>;
  if (query.isError) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <ErrorState title="Ligação indisponível" message={(query.error as Error).message} />
      </div>
    );
  }

  const data = query.data!;

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <header className="flex items-center gap-2">
        <span className="flex size-9 items-center justify-center rounded-xl bg-accent text-base font-bold text-white">M</span>
        <div>
          <p className="text-sm font-semibold">{data.shared_label ?? t('profile.title')}</p>
          <p className="text-xs text-muted">{t('profile.expiresAt')}: {formatDate(data.expires_at, locale)}</p>
        </div>
      </header>

      {data.profile && (
        <Card>
          <CardHeader title={t('profile.title')} />
          <dl className="grid grid-cols-2 gap-4 p-5">
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted">{t('profile.technicalId')}</dt>
              <dd className="mt-1 font-mono text-sm">{data.profile.technical_id}</dd>
            </div>
            {data.profile.display_name && (
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted">{t('auth.displayName')}</dt>
                <dd className="mt-1 text-sm">{data.profile.display_name}</dd>
              </div>
            )}
            {data.tier_current && (
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted">{t('tier.current')}</dt>
                <dd className="mt-1"><TierBadge tier={data.tier_current.tier} sublevel={data.tier_current.sublevel} /></dd>
              </div>
            )}
          </dl>
        </Card>
      )}

      {data.skills && data.skills.length > 0 && (
        <Card>
          <CardHeader title={t('skill.title')} description={`${data.skills.length}`} />
          <ul className="divide-y divide-[rgb(var(--border-subtle))]">
            {data.skills.map((skill, index) => (
              <li key={index} className="flex flex-wrap items-center gap-2 px-5 py-3">
                <span className="min-w-0 flex-1 truncate text-sm">{skill.skill}</span>
                <Badge tone={skill.provenance === 'independently_audited' ? 'success' : skill.provenance === 'organisation_validated' ? 'info' : skill.provenance === 'disputed' ? 'caution' : 'neutral'}>
                  {t(`profile.provenance.${skill.provenance}` as TranslationKey)}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <div className="flex gap-3 p-5">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-accent" />
          <div className="text-sm text-secondary">
            <p className="font-medium">{t('profile.provenance.title')}</p>
            <ul className="mt-1.5 space-y-1 text-xs text-muted">
              {Object.entries(data.provenance_legend).map(([key, description]) => (
                <li key={key}>
                  <strong>{t(`profile.provenance.${key}` as TranslationKey)}</strong>: {description}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Card>
    </div>
  );
}
