import { etsyAdapter } from '../etsy/index';
import { temuAdapter } from '../temu/index';
import type { PageContext, PlatformAdapter } from './adapter';

/**
 * Keeps the platform adapters the extension can drive.
 *
 * The registry only holds adapters; extraction itself lives in each adapter so
 * `background` and `content` never branch on a platform name.
 */
export class AdapterRegistry {
  private readonly adapters = new Map<string, PlatformAdapter>();

  register(adapter: PlatformAdapter): void {
    this.adapters.set(adapter.platform, adapter);
  }

  unregister(platform: string): void {
    this.adapters.delete(platform);
  }

  get(platform: string): PlatformAdapter | undefined {
    return this.adapters.get(platform);
  }

  require(platform: string): PlatformAdapter {
    const adapter = this.adapters.get(platform);
    if (adapter === undefined) {
      throw new Error(`No adapter registered for platform "${platform}"`);
    }
    return adapter;
  }

  list(): PlatformAdapter[] {
    return [...this.adapters.values()];
  }

  /** Returns the adapter that recognizes `url`, ignoring unknown pages. */
  detect(
    url: string,
    document: Document,
  ): { adapter: PlatformAdapter; page: PageContext } | undefined {
    for (const adapter of this.adapters.values()) {
      const page = adapter.detectPage(url, document);
      if (page.pageType !== 'unknown') {
        return { adapter, page };
      }
    }
    return undefined;
  }
}

export const adapterRegistry = new AdapterRegistry();

/** Registers the adapters shipped with the extension. */
export function registerBuiltInAdapters(): void {
  adapterRegistry.register(etsyAdapter);
  adapterRegistry.register(temuAdapter);
}

registerBuiltInAdapters();
