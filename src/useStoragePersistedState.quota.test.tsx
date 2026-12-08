import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setStoragePersistedState } from "./storagePersistedState";
import { useStoragePersistedState } from "./useStoragePersistedState";

const createQuotaError = () =>
  new DOMException("Quota exceeded", "QuotaExceededError");

describe("useStoragePersistedState", () => {
  describe("Quota fallback", () => {
    beforeEach(() => {
      window.localStorage.clear();
      window.sessionStorage.clear();
      vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
      window.localStorage.clear();
      window.sessionStorage.clear();
    });

    it("updates in memory when localStorage.setItem throws", async () => {
      const key = "quota-key";
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw createQuotaError();
      });

      const hookA = renderHook(() => useStoragePersistedState(key, "base"));
      const hookB = renderHook(() => useStoragePersistedState(key, "base"));

      act(() => {
        hookA.result.current[1]("next");
      });

      expect(hookA.result.current[0]).toBe("next");
      expect(window.localStorage.getItem(key)).toBe(null);

      await waitFor(() => {
        expect(hookB.result.current[0]).toBe("next");
      });
    });

    it("clears the in-memory fallback when removeItem is called", () => {
      const key = "quota-remove";
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw createQuotaError();
      });

      const { result } = renderHook(() =>
        useStoragePersistedState(key, "base"),
      );

      act(() => {
        result.current[1]("next");
      });

      expect(result.current[0]).toBe("next");

      act(() => {
        result.current[2]();
      });

      expect(result.current[0]).toBe("base");
    });

    it("clears fallback after localStorage writes succeed again", () => {
      const key = "quota-recover";
      const originalSetItem = Storage.prototype.setItem;
      const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
      setItemSpy.mockImplementationOnce(() => {
        throw createQuotaError();
      });
      setItemSpy.mockImplementation(function (this: Storage, item, value) {
        return originalSetItem.call(this, item, value);
      });

      const hookA = renderHook(() => useStoragePersistedState(key, "base"));

      act(() => {
        hookA.result.current[1]("first");
      });

      expect(hookA.result.current[0]).toBe("first");
      expect(window.localStorage.getItem(key)).toBe(null);

      act(() => {
        hookA.result.current[1]("second");
      });

      expect(window.localStorage.getItem(key)).toBe("second");

      const hookB = renderHook(() => useStoragePersistedState(key, "base"));
      expect(hookB.result.current[0]).toBe("second");
    });

    it("falls back to memory when sessionStorage.setItem throws", async () => {
      const key = "session-quota";
      const originalSetItem = Storage.prototype.setItem;
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
        this: Storage,
        item,
        value,
      ) {
        if (this === window.sessionStorage) {
          throw createQuotaError();
        }
        return originalSetItem.call(this, item, value);
      });

      const hookA = renderHook(() =>
        useStoragePersistedState(key, "base", {
          storageType: "sessionStorage",
        }),
      );
      const hookB = renderHook(() =>
        useStoragePersistedState(key, "base", {
          storageType: "sessionStorage",
        }),
      );

      act(() => {
        hookA.result.current[1]("next");
      });

      expect(hookA.result.current[0]).toBe("next");
      expect(window.sessionStorage.getItem(key)).toBe(null);

      await waitFor(() => {
        expect(hookB.result.current[0]).toBe("next");
      });
    });
    it("should warn once per key when a write falls back to memory", () => {
      const key = "quota-warn";
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw createQuotaError();
      });

      const { result } = renderHook(() =>
        useStoragePersistedState(key, "base"),
      );

      act(() => {
        result.current[1]("first");
      });
      act(() => {
        result.current[1]("second");
      });

      const fallbackWarnings = vi
        .mocked(console.warn)
        .mock.calls.filter((call) => String(call[0]).includes(`"${key}"`));
      expect(fallbackWarnings).toHaveLength(1);
      expect(result.current[0]).toBe("second");
    });

    it("should keep the outdated value in storage by default when a write fails", () => {
      const key = "quota-keep";
      window.localStorage.setItem(key, "old");
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw createQuotaError();
      });

      const { result } = renderHook(() =>
        useStoragePersistedState(key, "base"),
      );

      act(() => {
        result.current[1]("new");
      });

      expect(result.current[0]).toBe("new");
      expect(window.localStorage.getItem(key)).toBe("old");
    });

    it("should remove the outdated value from storage when staleValueOnWriteFailure is 'remove'", () => {
      const key = "quota-remove-stale";
      window.localStorage.setItem(key, "old");
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw createQuotaError();
      });

      const { result } = renderHook(() =>
        useStoragePersistedState(key, "base", {
          staleValueOnWriteFailure: "remove",
        }),
      );

      act(() => {
        result.current[1]("new");
      });

      expect(result.current[0]).toBe("new");
      expect(window.localStorage.getItem(key)).toBe(null);
    });

    it("should persist the value when the retry after removing the outdated value succeeds", () => {
      const key = "quota-retry";
      window.localStorage.setItem(key, "old");
      const originalSetItem = Storage.prototype.setItem;
      // Simulate a full storage where only the space taken by the old value is free.
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
        this: Storage,
        item,
        value,
      ) {
        if (this.getItem(item) !== null) throw createQuotaError();
        return originalSetItem.call(this, item, value);
      });

      const { result } = renderHook(() =>
        useStoragePersistedState(key, "base", {
          staleValueOnWriteFailure: "remove",
        }),
      );

      act(() => {
        result.current[1]("new");
      });

      expect(result.current[0]).toBe("new");
      expect(window.localStorage.getItem(key)).toBe("new");
    });

    it("should remove the outdated value with setStoragePersistedState when staleValueOnWriteFailure is 'remove'", () => {
      const key = "quota-remove-imperative";
      window.localStorage.setItem(key, "old");
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw createQuotaError();
      });

      setStoragePersistedState(key, "new", {
        staleValueOnWriteFailure: "remove",
      });

      expect(window.localStorage.getItem(key)).toBe(null);
    });

    it("should show another tab's value after a storage event while the key is held in memory", () => {
      const key = "quota-cross-tab";
      const setItemSpy = vi
        .spyOn(Storage.prototype, "setItem")
        .mockImplementation(() => {
          throw createQuotaError();
        });

      const { result } = renderHook(() =>
        useStoragePersistedState(key, "base"),
      );

      act(() => {
        result.current[1]("local-memory");
      });
      expect(result.current[0]).toBe("local-memory");

      setItemSpy.mockRestore();
      act(() => {
        // Simulate another tab writing the key successfully
        window.localStorage.setItem(key, "from-other-tab");
        window.dispatchEvent(
          new StorageEvent("storage", {
            key,
            newValue: "from-other-tab",
            storageArea: window.localStorage,
          }),
        );
      });

      expect(result.current[0]).toBe("from-other-tab");
    });
  });
});
