/**
 * Dispute detail — the appeal workspace (Workflow 6).
 *
 * The interface enforces the same separation of duties as the database: the
 * claimant and the decision-maker can participate but cannot close the case.
 */
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Icons from 'lucide-react';
import { SEPARATION_OF_DUTIES, toAppError } from '@manifesto/domain';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  Textarea,
  useToast,
} from '@manifesto/ui';
import { useI18n, formatDateTime, type TranslationKey } from '../../i18n';
import { useSession } from '../../app/session';
import { disputes as disputeService } from '../../services';

export default function DisputeDetail(): ReactNode {
  const { disputeId = '' } = useParams();
  const { t, locale } = useI18n();
  const toast = useToast();
  const session = useSession();
  const queryClient = useQueryClient();

  const [message, setMessage] = useState('');
  const [isInternal, setInternal] = useState(false);
  const [resolveOpen, setResolveOpen] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);

  const disputeQuery = useQuery({
    queryKey: ['dispute', disputeId],
    queryFn: () => disputeService.get(disputeId),
  });

  const messagesQuery = useQuery({
    queryKey: ['dispute', disputeId, 'messages'],
    queryFn: () => disputeService.messages(disputeId),
  });

  const resolutionQuery = useQuery({
    queryKey: ['dispute', disputeId, 'resolution'],
    queryFn: () => disputeService.resolution(disputeId),
  });

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['dispute', disputeId] });
    void queryClient.invalidateQueries({ queryKey: ['disputes'] });
  };

  const messageMutation = useMutation({
    mutationFn: () => disputeService.addMessage(disputeId, message.trim(), isInternal),
    onSuccess: () => {
      setMessage('');
      setInternal(false);
      invalidate();
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  if (disputeQuery.isLoading) return <LoadingState rows={6} />;
  const dispute = disputeQuery.data;
  if (!dispute) return <EmptyState title={t('common.noResults')} />;

  const resolution = resolutionQuery.data as Record<string, unknown> | null;
  const isReviewer = dispute.assigned_reviewer_id === session.user?.id;

  const canResolve =
    dispute.status !== 'resolved' &&
    SEPARATION_OF_DUTIES.canResolveDispute(
      { roles: session.roles, isPlatformAdmin: session.isPlatformAdmin, userId: session.user!.id },
      { claimant_id: dispute.claimant_id, respondent_id: dispute.respondent_id },
    );

  const isPartyButNotReviewer =
    session.user?.id === dispute.claimant_id || session.user?.id === dispute.respondent_id;

  return (
    <>
      <PageHeader
        title={dispute.subject}
        description={`${dispute.reference} · ${t(`dispute.status.${dispute.status}` as TranslationKey)}`}
        breadcrumb={
          <Link to="/disputes" className="inline-flex items-center gap-1 text-sm text-muted hover:text-accent">
            <Icons.ChevronLeft className="size-4" />
            {t('dispute.title')}
          </Link>
        }
        actions={
          <>
            {isReviewer && dispute.status !== 'resolved' && (
              <Button variant="secondary" onClick={() => setConflictOpen(true)}>
                {t('dispute.declareConflict')}
              </Button>
            )}
            {canResolve && (
              <Button variant="primary" icon={<Icons.Gavel className="size-4" />} onClick={() => setResolveOpen(true)}>
                {t('dispute.resolve')}
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader title={t('dispute.reason')} />
            <div className="space-y-4 p-5">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{t('dispute.reason')}</h3>
                <p className="mt-1 whitespace-pre-line text-sm text-secondary">{dispute.reason}</p>
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                  {t('dispute.requestedResolution')}
                </h3>
                <p className="mt-1 text-sm text-secondary">{dispute.requested_resolution}</p>
              </div>
            </div>
          </Card>

          {resolution && (
            <Card>
              <CardHeader
                title={t('dispute.resolve')}
                action={
                  <Badge tone={String(resolution.outcome).includes('upheld') ? 'success' : 'neutral'}>
                    {t(`dispute.${resolution.outcome}` as TranslationKey)}
                  </Badge>
                }
              />
              <dl className="space-y-3 p-5 text-sm">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-muted">
                    {t('dispute.originalDecision')}
                  </dt>
                  <dd className="mt-0.5 text-secondary">{String(resolution.original_decision)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-muted">
                    {t('dispute.finalDecision')}
                  </dt>
                  <dd className="mt-0.5 font-medium">{String(resolution.final_decision)}</dd>
                </div>
                {resolution.decisive_evidence ? (
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-muted">
                      {t('dispute.decisiveEvidence')}
                    </dt>
                    <dd className="mt-0.5 text-secondary">{String(resolution.decisive_evidence)}</dd>
                  </div>
                ) : null}
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{t('dispute.reasoning')}</dt>
                  <dd className="mt-0.5 whitespace-pre-line text-secondary">{String(resolution.reasoning)}</dd>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {resolution.tier_corrected ? <Badge tone="success">Tier corrigido</Badge> : null}
                  {resolution.reliability_recalculated ? <Badge tone="success">Fiabilidade recalculada</Badge> : null}
                </div>
              </dl>
            </Card>
          )}

          <Card>
            <CardHeader title={t('dispute.messages')} />
            {(messagesQuery.data ?? []).length === 0 ? (
              <EmptyState title={t('common.noResults')} />
            ) : (
              <ul className="divide-y divide-[rgb(var(--border-subtle))]">
                {(messagesQuery.data ?? []).map((entry) => (
                  <li key={entry.id} className={'px-5 py-3 ' + (entry.is_internal ? 'bg-surface-sunken' : '')}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-muted">
                        {entry.author_id === session.user?.id ? 'Você' : entry.author_id.slice(0, 8)}
                      </span>
                      <span className="text-xs text-muted">{formatDateTime(entry.created_at, locale)}</span>
                    </div>
                    {entry.is_internal && (
                      <Badge tone="neutral" className="mt-1">
                        {t('dispute.internalNote')}
                      </Badge>
                    )}
                    <p className="mt-1 whitespace-pre-line text-sm">{entry.body}</p>
                  </li>
                ))}
              </ul>
            )}

            {dispute.status !== 'resolved' && (
              <div className="space-y-2 border-t border-subtle p-5">
                <Textarea
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  rows={3}
                  placeholder={t('dispute.addMessage')}
                  aria-label={t('dispute.addMessage')}
                />
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={message.trim().length === 0}
                    isLoading={messageMutation.isPending}
                    onClick={() => messageMutation.mutate()}
                  >
                    {t('common.submit')}
                  </Button>
                  {session.can('dispute.review_independently') && (
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={isInternal}
                        onChange={(event) => setInternal(event.target.checked)}
                        className="size-4 rounded border-[rgb(var(--border-strong))]"
                      />
                      {t('dispute.internalNote')}
                    </label>
                  )}
                </div>
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title={t('common.details')} />
            <dl className="space-y-3 p-5 text-sm">
              <div>
                <dt className="text-xs text-muted">{t('dispute.claimant')}</dt>
                <dd>{dispute.claimant_id === session.user?.id ? 'Você' : dispute.claimant_id.slice(0, 8)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t('dispute.respondent')}</dt>
                <dd>{dispute.respondent_id ? dispute.respondent_id.slice(0, 8) : '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t('dispute.reviewer')}</dt>
                <dd>{dispute.assigned_reviewer_id ? dispute.assigned_reviewer_id.slice(0, 8) : '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t('audit.timestamp')}</dt>
                <dd>{formatDateTime(dispute.created_at, locale)}</dd>
              </div>
            </dl>
          </Card>

          {isPartyButNotReviewer && dispute.status !== 'resolved' && (
            <div className="rounded-xl border border-subtle bg-surface-sunken p-4">
              <p className="flex gap-2 text-sm text-muted">
                <Icons.Info className="mt-0.5 size-4 shrink-0" />
                {t('dispute.cannotResolveOwn')}
              </p>
            </div>
          )}
        </div>
      </div>

      <ResolveDialog open={resolveOpen} onClose={() => setResolveOpen(false)} disputeId={disputeId} onResolved={invalidate} />
      <ConflictDialog open={conflictOpen} onClose={() => setConflictOpen(false)} disputeId={disputeId} onDeclared={invalidate} />
    </>
  );
}

function ResolveDialog({
  open,
  onClose,
  disputeId,
  onResolved,
}: {
  open: boolean;
  onClose: () => void;
  disputeId: string;
  onResolved: () => void;
}): ReactNode {
  const { t } = useI18n();
  const toast = useToast();
  const [outcome, setOutcome] = useState('upheld');
  const [finalDecision, setFinalDecision] = useState('');
  const [reasoning, setReasoning] = useState('');
  const [decisiveEvidence, setDecisiveEvidence] = useState('');

  const mutation = useMutation({
    mutationFn: () =>
      disputeService.resolve({
        disputeId,
        outcome,
        finalDecision: finalDecision.trim(),
        reasoning: reasoning.trim(),
        decisiveEvidence: decisiveEvidence.trim() || null,
      }),
    onSuccess: () => {
      toast.success(t('dispute.resolve'));
      onResolved();
      onClose();
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  const valid = finalDecision.trim().length >= 5 && reasoning.trim().length >= 20;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('dispute.resolve')}
      size="lg"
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
        <Field label={t('dispute.outcome')} htmlFor="outcome" required>
          <Select id="outcome" value={outcome} onChange={(event) => setOutcome(event.target.value)}>
            <option value="upheld">{t('dispute.upheld')}</option>
            <option value="partially_upheld">{t('dispute.partially_upheld')}</option>
            <option value="rejected">{t('dispute.rejected')}</option>
            <option value="non_decision">{t('nonDecision.title')}</option>
          </Select>
        </Field>

        <Field label={t('dispute.finalDecision')} htmlFor="final" required>
          <Textarea id="final" value={finalDecision} onChange={(event) => setFinalDecision(event.target.value)} rows={2} />
        </Field>

        <Field label={t('dispute.decisiveEvidence')} htmlFor="decisive" hint={t('common.optional')}>
          <Textarea id="decisive" value={decisiveEvidence} onChange={(event) => setDecisiveEvidence(event.target.value)} rows={2} />
        </Field>

        <Field
          label={t('dispute.reasoning')}
          htmlFor="reasoning"
          hint="Mínimo 20 caracteres. Fica permanentemente registado."
          required
        >
          <Textarea id="reasoning" value={reasoning} onChange={(event) => setReasoning(event.target.value)} rows={4} />
        </Field>

        <p className="text-xs text-muted">
          Se a disputa for procedente, a decisão original é revertida e os indicadores afetados são recalculados
          automaticamente a partir do histórico corrigido.
        </p>
      </div>
    </Modal>
  );
}

function ConflictDialog({
  open,
  onClose,
  disputeId,
  onDeclared,
}: {
  open: boolean;
  onClose: () => void;
  disputeId: string;
  onDeclared: () => void;
}): ReactNode {
  const { t } = useI18n();
  const toast = useToast();
  const [note, setNote] = useState('');

  const mutation = useMutation({
    mutationFn: () => disputeService.declareConflict(disputeId, note.trim()),
    onSuccess: () => {
      toast.success(t('dispute.declareConflict'));
      onDeclared();
      onClose();
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('dispute.declareConflict')}
      description="Será designado outro revisor independente. Se não existir, o caso passa a Não-Decisão."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={mutation.isPending}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={note.trim().length < 5}
            isLoading={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {t('common.confirm')}
          </Button>
        </>
      }
    >
      <Field label={t('dispute.conflictNote')} htmlFor="conflict-note" required>
        <Textarea id="conflict-note" value={note} onChange={(event) => setNote(event.target.value)} rows={3} autoFocus />
      </Field>
    </Modal>
  );
}
