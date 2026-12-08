import { EmptyState } from '../components/empty-state';
import { PageHeader } from '../components/page-header';
import { PageShell } from '../components/page-shell';
import { useT } from '../i18n';

export function NotFoundPage() {
  const t = useT();
  return (
    <PageShell>
      <PageHeader
        title={t('common.notFound.title')}
        description={t('common.notFound.description')}
      />
      <EmptyState
        title={t('common.notFound.emptyTitle')}
        description={t('common.notFound.emptyDescription')}
        action={
          <a
            href="#/dashboard"
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            {t('common.notFound.goToDashboard')}
          </a>
        }
      />
    </PageShell>
  );
}
