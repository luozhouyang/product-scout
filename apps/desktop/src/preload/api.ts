import type {
  IpcChannel,
  IpcEventChannel,
  IpcEventPayload,
  IpcInput,
  IpcOutput,
} from '@product-intelligence/contracts';

/** Browser-side shape of Electron's `ipcRenderer`; injected for testability. */
export interface IpcRendererLike {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): unknown;
  removeListener(channel: string, listener: (event: unknown, ...args: unknown[]) => void): unknown;
}

export interface ProductIntelligenceApi {
  invoke<K extends IpcChannel>(channel: K, input: IpcInput<K>): Promise<IpcOutput<K>>;
  on<K extends IpcEventChannel>(
    event: K,
    listener: (payload: IpcEventPayload<K>) => void,
  ): () => void;
  /** Backwards-compatible convenience wrapper over `invoke('app.getInfo')`. */
  app: {
    getInfo: () => Promise<IpcOutput<'app.getInfo'>>;
  };
}

/**
 * The only surface exposed to the renderer. No `ipcRenderer`, `require` or
 * `process` object escapes this closure.
 */
export function createApi(ipcRenderer: IpcRendererLike): ProductIntelligenceApi {
  // Do not decode IPC errors here. Electron preserves only `message`, and a
  // class created in the preload world loses its identity across the context
  // bridge. The renderer decodes the marked message exactly once.
  const invoke = <K extends IpcChannel>(channel: K, input: IpcInput<K>): Promise<IpcOutput<K>> =>
    ipcRenderer.invoke(channel, input).then((result) => result as IpcOutput<K>);

  return {
    invoke,
    on(event, listener) {
      const wrapped = (_event: unknown, payload: unknown): void => {
        listener(payload as IpcEventPayload<typeof event>);
      };
      ipcRenderer.on(event, wrapped);
      return () => {
        ipcRenderer.removeListener(event, wrapped);
      };
    },
    app: {
      getInfo: () => invoke('app.getInfo', undefined),
    },
  };
}
