/**
 * Skills Atómicas: the personal matrix and the organisation catalogue.
 * Self-declared skills are always visually distinct from validated ones.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, Plus, Search } from 'lucide-react';
import type { ProfessionalSkillStatus } from '@manifesto/types';
import { toAppError } from '@manifesto/domain';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  LoadingState,
  PageHeader,
  Timeline,
  useToast,
} from '@manifesto/ui';
import { useI18n, formatDate, type TranslationKey } from '../i18n';
import { useSession } from '../app/session';
import { skills as skillService } from '../services';

const STATUS_TONE: Record<ProfessionalSkillStatus, 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'caution'> = {
  not_assessed: 'neutral',
  in_development: 'info',
  demonstrated: 'info',
  validated: 'success',
  advanced: 'success',
  expired: 'warning',
  disputed: 'caution',
};

export default function Skills(): ReactNode {
  const { t, locale } = useI18n();
  const toast = useToast();
  const session = useSession();
  const queryClient = useQueryClient();
  const organisationId = session.activeOrganisationId!;
  const userId = session.user!.id;
  const [search, setSearch] = useState('');

  const catalogueQuery = useQuery({
    queryKey: ['skills', organisationId],
    queryFn: () => skillService.catalogue(organisationId),
  });

  const mineQuery = useQuery({
    queryKey: ['skills', organisationId, userId],
    queryFn: () => skillService.forUser(organisationId, userId),
  });

  const historyQuery = useQuery({
    queryKey: ['skills', organisationId, userId, 'history'],
    queryFn: () => skillService.history(organisationId, userId),
  });

  const declareMutation = useMutation({
    mutationFn: (skillId: string) => skillService.declare(organisationId, skillId),
    onSuccess: () => {
      toast.success(t('skill.declare'), t('skill.declareHint'));
      void queryClient.invalidateQueries({ queryKey: ['skills'] });
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  // Memoised so the derived values below keep a stable identity between renders.
  const catalogue = useMemo(() => catalogueQuery.data ?? [], [catalogueQuery.data]);
  const mine = useMemo(() => mineQuery.data ?? [], [mineQuery.data]);
  const byId = useMemo(() => new Map(catalogue.map((skill) => [skill.id, skill])), [catalogue]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return catalogue;
    return catalogue.filter((skill) => skill.name.toLowerCase().includes(term));
  }, [catalogue, search]);

  const mineByStatus = useMemo(() => {
    const groups: Record<string, typeof mine> = {};
    for (const skill of mine) {
      (groups[skill.status] ??= []).push(skill);
    }
    return groups;
  }, [mine]);

  return (
    <>
      <PageHeader title={t('skill.title')} description={t('skill.matrix')} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader title={t('skill.matrix')} description={`${mine.length} competências`} />
            {mineQuery.isLoading ? (
              <LoadingState rows={4} />
            ) : mine.length === 0 ? (
              <EmptyState icon={<Award className="size-8" />} title={t('skill.noSkills')} />
            ) : (
              <div className="space-y-4 p-5">
                {Object.entries(mineByStatus).map(([status, items]) => (
                  <div key={status}>
                    <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
                      {t(`skill.status.${status}` as TranslationKey)}
                      <span className="tabular-nums">({items.length})</span>
                    </h3>
                    <ul className="space-y-1.5">
                      {items.map((skill) => {
                        const definition = byId.get(skill.skill_id);
                        return (
                          <li
                            key={skill.id}
                            className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-sunken px-3 py-2"
                          >
                            <span className="min-w-0 flex-1 truncate text-sm">
                              {definition?.name ?? skill.skill_id.slice(0, 8)}
                            </span>
                            {skill.is_self_declared && <Badge tone="neutral">{t('profile.provenance.self_declared')}</Badge>}
                            <Badge tone={STATUS_TONE[skill.status]}>
                              {t(`skill.status.${skill.status}` as TranslationKey)}
                            </Badge>
                            {skill.expires_at && (
                              <span className="text-xs text-muted">
                                {t('skill.validity')}: {formatDate(skill.expires_at, locale)}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title={t('common.history')} />
            <div className="p-5">
              {(historyQuery.data ?? []).length === 0 ? (
                <EmptyState title={t('common.noResults')} />
              ) : (
                <Timeline
                  entries={(historyQuery.data ?? []).slice(0, 15).map((entry) => ({
                    id: entry.id,
                    title: `${byId.get(entry.skill_id)?.name ?? entry.skill_id.slice(0, 8)} — ${t(
                      `skill.status.${entry.new_status}` as TranslationKey,
                    )}`,
                    description: entry.reason,
                    timestamp: entry.created_at,
                    tone: STATUS_TONE[entry.new_status as ProfessionalSkillStatus],
                  }))}
                />
              )}
            </div>
          </Card>
        </div>

        <Card>
          <CardHeader title={t('skill.atomic')} description={`${catalogue.length} no catálogo`} />
          <div className="p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('common.search')}
                aria-label={t('common.search')}
                className="pl-9"
              />
            </div>
          </div>
          <ul className="max-h-[32rem] divide-y divide-[rgb(var(--border-subtle))] overflow-y-auto">
            {filtered.map((skill) => {
              const owned = mine.find((m) => m.skill_id === skill.id);
              return (
                <li key={skill.id} className="px-5 py-3">
                  <p className="text-sm font-medium">{skill.name}</p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-muted">{skill.description}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <Badge tone="neutral">
                      {t('skill.difficulty')} {skill.difficulty}/5
                    </Badge>
                    {skill.requires_independent_auditor && <Badge tone="caution">Auditor</Badge>}
                    {owned ? (
                      <Badge tone={STATUS_TONE[owned.status]}>
                        {t(`skill.status.${owned.status}` as TranslationKey)}
                      </Badge>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Plus className="size-3.5" />}
                        disabled={declareMutation.isPending}
                        onClick={() => declareMutation.mutate(skill.id)}
                      >
                        {t('skill.declare')}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    </>
  );
}
