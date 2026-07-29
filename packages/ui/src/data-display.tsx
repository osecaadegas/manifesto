/**
 * Data display: tables, stats, timelines and the explanation panel used
 * wherever the platform shows a calculated value.
 */
import { type ReactNode } from 'react';
import clsx from 'clsx';
import { Badge, type Tone } from './primitives';

// ---------------------------------------------------------------------------
// Table
// ---------------------------------------------------------------------------

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  /** Hides the column on small screens; the data moves into the card layout. */
  hideOnMobile?: boolean;
  align?: 'left' | 'right' | 'center';
  width?: string;
}

export function DataTable<T>({
  columns,
  rows,
  getRowKey,
  onRowClick,
  caption,
  emptyState,
  className,
}: {
  columns: Column<T>[];
  rows: T[];
  getRowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  caption?: string;
  emptyState?: ReactNode;
  className?: string;
}): ReactNode {
  if (rows.length === 0 && emptyState) {
    return <>{emptyState}</>;
  }

  return (
    <div className={clsx('overflow-x-auto', className)}>
      <table className="w-full border-collapse text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-subtle">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                style={column.width ? { width: column.width } : undefined}
                className={clsx(
                  'px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted',
                  column.align === 'right' ? 'text-right' : column.align === 'center' ? 'text-center' : 'text-left',
                  column.hideOnMobile && 'hidden md:table-cell',
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={getRowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={
                onRowClick
                  ? (event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onRowClick(row);
                      }
                    }
                  : undefined
              }
              tabIndex={onRowClick ? 0 : undefined}
              role={onRowClick ? 'button' : undefined}
              className={clsx(
                'border-b border-subtle last:border-0',
                onRowClick && 'cursor-pointer transition-colors hover:bg-surface-sunken focus:bg-surface-sunken',
              )}
            >
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={clsx(
                    'px-4 py-3 text-[rgb(var(--text-primary))]',
                    column.align === 'right' ? 'text-right' : column.align === 'center' ? 'text-center' : 'text-left',
                    column.hideOnMobile && 'hidden md:table-cell',
                  )}
                >
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Stat
// ---------------------------------------------------------------------------

export function Stat({
  label,
  value,
  hint,
  tone,
  icon,
  trend,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: Tone;
  icon?: ReactNode;
  trend?: { direction: 'up' | 'down' | 'flat'; label: string };
}): ReactNode {
  return (
    <div className="surface-card p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
        {icon && <span className="text-[rgb(var(--text-muted))]">{icon}</span>}
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-[rgb(var(--text-primary))]">{value}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {trend && (
          <span
            className={clsx('inline-flex items-center gap-0.5 text-xs font-medium', {
              'text-emerald-600 dark:text-emerald-400': trend.direction === 'up',
              'text-rose-600 dark:text-rose-400': trend.direction === 'down',
              'text-muted': trend.direction === 'flat',
            })}
          >
            {trend.direction === 'up' ? '↑' : trend.direction === 'down' ? '↓' : '→'} {trend.label}
          </span>
        )}
        {hint && <span className="text-xs text-muted">{hint}</span>}
        {tone && <Badge tone={tone}>{label}</Badge>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Explanation panel
//
// Used everywhere the platform shows a computed value. The Manifesto requires
// that a score is never a black box, so this renders the exact arithmetic.
// ---------------------------------------------------------------------------

export interface ExplanationRow {
  factor: string;
  label: string;
  value: number;
  weight: number;
  contribution: number;
}

export function ExplanationPanel({
  title,
  total,
  totalLabel,
  rows,
  notConsidered,
  footnote,
  formula,
}: {
  title: string;
  total: number;
  totalLabel: string;
  rows: ExplanationRow[];
  notConsidered?: string[];
  footnote?: string;
  formula?: string;
}): ReactNode {
  return (
    <section className="surface-card overflow-hidden">
      <div className="border-b border-subtle px-5 py-4">
        <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">{title}</h3>
        {formula && <p className="mt-1 font-mono text-xs text-muted">{formula}</p>}
      </div>

      <div className="divide-y divide-[rgb(var(--border-subtle))]">
        {rows.map((row) => (
          <div key={row.factor} className="px-5 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-medium text-[rgb(var(--text-primary))]">{row.label}</span>
              <span className="font-mono text-xs tabular-nums text-muted">
                {row.value.toFixed(2)} × {(row.weight * 100).toFixed(0)}% ={' '}
                <strong className="text-[rgb(var(--text-primary))]">{row.contribution.toFixed(3)}</strong>
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-500"
                style={{ width: `${Math.min(100, row.value * 100)}%` }}
              />
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-baseline justify-between gap-2 border-t border-subtle bg-surface-sunken px-5 py-3">
        <span className="text-sm font-semibold text-[rgb(var(--text-primary))]">{totalLabel}</span>
        <span className="font-mono text-sm font-semibold tabular-nums text-[rgb(var(--text-primary))]">
          {total.toFixed(3)}
        </span>
      </div>

      {notConsidered && notConsidered.length > 0 && (
        <div className="border-t border-subtle px-5 py-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Fatores não considerados</p>
          <ul className="mt-1.5 space-y-1">
            {notConsidered.map((item) => (
              <li key={item} className="flex gap-2 text-xs text-secondary">
                <span aria-hidden="true">·</span>
                {item}
              </li>
            ))}
          </ul>
        </div>
      )}

      {footnote && (
        <p className="border-t border-subtle px-5 py-3 text-xs italic text-muted">{footnote}</p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

export interface TimelineEntry {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  timestamp: string;
  tone?: Tone;
  meta?: ReactNode;
}

export function Timeline({ entries }: { entries: TimelineEntry[] }): ReactNode {
  return (
    <ol className="relative space-y-0">
      {entries.map((entry, index) => (
        <li key={entry.id} className="relative flex gap-4 pb-5 last:pb-0">
          <div className="flex flex-col items-center">
            <span
              className={clsx('mt-1.5 size-2.5 shrink-0 rounded-full ring-4 ring-[rgb(var(--surface-raised))]', {
                'bg-emerald-500': entry.tone === 'success',
                'bg-rose-500': entry.tone === 'danger',
                'bg-amber-500': entry.tone === 'warning',
                'bg-purple-500': entry.tone === 'caution',
                'bg-blue-500': entry.tone === 'info' || entry.tone === 'progress',
                'bg-slate-400': !entry.tone || entry.tone === 'neutral',
              })}
              aria-hidden="true"
            />
            {index < entries.length - 1 && <span className="w-px flex-1 bg-[rgb(var(--border-subtle))]" />}
          </div>
          <div className="min-w-0 flex-1 pb-1">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-medium text-[rgb(var(--text-primary))]">{entry.title}</p>
              <time className="text-xs tabular-nums text-muted" dateTime={entry.timestamp}>
                {new Date(entry.timestamp).toLocaleString('pt-PT', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </time>
            </div>
            {entry.description && <div className="mt-1 text-sm text-secondary">{entry.description}</div>}
            {entry.meta && <div className="mt-1.5">{entry.meta}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// Page header
// ---------------------------------------------------------------------------

export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  breadcrumb?: ReactNode;
}): ReactNode {
  return (
    <header className="mb-6">
      {breadcrumb && <div className="mb-2">{breadcrumb}</div>}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-[rgb(var(--text-primary))] sm:text-2xl">
            {title}
          </h1>
          {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
