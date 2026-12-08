import { EmptyState } from '../../components/empty-state';
import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { useT } from '../../i18n';

export function SkillsSettingsPage() {
  const t = useT();
  return (
    <PageShell>
      <PageHeader
        title={t('settings.skills.title')}
        description={t('settings.skills.description')}
      />
      <EmptyState
        title={t('settings.placeholder.notConnected')}
        description={t('settings.placeholder.notConnectedDescription')}
      />
    </PageShell>
  );
}
