"use client";

/**
 * Interface allows swapping LocalStorage for SessionStorage or Async Storage later
 */
export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string, options?: SetItemOptions): void;
  removeItem(key: string): void;
}

/**
 * What to do with the value already in storage when writing a new value fails
 * (e.g. `QuotaExceededError`). The new value is kept in memory in either case.
 * - "keep": leave the old value in storage. A later page load will read it.
 * - "remove": remove the old value, so a later page load does not read an outdated
 *   value, then retry the write once (removing the old value may free enough space).
 */
export type StaleValueOnWriteFailure = "keep" | "remove";

export interface SetItemOptions {
  staleValueOnWriteFailure?: StaleValueOnWriteFailure;
}

export interface SubscribeOptions {
  crossTabSync?: boolean;
  pollingIntervalMs?: number | null;
}

interface ListenerOptions {
  crossTabSync: boolean;
  pollingIntervalMs: number | null;
}

interface StorageSyncManagerOptions {
  enableCrossTabSync?: boolean;
  enablePolling?: boolean;
  /** The browser storage area this manager wraps, used to filter `storage` events. */
  storageArea?: Storage;
  /** Called when another tab changes a key in `storageArea`. */
  onExternalChange?: (key: string) => void;
}

class MemoryStorageAdapter implements StorageAdapter {
  private store = new Map<string, string>();

  getItem(key: string) {
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  setItem(key: string, value: string) {
    this.store.set(key, value);
  }

  removeItem(key: string) {
    this.store.delete(key);
  }
}

/**
 * Wraps browser storage with an in-memory fallback. Writes that fail (e.g. quota
 * exceeded) go to memory, and reads prefer the in-memory value. Reads that throw
 * are treated as a missing key.
 */
class FallbackStorageAdapter implements StorageAdapter {
  private warnedKeys = new Set<string>();

  constructor(
    private primary: StorageAdapter,
    private fallback: StorageAdapter,
    private storageName: string,
  ) {}

  getItem(key: string) {
    const fallbackValue = this.fallback.getItem(key);
    if (fallbackValue !== null) return fallbackValue;
    try {
      return this.primary.getItem(key);
    } catch {
      return null;
    }
  }

  setItem(key: string, value: string, options?: SetItemOptions) {
    try {
      this.primary.setItem(key, value);
      this.onPrimaryWriteSucceeded(key);
      return;
    } catch (error) {
      if (options?.staleValueOnWriteFailure === "remove") {
        try {
          this.primary.removeItem(key);
          this.primary.setItem(key, value);
          this.onPrimaryWriteSucceeded(key);
          return;
        } catch {
          // Fall through to the in-memory fallback below.
        }
      }
      this.warnFallback(key, error);
      this.fallback.setItem(key, value);
    }
  }

  removeItem(key: string) {
    try {
      this.primary.removeItem(key);
    } finally {
      this.fallback.removeItem(key);
    }
  }

  /** Drop the in-memory value so reads go to browser storage again. */
  discardFallback(key: string) {
    this.fallback.removeItem(key);
  }

  private onPrimaryWriteSucceeded(key: string) {
    this.fallback.removeItem(key);
    this.warnedKeys.delete(key);
  }

  private warnFallback(key: string, error: unknown) {
    if (this.warnedKeys.has(key)) return;
    this.warnedKeys.add(key);
    console.warn(
      `useStoragePersistedState: Could not write key "${key}" to ${this.storageName}. The value is kept in memory only and will be lost on page reload.`,
      error,
    );
  }
}

// Singleton manager ensures we only have ONE listener per key globally
class StorageSyncManager {
  private listeners = new Map<string, Map<() => void, ListenerOptions>>();
  private pollingIntervalId: number | null = null;
  private pollingIntervalMsActive: number | null = null;
  private enableCrossTabSync: boolean;
  private enablePolling: boolean;

  constructor(
    public readonly storage: StorageAdapter,
    private defaultPollingIntervalMs = 2000,
    options: StorageSyncManagerOptions = {},
  ) {
    this.enableCrossTabSync = options.enableCrossTabSync ?? true;
    this.enablePolling = options.enablePolling ?? true;

    if (typeof window !== "undefined" && this.enableCrossTabSync) {
      // 1. Cross-tab sync ("storage" event is a built-in browser feature that fires
      // when localStorage/sessionStorage changes in ANOTHER tab)
      // We do not remove this listener because this manager is a singleton meant to last
      // the entire application lifecycle. It is effectively cleaned up when the page unloads.
      const { storageArea, onExternalChange } = options;
      window.addEventListener("storage", (e) => {
        if (!e.key) return;
        // Another tab wrote this key successfully; its value is newer than any
        // value this tab could only keep in memory.
        if (onExternalChange && e.storageArea === storageArea) {
          onExternalChange(e.key);
        }
        if (this.listeners.has(e.key)) {
          this.notifyCrossTab(e.key);
        }
      });
      // 2. Start polling for DevTools or direct window.localStorage changes (robustness)
      // We only poll if there are listeners. Lazy start in subscribe.
    }
  }

  subscribe(key: string, callback: () => void, options: SubscribeOptions = {}) {
    if (!this.listeners.has(key)) {
      this.listeners.set(key, new Map());
    }
    const listenerOptions: ListenerOptions = {
      crossTabSync: this.enableCrossTabSync && (options.crossTabSync ?? true),
      pollingIntervalMs: this.enablePolling
        ? this.normalizePollingInterval(options.pollingIntervalMs)
        : null,
    };
    this.listeners.get(key)!.set(callback, listenerOptions);

    this.updatePollingInterval();

    return () => {
      const listenersForKey = this.listeners.get(key);
      listenersForKey?.delete(callback);
      if (listenersForKey?.size === 0) {
        this.listeners.delete(key);
      }
      this.updatePollingInterval();
    };
  }

  // Called when WE change the value in this tab
  notify(key: string) {
    this.notifyListeners(key);
  }

  // Keep a cache of values to detect changes during polling
  private snapshotCache = new Map<string, string | null>();

  private notifyListeners(
    key: string,
    predicate?: (options: ListenerOptions) => boolean,
  ) {
    this.listeners.get(key)?.forEach((options, cb) => {
      if (!predicate || predicate(options)) {
        cb();
      }
    });
  }

  private notifyCrossTab(key: string) {
    this.notifyListeners(key, (options) => options.crossTabSync);
  }

  private notifyPolling(key: string) {
    this.notifyListeners(key, (options) => options.pollingIntervalMs !== null);
  }

  private normalizePollingInterval(
    pollingIntervalMs: number | null | undefined,
  ) {
    if (pollingIntervalMs === null) return null;
    if (pollingIntervalMs === undefined) return this.defaultPollingIntervalMs;
    if (pollingIntervalMs <= 0 || Number.isNaN(pollingIntervalMs)) {
      return null;
    }
    return pollingIntervalMs;
  }

  private getMinPollingIntervalMs() {
    let minInterval: number | null = null;
    this.listeners.forEach((listenersForKey) => {
      listenersForKey.forEach((options) => {
        if (options.pollingIntervalMs === null) return;
        if (minInterval === null || options.pollingIntervalMs < minInterval) {
          minInterval = options.pollingIntervalMs;
        }
      });
    });
    return minInterval;
  }

  private updatePollingInterval() {
    if (typeof window === "undefined") return;
    if (!this.enablePolling) return;

    const nextInterval = this.getMinPollingIntervalMs();
    if (nextInterval === null) {
      if (this.pollingIntervalId) {
        clearInterval(this.pollingIntervalId);
      }
      this.pollingIntervalId = null;
      this.pollingIntervalMsActive = null;
      this.snapshotCache.clear();
      return;
    }

    if (
      this.pollingIntervalId &&
      this.pollingIntervalMsActive === nextInterval
    ) {
      return;
    }

    if (this.pollingIntervalId) {
      clearInterval(this.pollingIntervalId);
    }

    this.pollingIntervalId = window.setInterval(() => {
      this.listeners.forEach((listenersForKey, key) => {
        const shouldPoll = Array.from(listenersForKey.values()).some(
          (options) => options.pollingIntervalMs !== null,
        );
        if (!shouldPoll) return;

        const currentValue = this.storage.getItem(key);
        const lastValue = this.snapshotCache.get(key);

        if (currentValue !== lastValue) {
          this.snapshotCache.set(key, currentValue);
          this.notifyPolling(key);
        }
      });
    }, nextInterval);
    this.pollingIntervalMsActive = nextInterval;
  }
}

// Lazy-initialized singletons to avoid SSR crashes (window is not defined on server)
let _localStorageSync: StorageSyncManager | null = null;
let _sessionStorageSync: StorageSyncManager | null = null;
let _memoryStorageSync: StorageSyncManager | null = null;

type BrowserStorageName = "localStorage" | "sessionStorage";

/**
 * Returns the browser storage if it can be read, otherwise null.
 * Accessing it can throw (e.g. SecurityError when cookies are blocked or in a
 * sandboxed iframe), and it can be null when storage is disabled.
 * Only reading is checked: storage that is full still serves its existing values,
 * and failed writes are handled by FallbackStorageAdapter.
 */
function getUsableBrowserStorage(name: BrowserStorageName): Storage | null {
  try {
    const storage = window[name];
    if (!storage) return null;
    storage.getItem("__use-storage-persisted-state-probe__");
    return storage;
  } catch {
    return null;
  }
}

function createBrowserStorageSync(name: BrowserStorageName) {
  const storage = getUsableBrowserStorage(name);
  if (!storage) {
    console.warn(
      `useStoragePersistedState: ${name} is not available. Values are kept in memory only and will be lost on page reload.`,
    );
    return new StorageSyncManager(new MemoryStorageAdapter(), 2000, {
      enableCrossTabSync: false,
      enablePolling: false,
    });
  }
  const adapter = new FallbackStorageAdapter(
    storage,
    new MemoryStorageAdapter(),
    name,
  );
  return new StorageSyncManager(adapter, 2000, {
    storageArea: storage,
    onExternalChange: (key) => adapter.discardFallback(key),
  });
}

function getLocalStorageSync(): StorageSyncManager {
  if (!_localStorageSync) {
    if (typeof window !== "undefined") {
      _localStorageSync = createBrowserStorageSync("localStorage");
    } else {
      // SSR fallback - use memory storage
      return getMemoryStorageSync();
    }
  }
  return _localStorageSync;
}

function getSessionStorageSync(): StorageSyncManager {
  if (!_sessionStorageSync) {
    if (typeof window !== "undefined") {
      _sessionStorageSync = createBrowserStorageSync("sessionStorage");
    } else {
      // SSR fallback - use memory storage
      return getMemoryStorageSync();
    }
  }
  return _sessionStorageSync;
}

function getMemoryStorageSync(): StorageSyncManager {
  if (!_memoryStorageSync) {
    _memoryStorageSync = new StorageSyncManager(
      new MemoryStorageAdapter(),
      2000,
      {
        enableCrossTabSync: false,
        enablePolling: false,
      },
    );
  }
  return _memoryStorageSync;
}

/**
 * Proxy object for localStorage sync manager with lazy initialization.
 * Safe to import in SSR environments.
 */
export const localStorageSync = {
  get storage() {
    return getLocalStorageSync().storage;
  },
  subscribe(key: string, callback: () => void, options?: SubscribeOptions) {
    return getLocalStorageSync().subscribe(key, callback, options);
  },
  notify(key: string) {
    return getLocalStorageSync().notify(key);
  },
};

/**
 * Proxy object for sessionStorage sync manager with lazy initialization.
 * Safe to import in SSR environments.
 */
export const sessionStorageSync = {
  get storage() {
    return getSessionStorageSync().storage;
  },
  subscribe(key: string, callback: () => void, options?: SubscribeOptions) {
    return getSessionStorageSync().subscribe(key, callback, options);
  },
  notify(key: string) {
    return getSessionStorageSync().notify(key);
  },
};

/**
 * Proxy object for memory storage sync manager with lazy initialization.
 * Safe to import in SSR environments.
 */
export const memoryStorageSync = {
  get storage() {
    return getMemoryStorageSync().storage;
  },
  subscribe(key: string, callback: () => void, options?: SubscribeOptions) {
    return getMemoryStorageSync().subscribe(key, callback, options);
  },
  notify(key: string) {
    return getMemoryStorageSync().notify(key);
  },
};
