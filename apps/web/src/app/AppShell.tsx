/**
 * Application shell: sidebar, top bar, organisation switcher, notifications.
 *
 * Navigation is derived from the centralised permission model, so a role
 * never sees a control it cannot use, and no component hardcodes a role.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Icons from 'lucide-react';
import clsx from 'clsx';
import { visibleNavigation } from '@manifesto/domain';
import { Badge, Button } from '@manifesto/ui';
import { useSession } from './session';
import { useTheme } from './theme';
import { useI18n, formatRelative, type TranslationKey } from '../i18n';
import { notifications as notificationService } from '../services';
import { config } from '../lib/backend';
import { OfflineIndicator } from '../components/OfflineIndicator';

function Icon({ name, className }: { name: string; className?: string }): ReactNode {
  const key = name
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('') as keyof typeof Icons;
  const Component = (Icons[key] ?? Icons.Circle) as React.ComponentType<{ className?: string }>;
  return <Component className={className} />;
}

export function AppShell(): ReactNode {
  const { t } = useI18n();
  const session = useSession();
  const { setAccentColor } = useTheme();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const activeMembership = session.context?.memberships.find(
    (m) => m.organisation.id === session.activeOrganisationId,
  );

  // Apply the organisation's accent colour.
  useEffect(() => {
    if (activeMembership) setAccentColor(activeMembership.organisation.accent_color);
  }, [activeMembership, setAccentColor]);

  // Close the mobile drawer whenever the route changes.
  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  const navItems = visibleNavigation({
    roles: session.roles,
    isPlatformAdmin: session.isPlatformAdmin,
  });

  return (
    <div className="min-h-dvh bg-surface">
      <a
        href="#main-content"
        className="sr-only-focusable fixed left-4 top-4 z-[70] rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white"
      >
        {t('a11y.skipToContent')}
      </a>

      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={clsx(
          'fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-subtle bg-surface-raised',
          'transition-transform duration-200 lg:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
        )}
        aria-label={t('a11y.mainNavigation')}
      >
        <div className="flex h-14 items-center gap-2 border-b border-subtle px-4">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-sm font-bold text-white">
            M
          </div>
          <span className="truncate text-sm font-semibold">{config.appName}</span>
          <button
            type="button"
            className="ml-auto rounded p-1 text-muted lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-label={t('a11y.closeMenu')}
          >
            <Icons.X className="size-5" />
          </button>
        </div>

        <OrganisationSwitcher />

        <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
          {navItems.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/'}
              className={({ isActive }) =>
                clsx(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-accent/10 text-accent'
                    : 'text-secondary hover:bg-surface-sunken hover:text-[rgb(var(--text-primary))]',
                )
              }
            >
              <Icon name={item.icon} className="size-4 shrink-0" />
              <span className="truncate">{t(item.labelKey as TranslationKey)}</span>
            </NavLink>
          ))}
        </nav>

        {config.mode === 'demo' && (
          <div className="border-t border-subtle p-3">
            <Badge tone="warning" icon={<Icons.FlaskConical className="size-3" />}>
              {t('auth.demoBadge')}
            </Badge>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              Base de dados PostgreSQL real no seu navegador. Nada é enviado para servidores.
            </p>
          </div>
        )}
      </aside>

      <div className="lg:pl-64">
        <TopBar onOpenSidebar={() => setSidebarOpen(true)} />
        <main id="main-content" className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>

      <OfflineIndicator />
    </div>
  );
}

function OrganisationSwitcher(): ReactNode {
  const { t } = useI18n();
  const session = useSession();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const memberships = session.context?.memberships ?? [];
  const active = memberships.find((m) => m.organisation.id === session.activeOrganisationId);

  if (memberships.length === 0) return null;

  // Single organisation: show it, but do not offer a pointless control.
  if (memberships.length === 1) {
    return (
      <div className="border-b border-subtle px-4 py-3">
        <p className="truncate text-sm font-medium">{active?.organisation.name}</p>
        <p className="truncate text-xs text-muted">
          {active?.roles.map((r) => t(`role.${r}` as TranslationKey)).join(' · ')}
        </p>
      </div>
    );
  }

  return (
    <div className="relative border-b border-subtle px-3 py-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={t('a11y.switchOrganisation')}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-surface-sunken"
      >
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{active?.organisation.name}</p>
          <p className="truncate text-xs text-muted">
            {active?.roles.map((r) => t(`role.${r}` as TranslationKey)).join(' · ')}
          </p>
        </div>
        <Icons.ChevronsUpDown className="size-4 shrink-0 text-muted" />
      </button>

      {open && (
        <div className="absolute inset-x-3 top-full z-10 mt-1 overflow-hidden rounded-lg border border-subtle bg-surface-raised shadow-[var(--shadow-overlay)]">
          {memberships.map((membership) => (
            <button
              key={membership.organisation.id}
              type="button"
              onClick={() => {
                session.setActiveOrganisation(membership.organisation.id);
                // Organisation-scoped caches must not leak across tenants.
                void queryClient.invalidateQueries();
                setOpen(false);
              }}
              className={clsx(
                'flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-sunken',
                membership.organisation.id === session.activeOrganisationId && 'bg-accent/5 text-accent',
              )}
            >
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: membership.organisation.accent_color }}
                aria-hidden="true"
              />
              <span className="truncate">{membership.organisation.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function TopBar({ onOpenSidebar }: { onOpenSidebar: () => void }): ReactNode {
  const { t, locale, setLocale } = useI18n();
  const { preference, setPreference } = useTheme();
  const session = useSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const queryClient = useQueryClient();

  const { data: items = [] } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => notificationService.list(20),
    refetchInterval: 60_000,
  });

  const unread = items.filter((n) => !n.read_at);

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-subtle bg-surface-raised/80 px-4 backdrop-blur-md sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={onOpenSidebar}
        className="rounded-lg p-1.5 text-secondary hover:bg-surface-sunken lg:hidden"
        aria-label={t('a11y.openMenu')}
      >
        <Icons.Menu className="size-5" />
      </button>

      <div className="flex-1" />

      {/* Language */}
      <button
        type="button"
        onClick={() => setLocale(locale === 'pt' ? 'en' : 'pt')}
        className="rounded-lg px-2 py-1.5 text-xs font-semibold uppercase text-secondary hover:bg-surface-sunken"
        aria-label={t('common.language')}
      >
        {locale}
      </button>

      {/* Theme */}
      <button
        type="button"
        onClick={() => setPreference(preference === 'dark' ? 'light' : 'dark')}
        className="rounded-lg p-1.5 text-secondary hover:bg-surface-sunken"
        aria-label={t('common.theme')}
      >
        {preference === 'dark' ? <Icons.Sun className="size-5" /> : <Icons.Moon className="size-5" />}
      </button>

      {/* Notifications */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setNotificationsOpen((v) => !v)}
          className="relative rounded-lg p-1.5 text-secondary hover:bg-surface-sunken"
          aria-label={t('common.notifications')}
          aria-expanded={notificationsOpen}
        >
          <Icons.Bell className="size-5" />
          {unread.length > 0 && (
            <span className="absolute right-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white">
              {unread.length > 9 ? '9+' : unread.length}
            </span>
          )}
        </button>

        {notificationsOpen && (
          <div className="absolute right-0 top-full z-30 mt-2 w-80 overflow-hidden rounded-xl border border-subtle bg-surface-raised shadow-[var(--shadow-overlay)]">
            <div className="flex items-center justify-between border-b border-subtle px-4 py-2.5">
              <span className="text-sm font-semibold">{t('common.notifications')}</span>
              {unread.length > 0 && (
                <Button
                  variant="link"
                  size="sm"
                  onClick={async () => {
                    await notificationService.markRead();
                    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
                  }}
                >
                  {t('common.markAllRead')}
                </Button>
              )}
            </div>
            <div className="max-h-96 overflow-y-auto">
              {items.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-muted">{t('common.noResults')}</p>
              ) : (
                items.map((notification) => (
                  <Link
                    key={notification.id}
                    to={notification.action_path ?? '/'}
                    onClick={() => setNotificationsOpen(false)}
                    className={clsx(
                      'block border-b border-subtle px-4 py-3 last:border-0 hover:bg-surface-sunken',
                      !notification.read_at && 'bg-accent/5',
                    )}
                  >
                    <div className="flex items-start gap-2">
                      <span
                        className={clsx('mt-1.5 size-1.5 shrink-0 rounded-full', {
                          'bg-rose-500': notification.severity === 'critical',
                          'bg-amber-500': notification.severity === 'warning',
                          'bg-emerald-500': notification.severity === 'success',
                          'bg-blue-500': notification.severity === 'info',
                        })}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{notification.title}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted">{notification.body}</p>
                        <p className="mt-1 text-xs text-muted">{formatRelative(notification.created_at, locale)}</p>
                      </div>
                    </div>
                  </Link>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* User menu */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          className="flex items-center gap-2 rounded-lg p-1 hover:bg-surface-sunken"
          aria-label={t('a11y.userMenu')}
          aria-expanded={menuOpen}
        >
          <span className="flex size-8 items-center justify-center rounded-full bg-accent/15 text-xs font-semibold text-accent">
            {session.context?.profile.display_name.slice(0, 2).toUpperCase()}
          </span>
        </button>

        {menuOpen && (
          <div className="absolute right-0 top-full z-30 mt-2 w-56 overflow-hidden rounded-xl border border-subtle bg-surface-raised shadow-[var(--shadow-overlay)]">
            <div className="border-b border-subtle px-4 py-3">
              <p className="truncate text-sm font-medium">{session.context?.profile.display_name}</p>
              <p className="truncate font-mono text-xs text-muted">{session.context?.profile.technical_id}</p>
            </div>
            <Link
              to="/profile"
              onClick={() => setMenuOpen(false)}
              className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-surface-sunken"
            >
              <Icons.User className="size-4" />
              {t('nav.profile')}
            </Link>
            <Link
              to="/settings"
              onClick={() => setMenuOpen(false)}
              className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-surface-sunken"
            >
              <Icons.Settings className="size-4" />
              {t('nav.settings')}
            </Link>
            <button
              type="button"
              onClick={() => void session.signOut()}
              className="flex w-full items-center gap-2 border-t border-subtle px-4 py-2.5 text-left text-sm text-rose-600 hover:bg-surface-sunken"
            >
              <Icons.LogOut className="size-4" />
              {t('common.signOut')}
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
