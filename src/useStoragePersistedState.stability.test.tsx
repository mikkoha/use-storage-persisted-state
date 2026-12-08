import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { localStorageSync } from "./storage";
import { useStoragePersistedState } from "./useStoragePersistedState";

describe("useStoragePersistedState", () => {
  describe("Referential stability", () => {
    beforeEach(() => {
      window.localStorage.clear();
    });

    afterEach(() => {
      vi.restoreAllMocks();
      window.localStorage.clear();
    });

    it("should keep the same setter and remover when an inline object default is recreated", () => {
      const { result, rerender } = renderHook(
        ({ fallback }) => useStoragePersistedState("stable-setter", fallback),
        { initialProps: { fallback: { count: 0 } } },
      );
      const [, firstSetter, firstRemover] = result.current;

      rerender({ fallback: { count: 0 } });
      rerender({ fallback: { count: 0 } });

      expect(result.current[1]).toBe(firstSetter);
      expect(result.current[2]).toBe(firstRemover);
    });

    it("should use the latest default value in functional updates after the default changes", () => {
      const { result, rerender } = renderHook(
        ({ fallback }) => useStoragePersistedState("latest-default", fallback),
        { initialProps: { fallback: { count: 1 } } },
      );

      rerender({ fallback: { count: 5 } });

      act(() => {
        result.current[1]((prev) => ({ count: prev.count + 1 }));
      });

      expect(result.current[0]).toEqual({ count: 6 });
      expect(window.localStorage.getItem("latest-default")).toBe('{"count":6}');
    });

    it("should use the latest staleValueOnWriteFailure option without a new setter", () => {
      window.localStorage.setItem("latest-option", "old");
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      });

      const { result, rerender } = renderHook(
        ({ policy }) =>
          useStoragePersistedState("latest-option", "base", {
            staleValueOnWriteFailure: policy,
          }),
        { initialProps: { policy: "keep" as "keep" | "remove" } },
      );
      const firstSetter = result.current[1];

      rerender({ policy: "remove" });

      act(() => {
        result.current[1]("new");
      });

      expect(result.current[1]).toBe(firstSetter);
      expect(window.localStorage.getItem("latest-option")).toBe(null);
    });

    it("should not resubscribe when the component re-renders", () => {
      const subscribe = vi.spyOn(localStorageSync, "subscribe");

      const { rerender } = renderHook(
        ({ tick }) => {
          void tick;
          return useStoragePersistedState("no-resubscribe", "base");
        },
        { initialProps: { tick: 0 } },
      );

      rerender({ tick: 1 });
      rerender({ tick: 2 });
      rerender({ tick: 3 });

      expect(subscribe).toHaveBeenCalledTimes(1);
    });

    it("should resubscribe when the key changes", () => {
      const subscribe = vi.spyOn(localStorageSync, "subscribe");

      const { rerender } = renderHook(
        ({ key }) => useStoragePersistedState(key, "base"),
        { initialProps: { key: "first-key" } },
      );

      rerender({ key: "second-key" });

      expect(subscribe).toHaveBeenCalledTimes(2);
      expect(subscribe.mock.calls[1][0]).toBe("second-key");
    });
  });
});
