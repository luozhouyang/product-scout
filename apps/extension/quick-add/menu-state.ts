import { QUICK_ADD_FEATURE } from '@product-scout/contracts';

export interface Capability {
  featuresSeen?: boolean | undefined;
  features?: string[] | undefined;
}

export function menuStateFor(capability: Capability): { enabled: boolean; title: string } {
  if (capability.featuresSeen !== true) {
    return { enabled: true, title: '添加到 ProductScout' };
  }
  const enabled = capability.features?.includes(QUICK_ADD_FEATURE) === true;
  return {
    enabled,
    title: enabled ? '添加到 ProductScout' : '添加到 ProductScout（请升级桌面应用）',
  };
}
