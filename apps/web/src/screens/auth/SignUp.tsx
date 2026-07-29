import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { signUpSchema, toAppError } from '@manifesto/domain';
import { Button, Field, Input, useToast } from '@manifesto/ui';
import { useI18n } from '../../i18n';
import { useSession } from '../../app/session';
import { config, getBackend } from '../../lib/backend';

type FormValues = z.infer<typeof signUpSchema>;

export default function SignUp(): ReactNode {
  const { t } = useI18n();
  const toast = useToast();
  const session = useSession();
  const backend = getBackend();
  const [isSubmitting, setSubmitting] = useState(false);

  const form = useForm<FormValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { email: '', password: '', displayName: '' },
  });

  const submit = async (values: FormValues): Promise<void> => {
    setSubmitting(true);
    try {
      await backend.signUpWithPassword(values.email, values.password, values.displayName);
      await session.refresh();
    } catch (error) {
      toast.error(t('common.error'), toAppError(error).userMessage);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-xl bg-accent text-base font-bold text-white">
            M
          </span>
          <span className="text-lg font-semibold">{config.appName}</span>
        </div>

        <h1 className="text-2xl font-semibold tracking-tight">{t('auth.signUpTitle')}</h1>

        <form onSubmit={form.handleSubmit(submit)} className="mt-8 space-y-4" noValidate>
          <Field
            label={t('auth.displayName')}
            htmlFor="displayName"
            error={form.formState.errors.displayName?.message}
            required
          >
            <Input
              id="displayName"
              autoComplete="name"
              autoFocus
              hasError={Boolean(form.formState.errors.displayName)}
              {...form.register('displayName')}
            />
          </Field>

          <Field label={t('auth.email')} htmlFor="email" error={form.formState.errors.email?.message} required>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              hasError={Boolean(form.formState.errors.email)}
              {...form.register('email')}
            />
          </Field>

          <Field
            label={t('auth.password')}
            htmlFor="password"
            hint={t('auth.passwordHint')}
            error={form.formState.errors.password?.message}
            required
          >
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              hasError={Boolean(form.formState.errors.password)}
              {...form.register('password')}
            />
          </Field>

          <Button type="submit" variant="primary" fullWidth isLoading={isSubmitting} size="lg">
            {t('auth.signUp')}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-muted">
          {t('auth.hasAccount')}{' '}
          <Link to="/sign-in" className="font-medium text-accent hover:underline">
            {t('auth.signIn')}
          </Link>
        </p>
      </div>
    </div>
  );
}
