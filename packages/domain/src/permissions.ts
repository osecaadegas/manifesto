/**
 * Centralised permission model.
 *
 * This is the ONLY place where the UI is allowed to ask "may this person do
 * X?". Components must never hardcode a role check.
 *
 * Important: this module mirrors the database policies for the purpose of
 * hiding or disabling controls. It is NOT the enforcement point. Row Level
 * Security and the SECURITY DEFINER functions in supabase/migrations are the
 * enforcement point, and they run even if a client is compromised.
 */
import type { MembershipRole } from '@manifesto/types';

export const PERMISSIONS = [
  // Organisation administration
  'organisation.view',
  'organisation.update',
  'organisation.manage_members',
  'organisation.manage_structure',
  'organisation.manage_roles',
  'organisation.manage_tier_rules',
  'organisation.manage_validation_rules',
  'organisation.manage_billing',
  'organisation.view_analytics',
  'organisation.export_data',

  // Tasks
  'task.view_own',
  'task.view_team',
  'task.view_all',
  'task.create',
  'task.update',
  'task.delete_draft',
  'task.assign',
  'task.accept',
  'task.submit',

  // Evidence
  'evidence.upload',
  'evidence.view_own',
  'evidence.view_all',

  // Validation
  'validation.review',
  'validation.second_review',
  'validation.escalate',
  'validation.open_non_decision',
  'validation.resolve_non_decision',

  // Tier and reliability
  'tier.view_own',
  'tier.view_others',
  'tier.run_review',
  'tier.manual_override',
  'reliability.view_own',
  'reliability.view_others',

  // Workload
  'workload.view_own',
  'workload.view_team',
  'workload.override_limit',
  'workload.manage_limits',

  // Development
  'development.view_own',
  'development.view_mentees',
  'development.manage',

  // Disputes
  'dispute.open',
  'dispute.participate',
  'dispute.review_independently',
  'dispute.resolve',

  // Audit and platform
  'audit.view_organisation',
  'audit.view_own',
  'platform.administer',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/**
 * Base permissions granted by each role, per organisation.
 * A user holding several roles receives the union of their permissions.
 */
const ROLE_PERMISSIONS: Record<MembershipRole, readonly Permission[]> = {
  professional: [
    'organisation.view',
    'task.view_own',
    'task.view_team',
    'task.accept',
    'task.submit',
    'evidence.upload',
    'evidence.view_own',
    'tier.view_own',
    'reliability.view_own',
    'workload.view_own',
    'development.view_own',
    'dispute.open',
    'dispute.participate',
    'audit.view_own',
  ],

  manager: [
    'organisation.view',
    'organisation.manage_structure',
    'organisation.view_analytics',
    'task.view_own',
    'task.view_team',
    'task.view_all',
    'task.create',
    'task.update',
    'task.delete_draft',
    'task.assign',
    'task.accept',
    'task.submit',
    'evidence.upload',
    'evidence.view_own',
    'evidence.view_all',
    'validation.review',
    'validation.second_review',
    'validation.escalate',
    'validation.open_non_decision',
    'tier.view_own',
    'tier.view_others',
    'tier.run_review',
    'reliability.view_own',
    'reliability.view_others',
    'workload.view_own',
    'workload.view_team',
    'workload.override_limit',
    'development.view_own',
    'development.manage',
    'dispute.open',
    'dispute.participate',
    'audit.view_own',
  ],

  auditor: [
    'organisation.view',
    'task.view_all',
    'evidence.view_all',
    'evidence.upload',
    'validation.review',
    'validation.second_review',
    'validation.escalate',
    'validation.open_non_decision',
    'validation.resolve_non_decision',
    'tier.view_own',
    'tier.view_others',
    'reliability.view_own',
    'reliability.view_others',
    'workload.view_team',
    'dispute.participate',
    'dispute.review_independently',
    'dispute.resolve',
    'audit.view_organisation',
    'audit.view_own',
    'organisation.view_analytics',
  ],

  mentor: [
    'organisation.view',
    'task.view_own',
    'task.view_team',
    'tier.view_own',
    'tier.view_others',
    'reliability.view_own',
    'reliability.view_others',
    'development.view_own',
    'development.view_mentees',
    'development.manage',
    'audit.view_own',
  ],

  org_owner: [
    'organisation.view',
    'organisation.update',
    'organisation.manage_members',
    'organisation.manage_structure',
    'organisation.manage_roles',
    'organisation.manage_tier_rules',
    'organisation.manage_validation_rules',
    'organisation.manage_billing',
    'organisation.view_analytics',
    'organisation.export_data',
    'task.view_own',
    'task.view_team',
    'task.view_all',
    'task.create',
    'task.update',
    'task.delete_draft',
    'task.assign',
    'task.accept',
    'task.submit',
    'evidence.upload',
    'evidence.view_own',
    'evidence.view_all',
    'validation.review',
    'validation.second_review',
    'validation.escalate',
    'validation.open_non_decision',
    'validation.resolve_non_decision',
    'tier.view_own',
    'tier.view_others',
    'tier.run_review',
    'tier.manual_override',
    'reliability.view_own',
    'reliability.view_others',
    'workload.view_own',
    'workload.view_team',
    'workload.override_limit',
    'workload.manage_limits',
    'development.view_own',
    'development.manage',
    'dispute.open',
    'dispute.participate',
    'dispute.resolve',
    'audit.view_organisation',
    'audit.view_own',
  ],

  super_admin: [...PERMISSIONS],
};

/** Every permission held by a set of roles in one organisation. */
export function permissionsForRoles(roles: readonly MembershipRole[]): Set<Permission> {
  const result = new Set<Permission>();
  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role] ?? []) {
      result.add(permission);
    }
  }
  return result;
}

export interface PermissionContext {
  readonly roles: readonly MembershipRole[];
  readonly isPlatformAdmin?: boolean;
}

export function can(context: PermissionContext, permission: Permission): boolean {
  if (context.isPlatformAdmin) return true;
  return permissionsForRoles(context.roles).has(permission);
}

export function canAny(context: PermissionContext, permissions: readonly Permission[]): boolean {
  return permissions.some((p) => can(context, p));
}

export function canAll(context: PermissionContext, permissions: readonly Permission[]): boolean {
  return permissions.every((p) => can(context, p));
}

/**
 * Separation-of-duties rules that no role can override.
 * These exist independently of the permission table because they depend on
 * *who* the actor is relative to the record, not on their role.
 */
export const SEPARATION_OF_DUTIES = {
  /** Nobody validates their own submission. */
  canReviewSubmission(context: PermissionContext & { userId: string }, submittedBy: string): boolean {
    if (context.userId === submittedBy) return false;
    return can(context, 'validation.review');
  },

  /** A second review must come from a different person. */
  canSecondReview(context: PermissionContext & { userId: string }, firstReviewerId: string): boolean {
    if (context.userId === firstReviewerId) return false;
    return can(context, 'validation.second_review');
  },

  /** The author of a contested decision may never close the appeal, nor may the claimant. */
  canResolveDispute(
    context: PermissionContext & { userId: string },
    dispute: { claimant_id: string; respondent_id: string | null; conflictDeclared?: boolean },
  ): boolean {
    if (context.userId === dispute.claimant_id) return false;
    if (dispute.respondent_id && context.userId === dispute.respondent_id) return false;
    if (dispute.conflictDeclared) return false;
    return can(context, 'dispute.resolve');
  },
} as const;

/** Navigation entry visible to a role. Keeps routes centralised. */
export interface NavigationItem {
  readonly path: string;
  readonly labelKey: string;
  readonly icon: string;
  readonly permission?: Permission;
}

export const NAVIGATION: readonly NavigationItem[] = [
  { path: '/', labelKey: 'nav.overview', icon: 'layout-dashboard' },
  { path: '/tasks', labelKey: 'nav.tasks', icon: 'clipboard-list', permission: 'task.view_own' },
  { path: '/validations', labelKey: 'nav.validations', icon: 'check-circle', permission: 'validation.review' },
  { path: '/team', labelKey: 'nav.team', icon: 'users', permission: 'workload.view_team' },
  { path: '/skills', labelKey: 'nav.skills', icon: 'award' },
  { path: '/development', labelKey: 'nav.development', icon: 'trending-up', permission: 'development.view_own' },
  { path: '/tier', labelKey: 'nav.tier', icon: 'bar-chart-3', permission: 'tier.view_own' },
  { path: '/workload', labelKey: 'nav.workload', icon: 'gauge', permission: 'workload.view_own' },
  { path: '/disputes', labelKey: 'nav.disputes', icon: 'scale' },
  { path: '/review-queue', labelKey: 'nav.reviewQueue', icon: 'search-check', permission: 'dispute.review_independently' },
  { path: '/analytics', labelKey: 'nav.analytics', icon: 'line-chart', permission: 'organisation.view_analytics' },
  { path: '/members', labelKey: 'nav.members', icon: 'user-cog', permission: 'organisation.manage_members' },
  { path: '/organisation', labelKey: 'nav.organisation', icon: 'building-2', permission: 'organisation.update' },
  { path: '/audit', labelKey: 'nav.audit', icon: 'scroll-text', permission: 'audit.view_organisation' },
  { path: '/platform', labelKey: 'nav.platform', icon: 'shield', permission: 'platform.administer' },
  { path: '/profile', labelKey: 'nav.profile', icon: 'user' },
  { path: '/settings', labelKey: 'nav.settings', icon: 'settings' },
];

export function visibleNavigation(context: PermissionContext): NavigationItem[] {
  return NAVIGATION.filter((item) => !item.permission || can(context, item.permission));
}
