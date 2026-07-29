/** Organisation members: roster, invitations and audited role changes. */
import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus, Copy, Check } from 'lucide-react';
import { MEMBERSHIP_ROLES } from '@manifesto/types';
import { toAppError } from '@manifesto/domain';
import { Badge, Button, Card, DataTable, EmptyState, Field, Input, LoadingState, Modal, PageHeader, Select, Textarea, useToast } from '@manifesto/ui';
import { useI18n, formatDate, type TranslationKey } from '../i18n';
import { useSession } from '../app/session';
import { organisations } from '../services';

export default function Members(): ReactNode {
  const { t, locale } = useI18n();
  const session = useSession();
  const organisationId = session.activeOrganisationId!;
  const [inviteOpen, setInviteOpen] = useState(false);
  const [roleChange, setRoleChange] = useState<{ id: string; name: string; role: string } | null>(null);

  const query = useQuery({
    queryKey: ['organisation', organisationId, 'members-with-profiles'],
    queryFn: async () => {
      const members = await organisations.members(organisationId);
      const profiles = await organisations.profiles(members.map((m) => m.user_id).filter(Boolean));
      return members.map((member) => ({ ...member, profile: profiles.find((p) => p.id === member.user_id) }));
    },
  });

  return (
    <>
      <PageHeader
        title={t('organisation.members')}
        description={`${query.data?.length ?? 0} ${t('organisation.members').toLowerCase()}`}
        actions={<Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setInviteOpen(true)}>{t('organisation.invite')}</Button>}
      />

      <Card>
        {query.isLoading ? <LoadingState rows={6} /> : (
          <DataTable
            rows={query.data ?? []}
            getRowKey={(row) => row.id}
            caption={t('organisation.members')}
            emptyState={<EmptyState title={t('common.noResults')} />}
            columns={[
              { key: 'name', header: t('auth.displayName'),
                render: (row) => (
                  <div className="min-w-0">
                    <p className="truncate font-medium">{row.profile?.display_name ?? '—'}</p>
                    <p className="truncate font-mono text-xs text-muted">{row.profile?.technical_id}</p>
                  </div>
                ) },
              { key: 'role', header: t('organisation.role'),
                render: (row) => <Badge tone={row.role === 'org_owner' ? 'info' : row.role === 'auditor' ? 'caution' : 'neutral'}>{t(`role.${row.role}` as TranslationKey)}</Badge> },
              { key: 'title', header: 'Função', hideOnMobile: true, render: (row) => <span className="text-sm text-muted">{row.job_title ?? '—'}</span> },
              { key: 'joined', header: 'Desde', hideOnMobile: true, render: (row) => <span className="text-sm text-muted">{formatDate(row.joined_at, locale)}</span> },
              { key: 'actions', header: '', align: 'right',
                render: (row) => (
                  <Button size="sm" variant="ghost" onClick={() => setRoleChange({ id: row.id, name: row.profile?.display_name ?? '', role: row.role })}>
                    {t('organisation.changeRole')}
                  </Button>
                ) },
            ]}
          />
        )}
      </Card>

      <InviteDialog open={inviteOpen} onClose={() => setInviteOpen(false)} organisationId={organisationId} />
      {roleChange && <RoleDialog member={roleChange} onClose={() => setRoleChange(null)} />}
    </>
  );
}

function InviteDialog({ open, onClose, organisationId }: { open: boolean; onClose: () => void; organisationId: string }): ReactNode {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('professional');
  const [jobTitle, setJobTitle] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const mutation = useMutation({
    mutationFn: () => organisations.invite(organisationId, email.trim(), role, jobTitle.trim() || undefined),
    onSuccess: (result) => {
      setToken(result.token);
      void queryClient.invalidateQueries({ queryKey: ['organisation'] });
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  const close = (): void => { setToken(null); setEmail(''); setJobTitle(''); setCopied(false); onClose(); };

  return (
    <Modal open={open} onClose={close} title={t('organisation.invite')}
      footer={token ? <Button variant="primary" onClick={close}>{t('common.close')}</Button> : (
        <>
          <Button variant="ghost" onClick={close}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={!email.includes('@')} isLoading={mutation.isPending} onClick={() => mutation.mutate()}>{t('organisation.invite')}</Button>
        </>
      )}>
      {token ? (
        <div className="space-y-3">
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{t('organisation.inviteSent')}</p>
          <p className="text-sm text-muted">{t('organisation.inviteLinkHint')}</p>
          <div className="flex gap-2">
            <Input readOnly value={token} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
            <Button variant="secondary" icon={copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              onClick={() => { void navigator.clipboard.writeText(token); setCopied(true); }}>
              {copied ? t('common.copied') : t('common.copy')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <Field label={t('auth.email')} htmlFor="invite-email" required>
            <Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </Field>
          <Field label={t('organisation.role')} htmlFor="invite-role" required>
            <Select id="invite-role" value={role} onChange={(e) => setRole(e.target.value)}>
              {MEMBERSHIP_ROLES.filter((r) => r !== 'super_admin').map((r) => (
                <option key={r} value={r}>{t(`role.${r}` as TranslationKey)}</option>
              ))}
            </Select>
          </Field>
          <Field label="Função" htmlFor="invite-title" hint={t('common.optional')}>
            <Input id="invite-title" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
          </Field>
        </div>
      )}
    </Modal>
  );
}

function RoleDialog({ member, onClose }: { member: { id: string; name: string; role: string }; onClose: () => void }): ReactNode {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [role, setRole] = useState(member.role);
  const [reason, setReason] = useState('');

  const mutation = useMutation({
    mutationFn: () => organisations.changeRole(member.id, role, reason.trim()),
    onSuccess: () => {
      toast.success(t('organisation.changeRole'));
      void queryClient.invalidateQueries({ queryKey: ['organisation'] });
      onClose();
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  return (
    <Modal open onClose={onClose} title={t('organisation.changeRole')} description={member.name}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={reason.trim().length < 5} isLoading={mutation.isPending} onClick={() => mutation.mutate()}>{t('common.confirm')}</Button>
        </>
      }>
      <div className="space-y-4">
        <Field label={t('organisation.role')} htmlFor="new-role" required>
          <Select id="new-role" value={role} onChange={(e) => setRole(e.target.value)}>
            {MEMBERSHIP_ROLES.filter((r) => r !== 'super_admin').map((r) => (
              <option key={r} value={r}>{t(`role.${r}` as TranslationKey)}</option>
            ))}
          </Select>
        </Field>
        <Field label={t('organisation.changeRoleReason')} htmlFor="role-reason" hint="Fica registado no log de auditoria." required>
          <Textarea id="role-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
        </Field>
      </div>
    </Modal>
  );
}
