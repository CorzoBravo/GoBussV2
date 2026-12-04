import type { ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}

export const PageHeader = ({ title, subtitle, actions }: PageHeaderProps) => (
  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-surface-200">
    <div className="min-w-0">
      <h1 className="text-2xl font-bold text-surface-900 tracking-tight">{title}</h1>
      {subtitle && <p className="text-sm text-surface-600 mt-1">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-3 shrink-0">{actions}</div>}
  </div>
);

interface ErrorBannerProps {
  message: string;
  onRetry?: () => void;
}

export const ErrorBanner = ({ message, onRetry }: ErrorBannerProps) => (
  <div
    role="alert"
    className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-danger-900 flex flex-wrap items-center justify-between gap-3"
  >
    <div className="flex items-center gap-2.5 text-sm font-medium">
      <AlertTriangle className="w-5 h-5 text-danger-600 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
    {onRetry && (
      <button type="button" onClick={onRetry} className="gb-btn-danger text-xs">
        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
        Reintentar
      </button>
    )}
  </div>
);

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
}

export const EmptyState = ({ title, description, action }: EmptyStateProps) => (
  <div className="gb-panel p-8 text-center space-y-2">
    <p className="text-sm font-semibold text-surface-900">{title}</p>
    {description && <p className="text-sm text-surface-600">{description}</p>}
    {action && <div className="pt-2">{action}</div>}
  </div>
);

interface TableSkeletonProps {
  rows?: number;
  label?: string;
}

export const TableSkeleton = ({ rows = 4, label = 'Cargando registros...' }: TableSkeletonProps) => (
  <div role="status" aria-live="polite" className="gb-panel p-4 space-y-3">
    <span className="sr-only">{label}</span>
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="h-10 w-full gb-skeleton" />
    ))}
  </div>
);
