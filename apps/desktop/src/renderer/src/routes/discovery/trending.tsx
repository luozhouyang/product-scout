import { RoutePlaceholder } from '../../components/page-shell';
import { useT } from '../../i18n';

export function TrendingProductsPage() {
  const t = useT();
  return (
    <RoutePlaceholder
      title={t('discovery.trending.title')}
      description={t('discovery.trending.description')}
    />
  );
}
