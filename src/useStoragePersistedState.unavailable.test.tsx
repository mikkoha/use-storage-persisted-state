import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type HookModule = typeof import("./useStoragePersistedState");
type ImperativeModule = typeof import("./storagePersistedState");

const originalLocalStorage = Object.getOwnPropertyDescriptor(
  window,
  "localStorage",
);

function replaceLocalStorage(descriptor: PropertyDescriptor) {
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    ...descriptor,
  });
}

// storage.ts keeps module-level singletons, so each test imports fresh modules
// after setting up the storage environment.
async function importFresh() {
  vi.resetModules();
  const hook: HookModule = await import("./useStoragePersistedState");
  const imperative: ImperativeModule = await import("./storagePersistedState");
  return { ...hook, ...imperative };
}

describe("useStoragePersistedState", () => {
  describe("Unavailable storage", () => {
    beforeEach(() => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
      if (originalLocalStorage) {
        Object.defineProperty(window, "localStorage", originalLocalStorage);
      } else {
        // @ts-expect-error - removing the test override
        delete window.localStorage;
      }
      vi.restoreAllMocks();
      vi.resetModules();
      window.localStorage.clear();
    });

    it("should use memory storage when accessing localStorage throws", async () => {
      replaceLocalStorage({
        get() {
          throw new DOMException("Access denied", "SecurityError");
        },
      });
      const { useStoragePersistedState } = await importFresh();

      const hookA = renderHook(() =>
        useStoragePersistedState("blocked-key", "base"),
      );
      const hookB = renderHook(() =>
        useStoragePersistedState("blocked-key", "base"),
      );

      expect(hookA.result.current[0]).toBe("base");

      act(() => {
        hookA.result.current[1]("next");
      });

      expect(hookA.result.current[0]).toBe("next");
      expect(hookB.result.current[0]).toBe("next");
    });

    it("should use memory storage when localStorage is null", async () => {
      replaceLocalStorage({ value: null });
      const { useStoragePersistedState } = await importFresh();

      const { result } = renderHook(() =>
        useStoragePersistedState("null-storage-key", 1),
      );

      expect(result.current[0]).toBe(1);

      act(() => {
        result.current[1]((prev) => prev + 1);
      });

      expect(result.current[0]).toBe(2);

      act(() => {
        result.current[2]();
      });

      expect(result.current[0]).toBe(1);
    });

    it("should warn once when localStorage is not available", async () => {
      replaceLocalStorage({ value: null });
      const { useStoragePersistedState } = await importFresh();

      renderHook(() => useStoragePersistedState("warn-a", "base"));
      renderHook(() => useStoragePersistedState("warn-b", "base"));

      const unavailableWarnings = vi
        .mocked(console.warn)
        .mock.calls.filter((call) =>
          String(call[0]).includes("localStorage is not available"),
        );
      expect(unavailableWarnings).toHaveLength(1);
    });

    it("should not throw from the imperative API when localStorage is not available", async () => {
      replaceLocalStorage({
        get() {
          throw new DOMException("Access denied", "SecurityError");
        },
      });
      const {
        getStoragePersistedState,
        setStoragePersistedState,
        removeStoragePersistedState,
      } = await importFresh();

      expect(getStoragePersistedState("imperative-key", "base")).toBe("base");

      setStoragePersistedState("imperative-key", "next");
      expect(getStoragePersistedState("imperative-key", "base")).toBe("next");

      removeStoragePersistedState("imperative-key");
      expect(getStoragePersistedState("imperative-key", "base")).toBe("base");
    });

    it("should return the default value when localStorage.getItem starts throwing", async () => {
      const { useStoragePersistedState } = await importFresh();
      window.localStorage.setItem("read-error-key", "stored");

      const { result, rerender } = renderHook(
        ({ fallback }) => useStoragePersistedState("read-error-key", fallback),
        { initialProps: { fallback: "base" } },
      );
      expect(result.current[0]).toBe("stored");

      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new DOMException("Access denied", "SecurityError");
      });

      // A new default value gives a new getSnapshot, so storage is read again.
      rerender({ fallback: "other" });

      expect(result.current[0]).toBe("other");
    });

    it("should keep polling without errors when localStorage.getItem throws", async () => {
      vi.useFakeTimers();
      try {
        const { useStoragePersistedState } = await importFresh();

        renderHook(() =>
          useStoragePersistedState("poll-error-key", "base", {
            pollingIntervalMs: 100,
          }),
        );

        vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
          throw new DOMException("Access denied", "SecurityError");
        });

        expect(() => vi.advanceTimersByTime(300)).not.toThrow();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
