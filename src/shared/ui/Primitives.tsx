import type { ReactNode } from 'react';

export function Panel({
  title,
  subtitle,
  headerRight,
  className = '',
  children,
}: {
  title: string;
  subtitle?: string;
  headerRight?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`panel ${className}`.trim()}>
      <div className="panel-head">
        <h2>{title}</h2>
        {headerRight ?? (subtitle ? <span className="muted">{subtitle}</span> : null)}
      </div>
      {children}
    </section>
  );
}

export function StatusBadge({
  variant,
  live = false,
  children,
}: {
  variant: 'pass' | 'warn' | 'fail';
  live?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={`badge badge-${variant}`}
      role={live ? 'status' : undefined}
      aria-live={live ? 'polite' : undefined}
    >
      {children}
    </span>
  );
}

export function AlertBanner({
  tone = 'error',
  actions,
  children,
}: {
  tone?: 'error' | 'offline';
  actions?: ReactNode;
  children: ReactNode;
}) {
  if (tone === 'offline') {
    return (
      <div className="offline-banner" role="status" aria-live="polite">
        <span>{children}</span>
        {actions ? <div className="action-row">{actions}</div> : null}
      </div>
    );
  }
  return (
    <div className="error-box" role="alert">
      <div>{children}</div>
      {actions ? <div className="action-row">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({
  variant = 'empty',
  action,
  children,
}: {
  variant?: 'empty' | 'loading';
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className={variant === 'loading' ? 'empty-state loading-state' : 'empty-state'}
      role={variant === 'loading' ? 'status' : undefined}
      aria-live={variant === 'loading' ? 'polite' : undefined}
    >
      <span>{children}</span>
      {action}
    </div>
  );
}

export function CodeBlock({ code, compact = false }: { code: string; compact?: boolean }) {
  return (
    <pre className={compact ? 'code-output code-output-compact' : 'code-output'}>
      <code>{code}</code>
    </pre>
  );
}
