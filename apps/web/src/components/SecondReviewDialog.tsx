/**
 * Second review of a high-impact decision.
 *
 * If the second reviewer disagrees with the first, the server opens a
 * Non-Decision case instead of applying either outcome.
 */
import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Info } from 'lucide-react';
import type { ValidationDecision } from '@manifesto/types';
import { toAppError } from '@manifesto/domain';
import { Button, Field, Modal, Select, Textarea, useToast } from '@manifesto/ui';
import { useI18n, type TranslationKey } from '../i18n';
import { validations as validationService } from '../services';

const DECISIONS: ValidationDecision[] = ['approve', 'approve_with_observations', 'request_correction', 'reject'];

export function SecondReviewDialog({
  open,
  onClose,
  validationId,
  taskTitle,
  onReviewed,
}: {
  open: boolean;
  onClose: () => void;
  validationId: string;
  taskTitle: string;
  onReviewed: () => void;
}): ReactNode {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [decision, setDecision] = useState<ValidationDecision>('approve');
  const [explanation, setExplanation] = useState('');

  const mutation = useMutation({
    mutationFn: () => validationService.secondReview(validationId, decision, explanation.trim()),
    onSuccess: () => {
      toast.success(t('validation.secondReview'));
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setExplanation('');
      onReviewed();
      onClose();
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  const valid = explanation.trim().length >= 10;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('validation.secondReview')}
      description={taskTitle}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={mutation.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={!valid} isLoading={mutation.isPending} onClick={() => mutation.mutate()}>
            {t('common.confirm')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex gap-3 rounded-lg bg-surface-sunken p-3">
          <Info className="mt-0.5 size-4 shrink-0 text-muted" />
          <p className="text-sm text-secondary">
            Se a sua decisão divergir da primeira, o caso passa a {t('nonDecision.title')} e nenhuma penalização é
            aplicada até haver uma análise independente.
          </p>
        </div>

        <Field label={t('validation.decision')} htmlFor="second-decision" required>
          <Select
            id="second-decision"
            value={decision}
            onChange={(event) => setDecision(event.target.value as ValidationDecision)}
          >
            {DECISIONS.map((option) => (
              <option key={option} value={option}>
                {t(`validation.${option}` as TranslationKey)}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label={t('validation.explanation')}
          htmlFor="second-explanation"
          hint={t('validation.explanationHint')}
          required
        >
          <Textarea
            id="second-explanation"
            value={explanation}
            onChange={(event) => setExplanation(event.target.value)}
            rows={4}
            autoFocus
          />
        </Field>
      </div>
    </Modal>
  );
}
