import { cn } from '@product-intelligence/ui/lib/utils';
import type { ReactNode } from 'react';

import { useT } from '../i18n';

interface PageHeaderProps {
  title?: string;
  description?: string;
  eyebrow?: string;
  actions?: ReactNode;
  className?: string;
}

/** Consistent page title block shared by every route shell. */
export function PageHeader({ title, description, eyebrow, actions, className }: PageHeaderProps) {
  const t = useT();
  return (
    <div
      className={cn(
        'flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between',
        className,
      )}
    >
      <div className="flex min-w-0 flex-col gap-1">
        {eyebrow === undefined ? null : (
          <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {eyebrow}
          </span>
        )}
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          {title ?? t('common.pageHeader.untitled')}
        </h1>
        {description === undefined ? null : (
          <p className="max-w-3xl text-sm leading-6 text-muted-foreground">{description}</p>
        )}
      </div>
      {actions === undefined ? null : (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      )}
    </div>
  );
}
