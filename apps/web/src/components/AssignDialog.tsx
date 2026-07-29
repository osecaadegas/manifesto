/**
 * Assignment dialog — the user-facing half of Workflow 5.
 *
 * Before assigning, it shows each candidate's current workload. If the server
 * refuses the assignment (projected hours above the organisation's blocking
 * threshold) the dialog switches to an override form that demands a written
 * justification, exactly as the database requires.
 */
import { useState, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { toAppError, workloadTone, WorkloadBlockedError } from '@manifesto/domain';
import { Badge, Button, Field, Modal, ProgressBar, Textarea, useToast, Checkbox } from '@manifesto/ui';
import { useI18n, type TranslationKey } from '../i18n';
import { useSession } from '../app/session';
import { organisations, tasks as taskService, workload as workloadService } from '../services';

export function AssignDialog({
  open,
  onClose,
  taskId,
  estimatedHours,
  onAssigned,
}: {
  open: boolean;
  onClose: () => void;
  taskId: string;
  estimatedHours: number | null;
  onAssigned: () => void;
}): ReactNode {
  const { t } = useI18n();
  const toast = useToast();
  const session = useSession();
  const organisationId = session.activeOrganisationId!;

  const [selected, setSelected] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<WorkloadBlockedError | null>(null);
  const [justification, setJustification] = useState('');
  const [isEmergency, setEmergency] = useState(false);

  const membersQuery = useQuery({
    queryKey: ['organisation', organisationId, 'members-with-profiles'],
    queryFn: async () => {
      const members = await organisations.members(organisationId);
      const active = members.filter((m) => m.status === 'active' && m.role === 'professional');
      const profiles = await organisations.profiles(active.map((m) => m.user_id));
      return active.map((member) => ({
        ...member,
        profile: profiles.find((p) => p.id === member.user_id),
      }));
    },
    enabled: open,
  });

  // Live workload for the selected candidate, including the new task's effort.
  const workloadQuery = useQuery({
    queryKey: ['workload', 'check', organisationId, selected, estimatedHours],
    queryFn: () => workloadService.check(organisationId, selected!, estimatedHours ?? 0),
    enabled: open && selected !== null,
  });

  const assignMutation = useMutation({
    mutationFn: (override?: string) =>
      taskService.assign(taskId, selected!, {
        overrideJustification: override,
        isEmergency,
      }),
    onSuccess: (result) => {
      if (result.workloadLevel === 'warning' || result.workloadLevel === 'critical') {
        toast.warning(t('task.assign'), result.message);
      } else {
        toast.success(t('task.assign'));
      }
      reset();
      onAssigned();
      onClose();
    },
    onError: (error) => {
      if (error instanceof WorkloadBlockedError) {
        // Not a failure: a protection. Offer the audited override path.
        setBlocked(error);
        return;
      }
      toast.error(t('common.error'), toAppError(error).userMessage);
    },
  });

  const reset = (): void => {
    setSelected(null);
    setBlocked(null);
    setJustification('');
    setEmergency(false);
  };

  const close = (): void => {
    reset();
    onClose();
  };

  const check = workloadQuery.data;
  const justificationValid = justification.trim().length >= 20;

  return (
    <Modal
      open={open}
      onClose={close}
      title={blocked ? t('workload.overrideTitle') : t('task.assign')}
      description={blocked ? undefined : t('dashboard.teamWorkload')}
      size="lg"
      footer={
        blocked ? (
          <>
            <Button variant="ghost" onClick={() => setBlocked(null)} disabled={assignMutation.isPending}>
              {t('common.back')}
            </Button>
            <Button
              variant="danger"
              disabled={!justificationValid}
              isLoading={assignMutation.isPending}
              onClick={() => assignMutation.mutate(justification.trim())}
            >
              {t('workload.overrideTitle')}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={close} disabled={assignMutation.isPending}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={!selected}
              isLoading={assignMutation.isPending}
              onClick={() => assignMutation.mutate(undefined)}
            >
              {t('task.assign')}
            </Button>
          </>
        )
      }
    >
      {blocked ? (
        <div className="space-y-4">
          <div className="flex gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 dark:border-rose-900 dark:bg-rose-950/40">
            <ShieldAlert className="mt-0.5 size-5 shrink-0 text-rose-600 dark:text-rose-400" />
            <div>
              <p className="text-sm font-semibold text-rose-900 dark:text-rose-200">
                {t('workload.assignmentBlocked')}
              </p>
              <p className="mt-1 text-sm text-rose-800 dark:text-rose-300">{blocked.userMessage}</p>
              <p className="mt-2 text-xs text-rose-700 dark:text-rose-400">
                A tentativa já ficou registada no log de auditoria. Se prosseguir, a exceção também ficará, com o seu
                nome e a sua justificação.
              </p>
            </div>
          </div>

          <Field
            label={t('workload.overrideJustification')}
            htmlFor="justification"
            hint={t('workload.overrideHint')}
            error={justification.length > 0 && !justificationValid ? 'Mínimo 20 caracteres.' : undefined}
            required
          >
            <Textarea
              id="justification"
              value={justification}
              onChange={(event) => setJustification(event.target.value)}
              rows={4}
              hasError={justification.length > 0 && !justificationValid}
              autoFocus
            />
          </Field>

          <Checkbox
            id="emergency"
            label={t('workload.emergencyOverride')}
            description="Assinala esta exceção como resposta a uma situação imprevista."
            checked={isEmergency}
            onChange={(event) => setEmergency(event.target.checked)}
          />
        </div>
      ) : (
        <div className="space-y-4">
          {membersQuery.isLoading ? (
            <p className="text-sm text-muted">{t('common.loading')}</p>
          ) : (
            <ul className="space-y-1.5" role="radiogroup" aria-label={t('task.assignee')}>
              {(membersQuery.data ?? []).map((member) => (
                <li key={member.id}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected === member.user_id}
                    onClick={() => setSelected(member.user_id)}
                    className={
                      'flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors ' +
                      (selected === member.user_id
                        ? 'border-[rgb(var(--accent))] bg-accent/5'
                        : 'border-subtle hover:bg-surface-sunken')
                    }
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent/15 text-xs font-semibold text-accent">
                      {(member.profile?.display_name ?? '??').slice(0, 2).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {member.profile?.display_name ?? member.user_id.slice(0, 8)}
                      </span>
                      {member.job_title && <span className="block truncate text-xs text-muted">{member.job_title}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {selected && check && (
            <div className="rounded-lg bg-surface-sunken p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">{t('workload.thisMonth')}</span>
                <Badge tone={workloadTone(check.level)}>
                  {t(`workload.level.${check.level}` as TranslationKey)}
                </Badge>
              </div>
              <ProgressBar
                className="mt-2"
                value={Number(check.projected_hours)}
                max={Number(check.threshold_hours)}
                tone={workloadTone(check.level)}
              />
              <p className="mt-2 text-xs text-muted">{check.message}</p>
              {!check.allowed && (
                <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-rose-600">
                  <AlertTriangle className="size-3.5" />
                  Esta atribuição será bloqueada e exigirá uma exceção justificada.
                </p>
              )}
              <p className="mt-2 text-xs italic text-muted">{t('workload.thresholdsHint')}</p>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
