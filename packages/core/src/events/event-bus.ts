import type { AppEventChannel, AppEventMap, AppEventPayload } from './app-events.ts';

export type AppEventHandler<K extends AppEventChannel> = (payload: AppEventPayload<K>) => void;

export type AnyAppEventHandler = (
  channel: AppEventChannel,
  payload: AppEventPayload<AppEventChannel>,
) => void;

/**
 * Small, synchronous, in-process typed event bus.
 *
 * Delivery is synchronous so a listener observes state in the same order the
 * service persisted it. Listener failures are isolated: one broken renderer
 * bridge must not abort a collection task. The bus deliberately has no global
 * singleton; the application container owns one instance.
 */
export class EventBus {
  private readonly listeners = new Map<AppEventChannel, Set<AppEventHandler<AppEventChannel>>>();
  private readonly anyListeners = new Set<AnyAppEventHandler>();

  /** Subscribes to one channel; returns an idempotent unsubscribe function. */
  on<K extends AppEventChannel>(channel: K, listener: AppEventHandler<K>): () => void {
    const set = this.listeners.get(channel) ?? new Set<AppEventHandler<AppEventChannel>>();
    set.add(listener as AppEventHandler<AppEventChannel>);
    this.listeners.set(channel, set);

    return () => {
      set.delete(listener as AppEventHandler<AppEventChannel>);
      if (set.size === 0) {
        this.listeners.delete(channel);
      }
    };
  }

  /** Subscribes to every channel; used by the Electron renderer bridge. */
  onAny(listener: AnyAppEventHandler): () => void {
    this.anyListeners.add(listener);
    return () => {
      this.anyListeners.delete(listener);
    };
  }

  emit<K extends AppEventChannel>(channel: K, payload: AppEventPayload<K>): void {
    for (const listener of this.listeners.get(channel) ?? []) {
      try {
        listener(payload);
      } catch (error) {
        console.error(`[events] listener for "${channel}" failed`, error);
      }
    }

    for (const listener of this.anyListeners) {
      try {
        listener(channel, payload);
      } catch (error) {
        console.error(`[events] wildcard listener for "${channel}" failed`, error);
      }
    }
  }

  /** Removes every listener, e.g. during application shutdown. */
  clear(): void {
    this.listeners.clear();
    this.anyListeners.clear();
  }

  listenerCount(channel: AppEventChannel): number {
    return this.listeners.get(channel)?.size ?? 0;
  }
}

export type { AppEventChannel, AppEventMap };
