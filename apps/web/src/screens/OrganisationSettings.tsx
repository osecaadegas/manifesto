/** Organisation settings: workload thresholds, validation rules, weights. */
import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Info } from 'lucide-react';
import { toAppError } from '@manifesto/domain';
import { Badge, Button, Card, CardHeader, Field, Input, LoadingState, PageHeader, Checkbox, useToast } from '@manifesto/ui';
import { useI18n } from '../i18n';
import { useSession } from '../app/session';
import { organisations } from '../services';

export default function OrganisationSettings(): ReactNode {
  const { t } = useI18n();
  const toast = useToast();
  const session = useSession();
  const queryClient = useQueryClient();
  const organisationId = session.activeOrganisationId!;

  const query = useQuery({
    queryKey: ['organisation', organisationId, 'settings'],
    queryFn: () => organisations.settings(organisationId),
  });

  const [form, setForm] = useState<Record<string, unknown>>({});
  useEffect(() => { if (query.data) setForm(query.data); }, [query.data]);

  const mutation = useMutation({
    mutationFn: () => organisations.updateSettings(organisationId, {
      workload_warning_hours: Number(form.workload_warning_hours),
      workload_critical_hours: Number(form.workload_critical_hours),
      workload_block_hours: Number(form.workload_block_hours),
      allow_workload_override: Boolean(form.allow_workload_override),
      require_second_reviewer_high_impact: Boolean(form.require_second_reviewer_high_impact),
      min_independent_sources_high_impact: Number(form.min_independent_sources_high_impact),
      evidence_retention_days: Number(form.evidence_retention_days),
    }),
    onSuccess: () => {
      toast.success(t('common.save'));
      void queryClient.invalidateQueries({ queryKey: ['organisation'] });
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  if (query.isLoading) return <LoadingState rows={6} />;

  const weights = (form.reliability_weights ?? {}) as Record<string, number>;
  const isPilotDefault = Boolean(form.reliability_weights_are_pilot_defaults);

  return (
    <>
      <PageHeader title={t('organisation.settings')} actions={
        <Button variant="primary" isLoading={mutation.isPending} onClick={() => mutation.mutate()}>{t('common.save')}</Button>
      } />

      <div className="space-y-4">
        <Card>
          <CardHeader title={t('workload.title')} description={t('workload.thresholdsHint')} />
          <div className="grid gap-4 p-5 sm:grid-cols-3">
            {(['workload_warning_hours', 'workload_critical_hours', 'workload_block_hours'] as const).map((key) => (
              <Field key={key} label={t(key === 'workload_warning_hours' ? 'workload.warningThreshold' : key === 'workload_critical_hours' ? 'workload.criticalThreshold' : 'workload.blockThreshold')} htmlFor={key}>
                <Input id={key} type="number" min={1} max={400} value={String(form[key] ?? '')} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
              </Field>
            ))}
          </div>
          <div className="border-t border-subtle p-5">
            <Checkbox id="allow-override" label="Permitir exceções ao limite de bloqueio"
              description="As exceções exigem sempre justificação escrita e ficam registadas."
              checked={Boolean(form.allow_workload_override)}
              onChange={(e) => setForm((f) => ({ ...f, allow_workload_override: e.target.checked }))} />
          </div>
        </Card>

        <Card>
          <CardHeader title={t('organisation.validationRules')} />
          <div className="space-y-4 p-5">
            <Checkbox id="second-reviewer" label={t('organisation.requireSecondReviewer')}
              description="Rejeições, descidas de Tier e trabalho de risco elevado."
              checked={Boolean(form.require_second_reviewer_high_impact)}
              onChange={(e) => setForm((f) => ({ ...f, require_second_reviewer_high_impact: e.target.checked }))} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('organisation.minIndependentSources')} htmlFor="min-sources">
                <Input id="min-sources" type="number" min={1} max={5} value={String(form.min_independent_sources_high_impact ?? '')} onChange={(e) => setForm((f) => ({ ...f, min_independent_sources_high_impact: e.target.value }))} />
              </Field>
              <Field label={t('organisation.evidenceRetention')} htmlFor="retention">
                <Input id="retention" type="number" min={30} value={String(form.evidence_retention_days ?? '')} onChange={(e) => setForm((f) => ({ ...f, evidence_retention_days: e.target.value }))} />
              </Field>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title={t('reliability.weights')} action={isPilotDefault ? <Badge tone="info">{t('reliability.pilotDefaults')}</Badge> : null} />
          <div className="p-5">
            <p className="mb-3 flex gap-2 text-sm text-muted">
              <Info className="mt-0.5 size-4 shrink-0" />
              {t('reliability.pilotDefaultsHint')} Os pesos têm de somar 100%.
            </p>
            <ul className="space-y-2">
              {Object.entries(weights).map(([factor, weight]) => (
                <li key={factor} className="flex items-center justify-between gap-3">
                  <span className="text-sm">{t(`reliability.${factor}` as 'reliability.quality')}</span>
                  <span className="font-mono text-sm tabular-nums">{Math.round(Number(weight) * 100)}%</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <Card>
          <CardHeader title={t('organisation.subscription')} />
          <div className="p-5">
            <Badge tone="info">{t('organisation.billingDisabled')}</Badge>
          </div>
        </Card>
      </div>
    </>
  );
}
