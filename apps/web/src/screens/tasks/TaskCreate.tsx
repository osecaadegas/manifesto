/**
 * Create a task: title, expectations, evidence requirements and skills.
 * Validation mirrors the database CHECK constraints via the shared schema.
 */
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ChevronLeft, Plus, X } from 'lucide-react';
import { EVIDENCE_KINDS, type EvidenceKind, type EvidenceRequirement } from '@manifesto/types';
import { taskSchema, toAppError, type TaskInput } from '@manifesto/domain';
import { Button, Card, CardHeader, Field, Input, PageHeader, Select, Textarea, useToast } from '@manifesto/ui';
import { useI18n, type TranslationKey } from '../../i18n';
import { useSession } from '../../app/session';
import { organisations, skills as skillService, tasks as taskService } from '../../services';

export default function TaskCreate(): ReactNode {
  const { t } = useI18n();
  const toast = useToast();
  const session = useSession();
  const navigate = useNavigate();
  const organisationId = session.activeOrganisationId!;

  const [requirements, setRequirements] = useState<EvidenceRequirement[]>([
    { kind: 'photo', label: 'Registo fotográfico', mandatory: true },
  ]);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);

  const form = useForm<TaskInput>({
    resolver: zodResolver(taskSchema),
    defaultValues: {
      title: '',
      description: '',
      priority: 'normal',
      riskLevel: 'low',
      requiredValidations: 1,
      requiresIndependentAuditor: false,
      evidenceRequirements: [],
      skillIds: [],
      tags: [],
    },
  });

  const departmentsQuery = useQuery({
    queryKey: ['organisation', organisationId, 'departments'],
    queryFn: () => organisations.departments(organisationId),
  });

  const teamsQuery = useQuery({
    queryKey: ['organisation', organisationId, 'teams'],
    queryFn: () => organisations.teams(organisationId),
  });

  const skillsQuery = useQuery({
    queryKey: ['skills', organisationId],
    queryFn: () => skillService.catalogue(organisationId),
  });

  const mutation = useMutation({
    mutationFn: async (values: TaskInput) => {
      const task = await taskService.create(organisationId, {
        title: values.title,
        description: values.description,
        expected_result: values.expectedResult || null,
        instructions: values.instructions || null,
        manager_notes: values.managerNotes || null,
        department_id: values.departmentId || null,
        team_id: values.teamId || null,
        priority: values.priority,
        risk_level: values.riskLevel,
        starts_at: values.startsAt || null,
        due_at: values.dueAt || null,
        estimated_hours: values.estimatedHours ?? null,
        max_hours: values.maxHours ?? null,
        evidence_requirements: JSON.stringify(requirements),
        required_validations: values.requiredValidations,
        requires_independent_auditor: values.requiresIndependentAuditor,
        status: 'draft',
        created_by: session.user!.id,
      });

      if (selectedSkills.length > 0) {
        await taskService.setSkills(task.id, selectedSkills);
      }
      return task;
    },
    onSuccess: (task) => {
      toast.success(t('task.newTask'), task.reference);
      navigate(`/tasks/${task.id}`);
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  return (
    <>
      <PageHeader
        title={t('task.newTask')}
        breadcrumb={
          <button
            type="button"
            onClick={() => navigate('/tasks')}
            className="inline-flex items-center gap-1 text-sm text-muted hover:text-accent"
          >
            <ChevronLeft className="size-4" />
            {t('task.tasks')}
          </button>
        }
      />

      <form
        onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
        className="grid gap-4 lg:grid-cols-3"
        noValidate
      >
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader title={t('common.details')} />
            <div className="space-y-4 p-5">
              <Field label={t('task.taskTitle')} htmlFor="title" error={form.formState.errors.title?.message} required>
                <Input id="title" autoFocus hasError={Boolean(form.formState.errors.title)} {...form.register('title')} />
              </Field>

              <Field label={t('task.description')} htmlFor="description">
                <Textarea id="description" rows={4} {...form.register('description')} />
              </Field>

              <Field label={t('task.expectedResult')} htmlFor="expectedResult">
                <Textarea id="expectedResult" rows={2} {...form.register('expectedResult')} />
              </Field>

              <Field label={t('task.instructions')} htmlFor="instructions" hint="Visível para quem executa a tarefa.">
                <Textarea id="instructions" rows={3} {...form.register('instructions')} />
              </Field>

              <Field label={t('task.managerNotes')} htmlFor="managerNotes" hint={t('task.managerNotesHint')}>
                <Textarea id="managerNotes" rows={2} {...form.register('managerNotes')} />
              </Field>
            </div>
          </Card>

          <Card>
            <CardHeader
              title={t('task.requiredEvidence')}
              description="Define o que é necessário para validar o trabalho."
              action={
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  icon={<Plus className="size-3.5" />}
                  onClick={() =>
                    setRequirements((current) => [...current, { kind: 'document', label: '', mandatory: true }])
                  }
                >
                  {t('common.create')}
                </Button>
              }
            />
            <ul className="divide-y divide-[rgb(var(--border-subtle))]">
              {requirements.map((requirement, index) => (
                <li key={index} className="flex flex-wrap items-end gap-2 px-5 py-3">
                  <div className="w-40">
                    <Select
                      aria-label={t('evidence.kind')}
                      value={requirement.kind}
                      onChange={(event) =>
                        setRequirements((current) =>
                          current.map((item, i) =>
                            i === index ? { ...item, kind: event.target.value as EvidenceKind } : item,
                          ),
                        )
                      }
                    >
                      {EVIDENCE_KINDS.map((kind) => (
                        <option key={kind} value={kind}>
                          {t(`evidence.${kind}` as TranslationKey)}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <Input
                    aria-label={t('evidence.label')}
                    className="min-w-40 flex-1"
                    placeholder={t('evidence.label')}
                    value={requirement.label}
                    onChange={(event) =>
                      setRequirements((current) =>
                        current.map((item, i) => (i === index ? { ...item, label: event.target.value } : item)),
                      )
                    }
                  />
                  <label className="flex items-center gap-1.5 text-sm">
                    <input
                      type="checkbox"
                      checked={requirement.mandatory}
                      onChange={(event) =>
                        setRequirements((current) =>
                          current.map((item, i) => (i === index ? { ...item, mandatory: event.target.checked } : item)),
                        )
                      }
                      className="size-4 rounded border-[rgb(var(--border-strong))]"
                    />
                    {t('common.required')}
                  </label>
                  <button
                    type="button"
                    onClick={() => setRequirements((current) => current.filter((_, i) => i !== index))}
                    className="rounded p-1.5 text-muted hover:bg-surface-sunken hover:text-rose-600"
                    aria-label={t('common.delete')}
                  >
                    <X className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title={t('common.details')} />
            <div className="space-y-4 p-5">
              <Field label={t('task.priority')} htmlFor="priority">
                <Select id="priority" {...form.register('priority')}>
                  {(['low', 'normal', 'high', 'urgent'] as const).map((value) => (
                    <option key={value} value={value}>
                      {t(`priority.${value}` as TranslationKey)}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label={t('task.riskLevel')} htmlFor="riskLevel" hint="Risco elevado exige segunda revisão.">
                <Select id="riskLevel" {...form.register('riskLevel')}>
                  {(['low', 'medium', 'high', 'critical'] as const).map((value) => (
                    <option key={value} value={value}>
                      {t(`risk.${value}` as TranslationKey)}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label={t('task.department')} htmlFor="departmentId">
                <Select id="departmentId" {...form.register('departmentId')}>
                  <option value="">{t('common.none')}</option>
                  {(departmentsQuery.data ?? []).map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label={t('task.team')} htmlFor="teamId">
                <Select id="teamId" {...form.register('teamId')}>
                  <option value="">{t('common.none')}</option>
                  {(teamsQuery.data ?? []).map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label={t('task.deadline')} htmlFor="dueAt" error={form.formState.errors.dueAt?.message}>
                <Input id="dueAt" type="datetime-local" {...form.register('dueAt')} />
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field label={t('task.estimatedEffort')} htmlFor="estimatedHours">
                  <Input
                    id="estimatedHours"
                    type="number"
                    min={0}
                    step={0.5}
                    {...form.register('estimatedHours', { valueAsNumber: true })}
                  />
                </Field>
                <Field
                  label={t('task.maxEffort')}
                  htmlFor="maxHours"
                  error={form.formState.errors.maxHours?.message}
                >
                  <Input
                    id="maxHours"
                    type="number"
                    min={0}
                    step={0.5}
                    {...form.register('maxHours', { valueAsNumber: true })}
                  />
                </Field>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title={t('task.associatedSkills')} description="Validar esta tarefa contribui para estas competências." />
            <div className="max-h-64 overflow-y-auto p-5">
              <div className="space-y-1.5">
                {(skillsQuery.data ?? []).map((skill) => (
                  <label key={skill.id} className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={selectedSkills.includes(skill.id)}
                      onChange={(event) =>
                        setSelectedSkills((current) =>
                          event.target.checked ? [...current, skill.id] : current.filter((id) => id !== skill.id),
                        )
                      }
                      className="mt-0.5 size-4 rounded border-[rgb(var(--border-strong))]"
                    />
                    <span className="min-w-0 truncate">{skill.name}</span>
                  </label>
                ))}
              </div>
            </div>
          </Card>

          <Button type="submit" variant="primary" fullWidth size="lg" isLoading={mutation.isPending}>
            {t('common.create')}
          </Button>
        </div>
      </form>
    </>
  );
}
