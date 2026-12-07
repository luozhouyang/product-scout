export interface AppInfo {
  name: string;
  version: string;
  platform: string;
}

export interface ProductIntelligenceApi {
  app: {
    getInfo: () => Promise<AppInfo>;
  };
  events: {
    subscribe: () => () => void;
  };
}

/**
 * The only surface exposed to the renderer. Do not add Node or Electron
 * primitives here; every future capability must go through this typed API.
 */
export function createApi(): ProductIntelligenceApi {
  return {
    app: {
      getInfo: async () => ({
        name: 'Product Intelligence',
        version: process.versions.electron ?? '0.0.0',
        platform: process.platform,
      }),
    },
    events: {
      subscribe: () => () => {},
    },
  };
}
