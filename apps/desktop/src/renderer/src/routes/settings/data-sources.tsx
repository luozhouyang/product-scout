import { EmptyState } from '../../components/empty-state';
import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { useT } from '../../i18n';

export function DataSourcesSettingsPage() {
  const t = useT();
  return (
    <PageShell>
      <PageHeader
        title={t('settings.dataSources.title')}
        description={t('settings.dataSources.description')}
      />
      <EmptyState
        title={t('settings.placeholder.notConnected')}
        description={t('settings.placeholder.notConnectedDescription')}
      />
    </PageShell>
  );
}
