import { RoutePlaceholder } from '../../components/page-shell';
import { useT } from '../../i18n';

export function EmergingNichesPage() {
  const t = useT();
  return (
    <RoutePlaceholder
      title={t('discovery.niches.title')}
      description={t('discovery.niches.description')}
    />
  );
}
