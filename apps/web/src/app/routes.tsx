/**
 * Centralised routes.
 *
 * Every path in the product is declared here, in one place, so navigation,
 * deep links and the future mobile app share the same map. Screens are lazy
 * loaded to keep the initial bundle small.
 */
import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, Navigate, Outlet } from 'react-router-dom';
import { LoadingState } from '@manifesto/ui';
import type { Permission } from '@manifesto/domain';
import { AppShell } from './AppShell';
import { useSession } from './session';
import { ErrorBoundary } from '../components/ErrorBoundary';

const SignIn = lazy(() => import('../screens/auth/SignIn'));
const SignUp = lazy(() => import('../screens/auth/SignUp'));
const Onboarding = lazy(() => import('../screens/auth/Onboarding'));
const SharedProfile = lazy(() => import('../screens/SharedProfile'));

const Overview = lazy(() => import('../screens/Overview'));
const TaskList = lazy(() => import('../screens/tasks/TaskList'));
const TaskDetail = lazy(() => import('../screens/tasks/TaskDetail'));
const TaskCreate = lazy(() => import('../screens/tasks/TaskCreate'));
const ValidationQueue = lazy(() => import('../screens/validations/ValidationQueue'));
const TeamScreen = lazy(() => import('../screens/Team'));
const SkillsScreen = lazy(() => import('../screens/Skills'));
const DevelopmentScreen = lazy(() => import('../screens/Development'));
const TierScreen = lazy(() => import('../screens/TierAndReliability'));
const WorkloadScreen = lazy(() => import('../screens/Workload'));
const DisputeList = lazy(() => import('../screens/disputes/DisputeList'));
const DisputeDetail = lazy(() => import('../screens/disputes/DisputeDetail'));
const ReviewQueue = lazy(() => import('../screens/ReviewQueue'));
const Analytics = lazy(() => import('../screens/Analytics'));
const Members = lazy(() => import('../screens/Members'));
const OrganisationSettings = lazy(() => import('../screens/OrganisationSettings'));
const AuditLog = lazy(() => import('../screens/AuditLog'));
const PlatformAdmin = lazy(() => import('../screens/PlatformAdmin'));
const ProfileScreen = lazy(() => import('../screens/Profile'));
const SettingsScreen = lazy(() => import('../screens/Settings'));
const NotFound = lazy(() => import('../screens/NotFound'));

function Loading(): ReactNode {
  return (
    <div className="mx-auto max-w-3xl p-6">
      <LoadingState rows={5} />
    </div>
  );
}

/** Blocks unauthenticated access and routes first-time users to onboarding. */
function RequireAuth(): ReactNode {
  const session = useSession();

  if (session.status === 'loading') return <Loading />;
  if (session.status === 'signed-out') return <Navigate to="/sign-in" replace />;
  if (session.needsOnboarding) return <Navigate to="/onboarding" replace />;
  if (!session.activeOrganisationId) return <Navigate to="/onboarding" replace />;

  return <AppShell />;
}

/** Hides a route the current role has no permission for. */
function RequirePermission({ permission }: { permission: Permission }): ReactNode {
  const session = useSession();
  if (!session.can(permission)) return <Navigate to="/" replace />;
  return <Outlet />;
}

function PublicOnly({ children }: { children: ReactNode }): ReactNode {
  const session = useSession();
  if (session.status === 'loading') return <Loading />;
  if (session.status === 'signed-in') return <Navigate to="/" replace />;
  return <>{children}</>;
}

const withSuspense = (element: ReactNode): ReactNode => (
  <ErrorBoundary>
    <Suspense fallback={<Loading />}>{element}</Suspense>
  </ErrorBoundary>
);

export const router = createBrowserRouter([
  {
    path: '/sign-in',
    element: withSuspense(
      <PublicOnly>
        <SignIn />
      </PublicOnly>,
    ),
  },
  {
    path: '/sign-up',
    element: withSuspense(
      <PublicOnly>
        <SignUp />
      </PublicOnly>,
    ),
  },
  {
    path: '/onboarding',
    element: withSuspense(<Onboarding />),
  },
  {
    // Public, token-gated professional profile.
    path: '/p/:token',
    element: withSuspense(<SharedProfile />),
  },
  {
    path: '/',
    element: <RequireAuth />,
    children: [
      { index: true, element: withSuspense(<Overview />) },

      { path: 'tasks', element: withSuspense(<TaskList />) },
      { path: 'tasks/new', element: withSuspense(<TaskCreate />) },
      { path: 'tasks/:taskId', element: withSuspense(<TaskDetail />) },

      {
        element: <RequirePermission permission="validation.review" />,
        children: [{ path: 'validations', element: withSuspense(<ValidationQueue />) }],
      },
      {
        element: <RequirePermission permission="workload.view_team" />,
        children: [{ path: 'team', element: withSuspense(<TeamScreen />) }],
      },

      { path: 'skills', element: withSuspense(<SkillsScreen />) },
      { path: 'development', element: withSuspense(<DevelopmentScreen />) },
      { path: 'tier', element: withSuspense(<TierScreen />) },
      { path: 'workload', element: withSuspense(<WorkloadScreen />) },
      { path: 'disputes', element: withSuspense(<DisputeList />) },
      { path: 'disputes/:disputeId', element: withSuspense(<DisputeDetail />) },

      {
        element: <RequirePermission permission="dispute.review_independently" />,
        children: [{ path: 'review-queue', element: withSuspense(<ReviewQueue />) }],
      },
      {
        element: <RequirePermission permission="organisation.view_analytics" />,
        children: [{ path: 'analytics', element: withSuspense(<Analytics />) }],
      },
      {
        element: <RequirePermission permission="organisation.manage_members" />,
        children: [{ path: 'members', element: withSuspense(<Members />) }],
      },
      {
        element: <RequirePermission permission="organisation.update" />,
        children: [{ path: 'organisation', element: withSuspense(<OrganisationSettings />) }],
      },
      {
        element: <RequirePermission permission="audit.view_organisation" />,
        children: [{ path: 'audit', element: withSuspense(<AuditLog />) }],
      },
      {
        element: <RequirePermission permission="platform.administer" />,
        children: [{ path: 'platform', element: withSuspense(<PlatformAdmin />) }],
      },

      { path: 'profile', element: withSuspense(<ProfileScreen />) },
      { path: 'settings', element: withSuspense(<SettingsScreen />) },
      { path: '*', element: withSuspense(<NotFound />) },
    ],
  },
]);
