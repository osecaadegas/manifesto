/** Personal settings: language, theme, privacy and notifications. */
import { type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toAppError } from '@manifesto/domain';
import { Button, Card, CardHeader, Checkbox, Field, PageHeader, Select, useToast } from '@manifesto/ui';
import { useI18n } from '../i18n';
import { useSession } from '../app/session';
import { useTheme } from '../app/theme';
import { profiles } from '../services';

export default function Settings(): ReactNode {
  const { t, locale, setLocale } = useI18n();
  const { preference, setPreference } = useTheme();
  const toast = useToast();
  const session = useSession();
  const queryClient = useQueryClient();
  const profile = session.context!.profile;

  const updateMutation = useMutation({
    mutationFn: (values: Record<string, unknown>) => profiles.update(profile.id, values),
    onSuccess: async () => {
      toast.success(t('common.save'));
      await session.refresh();
      void queryClient.invalidateQueries();
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  return (
    <>
      <PageHeader title={t('nav.settings')} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Aparência e idioma" />
          <div className="space-y-4 p-5">
            <Field label={t('common.language')} htmlFor="locale">
              <Select id="locale" value={locale} onChange={(e) => { setLocale(e.target.value as 'pt' | 'en'); updateMutation.mutate({ locale: e.target.value }); }}>
                <option value="pt">Português</option>
                <option value="en">English</option>
              </Select>
            </Field>
            <Field label={t('common.theme')} htmlFor="theme">
              <Select id="theme" value={preference} onChange={(e) => setPreference(e.target.value as 'light' | 'dark' | 'system')}>
                <option value="system">{t('common.themeSystem')}</option>
                <option value="light">{t('common.themeLight')}</option>
                <option value="dark">{t('common.themeDark')}</option>
              </Select>
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="Privacidade" />
          <div className="space-y-4 p-5">
            <Checkbox
              id="cross-org"
              label={t('workload.crossOrgConsent')}
              description={t('workload.crossOrgHint')}
              checked={profile.cross_org_workload_consent}
              onChange={(e) => updateMutation.mutate({ cross_org_workload_consent: e.target.checked })}
            />
            <Checkbox
              id="neutral-profile"
              label={t('profile.neutralMode')}
              description={t('profile.neutralModeHint')}
              checked={profile.neutral_profile_mode}
              onChange={(e) => updateMutation.mutate({ neutral_profile_mode: e.target.checked })}
            />
            <div className="border-t border-subtle pt-4">
              <p className="text-sm font-medium">Eliminação da conta</p>
              <p className="mt-1 text-xs text-muted">
                Pode pedir a eliminação dos seus dados pessoais. A evidência que sustenta decisões registadas é
                preservada por obrigação de auditoria, e ser-lhe-á explicado exatamente o que é mantido e porquê.
              </p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                onClick={() => updateMutation.mutate({ deletion_requested_at: new Date().toISOString() })}
                disabled={Boolean(profile.deletion_requested_at)}
              >
                {profile.deletion_requested_at ? 'Pedido registado' : 'Pedir eliminação'}
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
