/**
 * Professional profile and portability (Workflow 7).
 *
 * The person chooses exactly what to include, generates an expiring link, and
 * can see every access. Provenance labels travel with the data.
 */
import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Download, Link2, Share2, Trash2 } from 'lucide-react';
import { EXPORT_SECTIONS, toAppError } from '@manifesto/domain';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Checkbox,
  EmptyState,
  Field,
  Input,
  LoadingState,
  Modal,
  PageHeader,
  useToast,
} from '@manifesto/ui';
import { useI18n, formatDateTime, type TranslationKey } from '../i18n';
import { useSession } from '../app/session';
import { portability, reliability as reliabilityService, tier as tierService } from '../services';
import { TierBadge } from '../components/TierBadge';

export default function Profile(): ReactNode {
  const { t, locale } = useI18n();
  const toast = useToast();
  const session = useSession();
  const queryClient = useQueryClient();
  const organisationId = session.activeOrganisationId!;
  const userId = session.user!.id;
  const profile = session.context!.profile;

  const [shareOpen, setShareOpen] = useState(false);

  const tierQuery = useQuery({
    queryKey: ['tier', organisationId, userId],
    queryFn: () => tierService.current(organisationId, userId),
  });

  const reliabilityQuery = useQuery({
    queryKey: ['reliability', organisationId, userId],
    queryFn: () => reliabilityService.current(organisationId, userId),
  });

  const linksQuery = useQuery({ queryKey: ['share-links'], queryFn: () => portability.shareLinks() });

  const exportMutation = useMutation({
    mutationFn: () =>
      portability.requestExport(organisationId, 'professional_history', 'json', [...EXPORT_SECTIONS]),
    onSuccess: (result) => {
      const blob = new Blob([JSON.stringify(result.payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `manifesto-historico-${profile.technical_id}.json`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success(t('profile.exportHistory'));
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) => portability.revokeShareLink(id),
    onSuccess: () => {
      toast.success(t('profile.revokeLink'));
      void queryClient.invalidateQueries({ queryKey: ['share-links'] });
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  return (
    <>
      <PageHeader
        title={t('profile.title')}
        description={profile.headline ?? undefined}
        actions={
          <>
            <Button
              variant="secondary"
              icon={<Download className="size-4" />}
              isLoading={exportMutation.isPending}
              onClick={() => exportMutation.mutate()}
            >
              {t('profile.exportHistory')}
            </Button>
            <Button variant="primary" icon={<Share2 className="size-4" />} onClick={() => setShareOpen(true)}>
              {t('profile.shareProfile')}
            </Button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={t('common.details')} />
          <dl className="grid grid-cols-2 gap-4 p-5 sm:grid-cols-3">
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted">{t('profile.technicalId')}</dt>
              <dd className="mt-1 font-mono text-sm">{profile.technical_id}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted">{t('auth.displayName')}</dt>
              <dd className="mt-1 text-sm">{profile.display_name}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted">{t('tier.current')}</dt>
              <dd className="mt-1">
                {tierQuery.data ? (
                  <TierBadge tier={tierQuery.data.tier} sublevel={tierQuery.data.sublevel} />
                ) : (
                  <span className="text-sm text-muted">—</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted">{t('reliability.title')}</dt>
              <dd className="mt-1 text-sm tabular-nums">
                {reliabilityQuery.data ? `${Math.round(Number(reliabilityQuery.data.score) * 100)}%` : '—'}
              </dd>
            </div>
          </dl>

          <div className="border-t border-subtle p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
              {t('profile.provenance.title')}
            </h3>
            <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {(['self_declared', 'organisation_validated', 'independently_audited', 'disputed', 'expired'] as const).map(
                (key) => (
                  <li key={key} className="flex items-center gap-2 text-sm">
                    <Badge
                      tone={
                        key === 'independently_audited'
                          ? 'success'
                          : key === 'organisation_validated'
                            ? 'info'
                            : key === 'disputed'
                              ? 'caution'
                              : 'neutral'
                      }
                    >
                      {t(`profile.provenance.${key}` as TranslationKey)}
                    </Badge>
                  </li>
                ),
              )}
            </ul>
            <p className="mt-2 text-xs text-muted">
              Qualquer exportação distingue sempre estas origens, para que ninguém confunda uma competência
              autodeclarada com uma competência auditada.
            </p>
          </div>
        </Card>

        <Card>
          <CardHeader title={t('profile.shareLink')} />
          {linksQuery.isLoading ? (
            <LoadingState rows={2} />
          ) : (linksQuery.data ?? []).length === 0 ? (
            <EmptyState icon={<Link2 className="size-8" />} title={t('common.none')} />
          ) : (
            <ul className="divide-y divide-[rgb(var(--border-subtle))]">
              {(linksQuery.data ?? []).map((link) => (
                <li key={link.id} className="px-5 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{link.label ?? t('profile.shareLink')}</p>
                      <p className="mt-0.5 text-xs text-muted">
                        {t('profile.expiresAt')}: {formatDateTime(link.expires_at, locale)}
                      </p>
                      <p className="text-xs text-muted">
                        {link.view_count} {t('profile.accessLog').toLowerCase()}
                        {link.neutral_mode ? ` · ${t('profile.neutralMode')}` : ''}
                      </p>
                    </div>
                    {!link.revoked_at && (
                      <button
                        type="button"
                        onClick={() => revokeMutation.mutate(link.id)}
                        className="rounded p-1 text-muted hover:bg-surface-sunken hover:text-rose-600"
                        aria-label={t('profile.revokeLink')}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                  {link.revoked_at && (
                    <Badge tone="neutral" className="mt-1">
                      Revogada
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <ShareDialog open={shareOpen} onClose={() => setShareOpen(false)} organisationId={organisationId} />
    </>
  );
}

function ShareDialog({
  open,
  onClose,
  organisationId,
}: {
  open: boolean;
  onClose: () => void;
  organisationId: string;
}): ReactNode {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [label, setLabel] = useState('');
  const [sections, setSections] = useState<string[]>(['profile', 'skills', 'tier']);
  const [days, setDays] = useState('30');
  const [neutral, setNeutral] = useState(true);
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const mutation = useMutation({
    mutationFn: () =>
      portability.createShareLink({
        organisationId,
        label: label.trim() || 'Perfil profissional',
        sections,
        daysValid: Number(days),
        neutralMode: neutral,
      }),
    onSuccess: (result) => {
      setCreated(`${window.location.origin}/p/${result.token}`);
      void queryClient.invalidateQueries({ queryKey: ['share-links'] });
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  const close = (): void => {
    setCreated(null);
    setCopied(false);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={t('profile.shareProfile')}
      description="Escolha exatamente o que fica visível. A ligação expira e pode ser revogada a qualquer momento."
      footer={
        created ? (
          <Button variant="primary" onClick={close}>
            {t('common.close')}
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={sections.length === 0}
              isLoading={mutation.isPending}
              onClick={() => mutation.mutate()}
            >
              {t('profile.shareLink')}
            </Button>
          </>
        )
      }
    >
      {created ? (
        <div className="space-y-3">
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{t('profile.shareLinkCreated')}</p>
          <div className="flex gap-2">
            <Input readOnly value={created} className="text-xs" onFocus={(event) => event.currentTarget.select()} />
            <Button
              variant="secondary"
              icon={copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              onClick={() => {
                void navigator.clipboard.writeText(created);
                setCopied(true);
              }}
            >
              {copied ? t('common.copied') : t('common.copy')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <Field label={t('evidence.label')} htmlFor="share-label" hint={t('common.optional')}>
            <Input id="share-label" value={label} onChange={(event) => setLabel(event.target.value)} />
          </Field>

          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t('profile.sections')}</legend>
            <div className="space-y-2">
              {EXPORT_SECTIONS.map((section) => (
                <Checkbox
                  key={section}
                  id={`section-${section}`}
                  label={section}
                  checked={sections.includes(section)}
                  onChange={(event) =>
                    setSections((current) =>
                      event.target.checked ? [...current, section] : current.filter((s) => s !== section),
                    )
                  }
                />
              ))}
            </div>
          </fieldset>

          <Field label={t('profile.daysValid')} htmlFor="share-days">
            <Input
              id="share-days"
              type="number"
              min={1}
              max={365}
              value={days}
              onChange={(event) => setDays(event.target.value)}
              className="max-w-28"
            />
          </Field>

          <Checkbox
            id="neutral"
            label={t('profile.neutralMode')}
            description={t('profile.neutralModeHint')}
            checked={neutral}
            onChange={(event) => setNeutral(event.target.checked)}
          />
        </div>
      )}
    </Modal>
  );
}
