import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { signInSchema } from '@manifesto/domain';
import { Button, Field, Input, useToast } from '@manifesto/ui';
import { ShieldCheck } from 'lucide-react';
import { useI18n } from '../../i18n';
import { useSession } from '../../app/session';
import { config, getBackend, isDemoBackend } from '../../lib/backend';
import { toAppError } from '@manifesto/domain';

type FormValues = z.infer<typeof signInSchema>;

export default function SignIn(): ReactNode {
  const { t } = useI18n();
  const toast = useToast();
  const session = useSession();
  const backend = getBackend();
  const [isSubmitting, setSubmitting] = useState(false);

  const form = useForm<FormValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
  });

  const submit = async (values: FormValues): Promise<void> => {
    setSubmitting(true);
    try {
      await backend.signInWithPassword(values.email, values.password);
      await session.refresh();
    } catch (error) {
      const appError = toAppError(error);
      toast.error(t('common.error'), appError.userMessage);
    } finally {
      setSubmitting(false);
    }
  };

  /** Both alternate flows need a valid email first, so validate before calling. */
  const requireEmail = async (): Promise<string | null> => {
    const valid = await form.trigger('email');
    if (!valid) return null;
    return form.getValues('email');
  };

  const sendMagicLink = async (): Promise<void> => {
    const email = await requireEmail();
    if (!email) return;
    setSubmitting(true);
    try {
      const result = await backend.signInWithMagicLink(email);
      if (result.sent) {
        toast.success(t('auth.magicLink'), t('auth.magicLinkSent'));
      } else {
        // Demo mode has no mail server; say so plainly rather than pretend.
        toast.warning(t('auth.magicLink'), t('auth.demoSubtitle'));
      }
    } catch (error) {
      toast.error(t('common.error'), toAppError(error).userMessage);
    } finally {
      setSubmitting(false);
    }
  };

  const resetPassword = async (): Promise<void> => {
    const email = await requireEmail();
    if (!email) return;
    setSubmitting(true);
    try {
      await backend.requestPasswordReset(email);
      toast.success(t('auth.forgotPassword'), t('auth.magicLinkSent'));
    } catch (error) {
      toast.error(t('common.error'), toAppError(error).userMessage);
    } finally {
      setSubmitting(false);
    }
  };

  const signInAsDemo = async (email: string): Promise<void> => {
    form.setValue('email', email);
    form.setValue('password', 'Manifesto2026!');
    await submit({ email, password: 'Manifesto2026!' });
  };

  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      {/* Brand panel */}
      <div className="relative hidden overflow-hidden bg-slate-950 lg:flex lg:w-1/2 lg:flex-col lg:justify-between lg:p-12">
        <div
          className="absolute inset-0 opacity-30"
          style={{
            background:
              'radial-gradient(900px circle at 20% 15%, rgb(37 99 235 / 0.5), transparent 45%),' +
              'radial-gradient(700px circle at 75% 75%, rgb(124 58 237 / 0.4), transparent 45%)',
          }}
          aria-hidden="true"
        />
        <div className="relative">
          <div className="flex items-center gap-2 text-white">
            <span className="flex size-9 items-center justify-center rounded-xl bg-white/10 text-base font-bold ring-1 ring-white/20">
              M
            </span>
            <span className="text-lg font-semibold">{config.appName}</span>
          </div>
        </div>

        <div className="relative max-w-md">
          <h1 className="text-3xl font-semibold leading-tight text-white">
            Identidade profissional construída sobre evidência.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-300">
            Em vez de currículos e opiniões, o que fica registado é o trabalho: tarefas concluídas, evidência
            submetida, competências demonstradas e decisões explicáveis.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-slate-300">
            {[
              'Toda a decisão mostra como foi calculada.',
              'Toda a decisão pode ser contestada e revertida.',
              'Quando a evidência não chega, o sistema não decide nem penaliza.',
            ].map((line) => (
              <li key={line} className="flex gap-2.5">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-blue-400" aria-hidden="true" />
                {line}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-slate-500">Manifesto de Braga · Piloto Cliente Zero</p>
      </div>

      {/* Form panel */}
      <div className="flex flex-1 items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <div className="flex items-center gap-2">
              <span className="flex size-9 items-center justify-center rounded-xl bg-accent text-base font-bold text-white">
                M
              </span>
              <span className="text-lg font-semibold">{config.appName}</span>
            </div>
          </div>

          <h2 className="text-2xl font-semibold tracking-tight">{t('auth.signInTitle')}</h2>
          <p className="mt-1.5 text-sm text-muted">{t('auth.signInSubtitle')}</p>

          <form onSubmit={form.handleSubmit(submit)} className="mt-8 space-y-4" noValidate>
            <Field label={t('auth.email')} htmlFor="email" error={form.formState.errors.email?.message} required>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                autoFocus
                hasError={Boolean(form.formState.errors.email)}
                {...form.register('email')}
              />
            </Field>

            <Field
              label={t('auth.password')}
              htmlFor="password"
              error={form.formState.errors.password?.message}
              required
            >
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                hasError={Boolean(form.formState.errors.password)}
                {...form.register('password')}
              />
            </Field>

            <Button type="submit" variant="primary" fullWidth isLoading={isSubmitting} size="lg">
              {t('auth.signIn')}
            </Button>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                variant="link"
                size="sm"
                disabled={isSubmitting}
                onClick={() => void sendMagicLink()}
              >
                {t('auth.magicLink')}
              </Button>
              <Button
                type="button"
                variant="link"
                size="sm"
                disabled={isSubmitting}
                onClick={() => void resetPassword()}
              >
                {t('auth.forgotPassword')}
              </Button>
            </div>
          </form>

          <p className="mt-6 text-center text-sm text-muted">
            {t('auth.noAccount')}{' '}
            <Link to="/sign-up" className="font-medium text-accent hover:underline">
              {t('auth.signUp')}
            </Link>
          </p>

          {isDemoBackend(backend) && (
            <DemoAccounts onSelect={signInAsDemo} disabled={isSubmitting} />
          )}
        </div>
      </div>
    </div>
  );
}

function DemoAccounts({
  onSelect,
  disabled,
}: {
  onSelect: (email: string) => void | Promise<void>;
  disabled: boolean;
}): ReactNode {
  const { t } = useI18n();
  const backend = getBackend();
  const [accounts, setAccounts] = useState<
    Array<{ email: string; displayName: string; role: string; description: string }>
  >([]);

  // Side effects belong in useEffect: a useState initialiser runs during
  // render and would fire twice under StrictMode.
  useEffect(() => {
    if (!isDemoBackend(backend)) return;
    let cancelled = false;
    void backend.listDemoAccounts().then((list) => {
      if (!cancelled) setAccounts(list);
    });
    return () => {
      cancelled = true;
    };
  }, [backend]);

  if (accounts.length === 0) return null;

  return (
    <section className="mt-8 rounded-xl border border-dashed border-strong p-4">
      <h3 className="text-sm font-semibold">{t('auth.demoTitle')}</h3>
      <p className="mt-1 text-xs text-muted">{t('auth.demoSubtitle')}</p>
      <div className="mt-3 space-y-1.5">
        {accounts.map((account) => (
          <button
            key={account.email}
            type="button"
            disabled={disabled}
            onClick={() => void onSelect(account.email)}
            className="flex w-full items-start gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-surface-sunken disabled:opacity-50"
          >
            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[10px] font-bold text-accent">
              {account.displayName.slice(0, 2).toUpperCase()}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium">
                {account.displayName} · {t(`role.${account.role}` as 'role.manager')}
              </span>
              <span className="block text-xs text-muted">{account.description}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
