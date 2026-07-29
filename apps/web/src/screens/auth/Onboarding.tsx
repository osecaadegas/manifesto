/**
 * First-login onboarding: profile, organisation, guided tour.
 * Kept to three short steps so nobody needs training to get started.
 */
import { useState, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { onboardingSchema, toAppError } from '@manifesto/domain';
import { Button, Checkbox, Field, Input, Select, useToast } from '@manifesto/ui';
import { Building2, CheckCircle2, ScaleIcon, ShieldQuestion, Sparkles } from 'lucide-react';
import { useI18n } from '../../i18n';
import { useSession } from '../../app/session';
import { organisations, profiles } from '../../services';

type ProfileValues = z.infer<typeof onboardingSchema>;

export default function Onboarding(): ReactNode {
  const { t, locale } = useI18n();
  const toast = useToast();
  const session = useSession();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [isSubmitting, setSubmitting] = useState(false);

  const hasOrganisation = (session.context?.memberships.length ?? 0) > 0;

  const profileForm = useForm<ProfileValues>({
    resolver: zodResolver(onboardingSchema),
    defaultValues: {
      displayName: session.context?.profile.display_name ?? '',
      headline: '',
      locale,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Lisbon',
      acceptTerms: false as unknown as true,
      acceptPrivacy: false as unknown as true,
    },
  });

  const [orgMode, setOrgMode] = useState<'create' | 'join'>('create');
  const [orgName, setOrgName] = useState('');
  const [inviteToken, setInviteToken] = useState('');

  if (session.status === 'signed-out') return <Navigate to="/sign-in" replace />;
  if (session.status === 'signed-in' && !session.needsOnboarding && hasOrganisation) {
    return <Navigate to="/" replace />;
  }

  const saveProfile = async (values: ProfileValues): Promise<void> => {
    setSubmitting(true);
    try {
      await profiles.completeOnboarding({
        displayName: values.displayName,
        headline: values.headline || null,
        locale: values.locale,
        timezone: values.timezone,
      });
      await session.refresh();
      setStep(hasOrganisation ? 2 : 1);
    } catch (error) {
      toast.error(t('common.error'), toAppError(error).userMessage);
    } finally {
      setSubmitting(false);
    }
  };

  const saveOrganisation = async (): Promise<void> => {
    setSubmitting(true);
    try {
      if (orgMode === 'create') {
        if (orgName.trim().length < 2) {
          toast.error(t('common.error'), 'Indique o nome da organização.');
          return;
        }
        await organisations.create(orgName.trim());
      } else {
        if (!inviteToken.trim()) {
          toast.error(t('common.error'), 'Introduza o código do convite.');
          return;
        }
        await organisations.acceptInvitation(inviteToken.trim());
      }
      await session.refresh();
      setStep(2);
    } catch (error) {
      toast.error(t('common.error'), toAppError(error).userMessage);
    } finally {
      setSubmitting(false);
    }
  };

  const steps = [t('onboarding.stepProfile'), t('onboarding.stepOrganisation'), t('onboarding.stepTour')];

  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface p-6">
      <div className="w-full max-w-xl">
        <h1 className="text-2xl font-semibold tracking-tight">{t('onboarding.title')}</h1>

        <ol className="mt-6 flex items-center gap-2" aria-label="Progresso">
          {steps.map((label, index) => (
            <li key={label} className="flex flex-1 items-center gap-2">
              <span
                className={
                  'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ' +
                  (index <= step ? 'bg-accent text-white' : 'bg-surface-sunken text-muted')
                }
              >
                {index < step ? '✓' : index + 1}
              </span>
              <span className={'hidden text-xs sm:block ' + (index === step ? 'font-medium' : 'text-muted')}>
                {label}
              </span>
              {index < steps.length - 1 && <span className="h-px flex-1 bg-[rgb(var(--border-subtle))]" />}
            </li>
          ))}
        </ol>

        <div className="surface-card mt-6 p-6">
          {step === 0 && (
            <form onSubmit={profileForm.handleSubmit(saveProfile)} className="space-y-4" noValidate>
              <Field
                label={t('auth.displayName')}
                htmlFor="displayName"
                error={profileForm.formState.errors.displayName?.message}
                required
              >
                <Input id="displayName" autoFocus {...profileForm.register('displayName')} />
              </Field>

              <Field label={t('onboarding.headline')} htmlFor="headline" hint={t('common.optional')}>
                <Input id="headline" placeholder="Ex.: Técnico de manutenção industrial" {...profileForm.register('headline')} />
              </Field>

              <Field label={t('common.language')} htmlFor="locale">
                <Select id="locale" {...profileForm.register('locale')}>
                  <option value="pt">Português</option>
                  <option value="en">English</option>
                </Select>
              </Field>

              <div className="space-y-3 rounded-lg bg-surface-sunken p-4">
                <Checkbox
                  id="acceptTerms"
                  label={t('auth.acceptTerms')}
                  {...profileForm.register('acceptTerms')}
                />
                <Checkbox
                  id="acceptPrivacy"
                  label={t('auth.acceptPrivacy')}
                  description="Os seus dados pessoais são mínimos e pode exportá-los ou pedir a sua eliminação a qualquer momento."
                  {...profileForm.register('acceptPrivacy')}
                />
                {(profileForm.formState.errors.acceptTerms || profileForm.formState.errors.acceptPrivacy) && (
                  <p role="alert" className="text-xs font-medium text-rose-600">
                    É necessário aceitar ambos para continuar.
                  </p>
                )}
              </div>

              <Button type="submit" variant="primary" fullWidth isLoading={isSubmitting}>
                {t('common.next')}
              </Button>
            </form>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setOrgMode('create')}
                  className={
                    'rounded-lg border p-4 text-left transition-colors ' +
                    (orgMode === 'create' ? 'border-[rgb(var(--accent))] bg-accent/5' : 'border-subtle hover:bg-surface-sunken')
                  }
                >
                  <Building2 className="mb-2 size-5 text-accent" />
                  <span className="block text-sm font-medium">{t('onboarding.createOrganisation')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOrgMode('join')}
                  className={
                    'rounded-lg border p-4 text-left transition-colors ' +
                    (orgMode === 'join' ? 'border-[rgb(var(--accent))] bg-accent/5' : 'border-subtle hover:bg-surface-sunken')
                  }
                >
                  <Sparkles className="mb-2 size-5 text-accent" />
                  <span className="block text-sm font-medium">{t('onboarding.joinOrganisation')}</span>
                </button>
              </div>

              {orgMode === 'create' ? (
                <Field label={t('onboarding.organisationName')} htmlFor="orgName" required>
                  <Input id="orgName" value={orgName} onChange={(e) => setOrgName(e.target.value)} autoFocus />
                </Field>
              ) : (
                <Field label={t('onboarding.invitationToken')} htmlFor="inviteToken" required>
                  <Input
                    id="inviteToken"
                    value={inviteToken}
                    onChange={(e) => setInviteToken(e.target.value)}
                    className="font-mono"
                    autoFocus
                  />
                </Field>
              )}

              <Button variant="primary" fullWidth isLoading={isSubmitting} onClick={() => void saveOrganisation()}>
                {t('common.next')}
              </Button>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <h2 className="text-base font-semibold">{t('onboarding.stepTour')}</h2>
              <ul className="space-y-4">
                {[
                  { icon: CheckCircle2, text: t('onboarding.tourEvidence') },
                  { icon: Sparkles, text: t('onboarding.tourExplainable') },
                  { icon: ScaleIcon, text: t('onboarding.tourContestable') },
                  { icon: ShieldQuestion, text: t('onboarding.tourNonDecision') },
                ].map(({ icon: IconComponent, text }) => (
                  <li key={text} className="flex gap-3">
                    <IconComponent className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden="true" />
                    <span className="text-sm text-secondary">{text}</span>
                  </li>
                ))}
              </ul>
              <Button
                variant="primary"
                fullWidth
                onClick={async () => {
                  await session.refresh();
                  navigate('/', { replace: true });
                }}
              >
                {t('onboarding.finish')}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
