import { cn } from '@product-intelligence/ui/lib/utils';
import type { ReactNode } from 'react';

import { useT } from '../i18n';
import { EmptyState } from './empty-state';
import { PageHeader } from './page-header';

interface PageShellProps {
  children: ReactNode;
  className?: string;
}

/** Standard route content container: scrollable, padded, full-height column. */
export function PageShell({ children, className }: PageShellProps) {
  return (
    <div className={cn('flex flex-1 flex-col gap-6 overflow-y-auto p-6', className)}>
      {children}
    </div>
  );
}

interface RoutePlaceholderProps {
  title: string;
  description: string;
  /** Optional route-specific guidance rendered above the generic empty state. */
  children?: ReactNode;
}

/** Page header plus an honest "not wired yet" body for M3/M4 routes. */
export function RoutePlaceholder({ title, description, children }: RoutePlaceholderProps) {
  const t = useT();
  return (
    <PageShell>
      <PageHeader title={title} description={description} />
      {children}
      <EmptyState
        title={t('common.pageShell.placeholder.title')}
        description={t('common.pageShell.placeholder.description')}
      />
    </PageShell>
  );
}
