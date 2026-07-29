/**
 * Task lifecycle rules.
 *
 * Mirrors app.task_transition_allowed() in supabase/migrations/0008_tasks.sql.
 * The database is authoritative; this copy lets the UI disable impossible
 * actions instead of letting the user discover them through an error.
 *
 * The parity between the two is asserted by a test, so they cannot drift.
 */
import type { TaskStatus } from '@manifesto/types';

export const TASK_TRANSITIONS: Readonly<Record<TaskStatus, readonly TaskStatus[]>> = {
  draft: ['scheduled', 'assigned', 'cancelled'],
  scheduled: ['assigned', 'cancelled', 'draft'],
  assigned: ['accepted', 'in_progress', 'blocked', 'cancelled', 'scheduled'],
  accepted: ['in_progress', 'blocked', 'cancelled'],
  in_progress: ['submitted', 'blocked', 'cancelled'],
  blocked: ['in_progress', 'accepted', 'cancelled'],
  submitted: ['under_review', 'correction_requested', 'non_decision', 'disputed'],
  under_review: ['validated', 'rejected', 'correction_requested', 'non_decision', 'disputed'],
  correction_requested: ['in_progress', 'submitted', 'cancelled'],
  rejected: ['disputed', 'archived', 'in_progress'],
  validated: ['disputed', 'archived'],
  non_decision: ['under_review', 'validated', 'rejected', 'disputed'],
  disputed: ['under_review', 'validated', 'rejected', 'non_decision'],
  cancelled: ['archived'],
  archived: [],
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return TASK_TRANSITIONS[from].includes(to);
}

/** Statuses in which the assignee is expected to act. */
export const WORKER_ACTIONABLE: readonly TaskStatus[] = [
  'assigned',
  'accepted',
  'in_progress',
  'blocked',
  'correction_requested',
];

/** Statuses in which a reviewer is expected to act. */
export const REVIEWER_ACTIONABLE: readonly TaskStatus[] = ['submitted', 'under_review'];

/** Statuses that mean the task is finished, one way or another. */
export const TERMINAL_STATUSES: readonly TaskStatus[] = ['validated', 'cancelled', 'archived'];

export function isOverdue(task: { due_at: string | null; status: TaskStatus }, now = new Date()): boolean {
  if (!task.due_at) return false;
  if (TERMINAL_STATUSES.includes(task.status)) return false;
  return new Date(task.due_at).getTime() < now.getTime();
}

/** Semantic colour token for a status. Keeps status colours consistent. */
export function taskStatusTone(
  status: TaskStatus,
): 'neutral' | 'info' | 'progress' | 'warning' | 'success' | 'danger' | 'caution' {
  switch (status) {
    case 'draft':
    case 'scheduled':
    case 'archived':
      return 'neutral';
    case 'assigned':
    case 'accepted':
      return 'info';
    case 'in_progress':
    case 'submitted':
    case 'under_review':
      return 'progress';
    case 'blocked':
    case 'correction_requested':
      return 'warning';
    case 'validated':
      return 'success';
    case 'rejected':
    case 'cancelled':
      return 'danger';
    case 'disputed':
    case 'non_decision':
      return 'caution';
    default:
      return 'neutral';
  }
}
