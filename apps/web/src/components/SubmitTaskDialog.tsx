/**
 * Submit work for validation.
 *
 * Two guarantees enforced here:
 *   - the professional sees which required evidence is still missing;
 *   - nothing is reported as submitted until the server confirms it.
 */
import { useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import type { EvidenceRequirement } from '@manifesto/types';
import { toAppError } from '@manifesto/domain';
import { Button, Field, Input, Modal, Textarea, useToast } from '@manifesto/ui';
import { useI18n } from '../i18n';
import { tasks as taskService } from '../services';
import { deleteDraft, saveDraft } from '../lib/offline-drafts';
import { useSession } from '../app/session';

export function SubmitTaskDialog({
  open,
  onClose,
  taskId,
  evidenceCount,
  requirements,
  onSubmitted,
}: {
  open: boolean;
  onClose: () => void;
  taskId: string;
  evidenceCount: number;
  requirements: EvidenceRequirement[];
  onSubmitted: () => void;
}): ReactNode {
  const { t } = useI18n();
  const toast = useToast();
  const session = useSession();
  const [summary, setSummary] = useState('');
  const [hours, setHours] = useState('');

  const mandatoryCount = requirements.filter((r) => r.mandatory).length;
  const missingEvidence = evidenceCount === 0 && mandatoryCount > 0;

  const mutation = useMutation({
    mutationFn: () =>
      taskService.submit(taskId, {
        summary: summary.trim(),
        hoursSpent: hours ? Number(hours) : null,
      }),
    onSuccess: async () => {
      // The draft is only discarded once the server has confirmed the write.
      await deleteDraft('task_submission', taskId);
      toast.success(t('task.submitWork'), t('validation.pending'));
      setSummary('');
      setHours('');
      onSubmitted();
      onClose();
    },
    onError: async (error) => {
      const appError = toAppError(error);
      if (appError.code === 'offline') {
        await saveDraft({
          kind: 'task_submission',
          organisationId: session.activeOrganisationId!,
          entityId: taskId,
          payload: { summary, hours },
        });
        toast.warning(t('offline.draftSaved'), t('offline.notSubmitted'));
        onClose();
        return;
      }
      toast.error(t('common.error'), appError.userMessage);
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('task.submitWork')}
      description={t('validation.pending')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={mutation.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" isLoading={mutation.isPending} onClick={() => mutation.mutate()}>
            {t('common.submit')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {missingEvidence && (
          <div className="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/40">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <p className="text-sm text-amber-800 dark:text-amber-300">
              Esta tarefa exige {mandatoryCount} evidência(s) obrigatória(s) e ainda não anexou nenhuma. Pode submeter,
              mas a confiança da evidência será baixa e poderá ser-lhe pedida uma correção.
            </p>
          </div>
        )}

        <Field label={t('validation.explanation')} htmlFor="summary" hint="Descreva o que fez e como.">
          <Textarea
            id="summary"
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            rows={4}
            autoFocus
          />
        </Field>

        <Field label={t('task.estimatedEffort')} htmlFor="hours" hint={t('common.optional')}>
          <Input
            id="hours"
            type="number"
            min={0}
            step={0.5}
            value={hours}
            onChange={(event) => setHours(event.target.value)}
            className="max-w-32"
          />
        </Field>
      </div>
    </Modal>
  );
}
