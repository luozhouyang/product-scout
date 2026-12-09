import type {
  AgentChatCancelInput,
  AgentChatReconnectInput,
  AgentChatStartInput,
  AgentSessionIdInput,
  IpcChannel,
  IpcEventChannel,
  IpcEventPayload,
  IpcInput,
  IpcOutput,
  RespondPairingInput,
} from '@product-scout/contracts';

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
  /** Typed extension/channel helpers; `invoke` remains the generic path. */
  extension: {
    getStatus: () => Promise<IpcOutput<'extension.getStatus'>>;
    revokePairing: () => Promise<IpcOutput<'extension.revokePairing'>>;
    respondPairing: (input: RespondPairingInput) => Promise<IpcOutput<'extension.respondPairing'>>;
    openStorePage: () => Promise<IpcOutput<'extension.openStorePage'>>;
  };
  /** Typed update helpers; `invoke` remains the generic path. */
  update: {
    getStatus: () => Promise<IpcOutput<'update.getStatus'>>;
    check: () => Promise<IpcOutput<'update.check'>>;
    install: () => Promise<IpcOutput<'update.install'>>;
    openReleasePage: () => Promise<IpcOutput<'update.openReleasePage'>>;
  };
  /** Typed agent chat helpers; `invoke` remains the generic path. */
  agent: {
    chat: {
      start: (input: AgentChatStartInput) => Promise<IpcOutput<'agent.chat.start'>>;
      cancel: (input: AgentChatCancelInput) => Promise<IpcOutput<'agent.chat.cancel'>>;
      reconnect: (input: AgentChatReconnectInput) => Promise<IpcOutput<'agent.chat.reconnect'>>;
    };
    listSessions: () => Promise<IpcOutput<'agent.listSessions'>>;
    getSession: (input: AgentSessionIdInput) => Promise<IpcOutput<'agent.getSession'>>;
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
    extension: {
      getStatus: () => invoke('extension.getStatus', undefined),
      revokePairing: () => invoke('extension.revokePairing', undefined),
      respondPairing: (input) => invoke('extension.respondPairing', input),
      openStorePage: () => invoke('extension.openStorePage', undefined),
    },
    update: {
      getStatus: () => invoke('update.getStatus', undefined),
      check: () => invoke('update.check', undefined),
      install: () => invoke('update.install', undefined),
      openReleasePage: () => invoke('update.openReleasePage', undefined),
    },
    agent: {
      chat: {
        start: (input) => invoke('agent.chat.start', input),
        cancel: (input) => invoke('agent.chat.cancel', input),
        reconnect: (input) => invoke('agent.chat.reconnect', input),
      },
      listSessions: () => invoke('agent.listSessions', undefined),
      getSession: (input) => invoke('agent.getSession', input),
    },
  };
}
