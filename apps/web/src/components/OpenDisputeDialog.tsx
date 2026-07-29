/**
 * Open a dispute (Workflow 6, step 1-2).
 *
 * The claimant states what they contest, why, and what they want. The server
 * assigns an independent auditor and freezes any Tier movement meanwhile.
 */
import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Scale } from 'lucide-react';
import { toAppError } from '@manifesto/domain';
import { Button, Field, Input, Modal, Textarea, useToast } from '@manifesto/ui';
import { useI18n } from '../i18n';
import { useSession } from '../app/session';
import { disputes as disputeService } from '../services';

export function OpenDisputeDialog({
  open,
  onClose,
  contestedValidationId,
  contestedTierHistoryId,
  contestedTaskId,
}: {
  open: boolean;
  onClose: () => void;
  contestedValidationId?: string;
  contestedTierHistoryId?: string;
  contestedTaskId?: string;
}): ReactNode {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const session = useSession();
  const queryClient = useQueryClient();

  const [subject, setSubject] = useState('');
  const [reason, setReason] = useState('');
  const [requested, setRequested] = useState('');

  const mutation = useMutation({
    mutationFn: () =>
      disputeService.open({
        organisationId: session.activeOrganisationId!,
        subject: subject.trim(),
        reason: reason.trim(),
        requestedResolution: requested.trim(),
        contestedValidationId: contestedValidationId ?? null,
        contestedTierHistoryId: contestedTierHistoryId ?? null,
        contestedTaskId: contestedTaskId ?? null,
      }),
    onSuccess: (dispute) => {
      toast.success(t('dispute.open'), dispute.reference);
      void queryClient.invalidateQueries({ queryKey: ['disputes'] });
      setSubject('');
      setReason('');
      setRequested('');
      onClose();
      navigate(`/disputes/${dispute.id}`);
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  const valid = subject.trim().length >= 5 && reason.trim().length >= 20 && requested.trim().length >= 5;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('dispute.open')}
      description="Um auditor independente irá analisar o caso. Nenhuma descida de Tier é aplicada enquanto a disputa estiver aberta."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={mutation.isPending}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            icon={<Scale className="size-4" />}
            disabled={!valid}
            isLoading={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {t('dispute.open')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('dispute.subject')} htmlFor="subject" required>
          <Input
            id="subject"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="Ex.: Contesto a avaliação de qualidade"
            autoFocus
          />
        </Field>

        <Field
          label={t('dispute.reason')}
          htmlFor="reason"
          hint={t('dispute.reasonHint')}
          error={reason.length > 0 && reason.trim().length < 20 ? 'Mínimo 20 caracteres.' : undefined}
          required
        >
          <Textarea
            id="reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={5}
            hasError={reason.length > 0 && reason.trim().length < 20}
          />
        </Field>

        <Field label={t('dispute.requestedResolution')} htmlFor="requested" required>
          <Textarea
            id="requested"
            value={requested}
            onChange={(event) => setRequested(event.target.value)}
            rows={2}
            placeholder="Ex.: Reavaliação da submissão original"
          />
        </Field>
      </div>
    </Modal>
  );
}
