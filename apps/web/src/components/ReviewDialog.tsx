/**
 * Validation dialog.
 *
 * Enforces the explainability contract in the interface: a decision cannot be
 * recorded without a written explanation, and evidence set aside must carry a
 * reason. The database enforces the same rules independently.
 */
import { useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { AlertTriangle, ShieldQuestion } from 'lucide-react';
import type { ConfidenceLevel, EvidenceItem, RiskLevel, ValidationDecision } from '@manifesto/types';
import { toAppError } from '@manifesto/domain';
import { Button, Checkbox, Field, Modal, Select, Textarea, useToast } from '@manifesto/ui';
import { useI18n, type TranslationKey } from '../i18n';
import { validations as validationService } from '../services';
import { ConfidenceBadge } from './ConfidenceBadge';

const DECISIONS: ValidationDecision[] = [
  'approve',
  'approve_with_observations',
  'request_correction',
  'reject',
  'escalate_to_auditor',
  'non_decision',
];

export function ReviewDialog({
  open,
  onClose,
  submissionId,
  taskTitle,
  riskLevel,
  evidenceItems,
  confidence,
  onReviewed,
}: {
  open: boolean;
  onClose: () => void;
  submissionId: string;
  taskTitle: string;
  riskLevel: RiskLevel;
  evidenceItems: EvidenceItem[];
  confidence: ConfidenceLevel;
  onReviewed: () => void;
}): ReactNode {
  const { t } = useI18n();
  const toast = useToast();

  const [decision, setDecision] = useState<ValidationDecision>('approve');
  const [explanation, setExplanation] = useState('');
  const [quality, setQuality] = useState('4');
  const [ignored, setIgnored] = useState<string[]>([]);
  const [ignoredReason, setIgnoredReason] = useState('');

  // Mirrors app.is_high_impact_decision() so the warning appears before submit.
  const isHighImpact = decision === 'reject' || riskLevel === 'high' || riskLevel === 'critical';
  const lowEvidence = confidence === 'insufficient_evidence' || confidence === 'low_confidence';

  const mutation = useMutation({
    mutationFn: () =>
      validationService.review({
        submissionId,
        decision,
        explanation: explanation.trim(),
        qualityScore: decision.startsWith('approve') ? Number(quality) : null,
        evidenceConsidered: evidenceItems.filter((item) => !ignored.includes(item.id)).map((item) => item.id),
        evidenceIgnored: ignored,
        evidenceIgnoredReason: ignored.length > 0 ? ignoredReason.trim() : null,
      }),
    onSuccess: () => {
      toast.success(t('validation.title'), t(`validation.${decision}` as TranslationKey));
      setExplanation('');
      setIgnored([]);
      setIgnoredReason('');
      onReviewed();
      onClose();
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  const explanationValid = explanation.trim().length >= 10;
  const ignoredValid = ignored.length === 0 || ignoredReason.trim().length >= 5;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('validation.reviewSubmission')}
      description={taskTitle}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={mutation.isPending}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={decision === 'reject' ? 'danger' : 'primary'}
            isLoading={mutation.isPending}
            disabled={!explanationValid || !ignoredValid}
            onClick={() => mutation.mutate()}
          >
            {t('validation.title')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-sunken p-3">
          <span className="text-sm font-medium">{t('confidence.label')}:</span>
          <ConfidenceBadge level={confidence} withDisclaimer />
        </div>

        {lowEvidence && (
          <div className="flex gap-3 rounded-lg border border-purple-200 bg-purple-50 p-3 dark:border-purple-900 dark:bg-purple-950/40">
            <ShieldQuestion className="mt-0.5 size-4 shrink-0 text-purple-600 dark:text-purple-400" />
            <p className="text-sm text-purple-800 dark:text-purple-300">
              A evidência é fraca. Uma rejeição nestas condições é recusada pelo sistema e o caso passa a{' '}
              {t('nonDecision.title')}. Considere pedir correção ou evidência adicional.
            </p>
          </div>
        )}

        <Field label={t('validation.decision')} htmlFor="decision" required>
          <Select
            id="decision"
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

        {isHighImpact && (
          <div className="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/40">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                {t('validation.highImpact')}
              </p>
              <p className="mt-0.5 text-sm text-amber-800 dark:text-amber-300">{t('validation.highImpactHint')}</p>
            </div>
          </div>
        )}

        <Field
          label={t('validation.explanation')}
          htmlFor="explanation"
          hint={t('validation.explanationHint')}
          error={explanation.length > 0 && !explanationValid ? 'Mínimo 10 caracteres.' : undefined}
          required
        >
          <Textarea
            id="explanation"
            value={explanation}
            onChange={(event) => setExplanation(event.target.value)}
            rows={4}
            hasError={explanation.length > 0 && !explanationValid}
            autoFocus
          />
        </Field>

        {decision.startsWith('approve') && (
          <Field label={t('validation.qualityScore')} htmlFor="quality">
            <Select id="quality" value={quality} onChange={(event) => setQuality(event.target.value)} className="max-w-40">
              {[1, 2, 3, 4, 5].map((score) => (
                <option key={score} value={score}>
                  {score} / 5
                </option>
              ))}
            </Select>
          </Field>
        )}

        {evidenceItems.length > 0 && (
          <fieldset className="rounded-lg border border-subtle p-3">
            <legend className="px-1 text-sm font-medium">{t('validation.evidenceConsidered')}</legend>
            <p className="mb-2 text-xs text-muted">
              Desmarque a evidência que não foi tida em conta. Terá de explicar porquê.
            </p>
            <div className="space-y-2">
              {evidenceItems.map((item) => (
                <Checkbox
                  key={item.id}
                  id={`evidence-${item.id}`}
                  label={item.label}
                  description={t(`source.${item.source_kind}` as TranslationKey)}
                  checked={!ignored.includes(item.id)}
                  onChange={(event) =>
                    setIgnored((current) =>
                      event.target.checked ? current.filter((id) => id !== item.id) : [...current, item.id],
                    )
                  }
                />
              ))}
            </div>
          </fieldset>
        )}

        {ignored.length > 0 && (
          <Field
            label={t('validation.evidenceIgnoredReason')}
            htmlFor="ignoredReason"
            error={ignoredReason.length > 0 && !ignoredValid ? 'Mínimo 5 caracteres.' : undefined}
            required
          >
            <Textarea
              id="ignoredReason"
              value={ignoredReason}
              onChange={(event) => setIgnoredReason(event.target.value)}
              rows={2}
              hasError={ignoredReason.length > 0 && !ignoredValid}
            />
          </Field>
        )}

        <p className="text-xs text-muted">
          Esta decisão fica permanentemente registada, com o seu nome, e pode ser contestada pelo profissional.
        </p>
      </div>
    </Modal>
  );
}
