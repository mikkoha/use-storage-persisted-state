import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Codec } from "./codecs";
import { setStoragePersistedState } from "./storagePersistedState";
import { useStoragePersistedState } from "./useStoragePersistedState";

type Guide = { active: boolean };

const CORRUPT = "{not valid json";

describe("useStoragePersistedState", () => {
  describe("Corrupt stored value", () => {
    beforeEach(() => {
      window.localStorage.clear();
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
      window.localStorage.clear();
    });

    it("should return the default value for a corrupt stored value", () => {
      window.localStorage.setItem("guide", CORRUPT);

      const { result } = renderHook(() =>
        useStoragePersistedState<Guide>("guide", { active: false }),
      );

      expect(result.current[0]).toEqual({ active: false });
    });

    it("should overwrite a corrupt stored value with a direct set", () => {
      window.localStorage.setItem("guide", CORRUPT);

      const { result } = renderHook(() =>
        useStoragePersistedState<Guide>("guide", { active: false }),
      );

      act(() => {
        result.current[1]({ active: true });
      });

      expect(result.current[0]).toEqual({ active: true });
      expect(window.localStorage.getItem("guide")).toBe('{"active":true}');
    });

    it("should not decode the stored value for a direct set", () => {
      window.localStorage.setItem("guide", '{"active":false}');
      const decode = vi.fn((raw: string | null) =>
        raw === null ? null : (JSON.parse(raw) as Guide),
      );
      const codec: Codec<Guide | null> = {
        encode: (value) => JSON.stringify(value),
        decode,
      };

      const { result } = renderHook(() =>
        useStoragePersistedState<Guide | null>("guide", null, { codec }),
      );
      decode.mockClear();

      act(() => {
        result.current[1]({ active: true });
      });

      // getSnapshot may use its cache, but the setter must not decode.
      expect(decode).not.toHaveBeenCalledWith('{"active":false}');
      expect(window.localStorage.getItem("guide")).toBe('{"active":true}');
    });

    it("should pass the default value to a functional update when the stored value is corrupt", () => {
      window.localStorage.setItem("count", CORRUPT);

      const { result } = renderHook(() =>
        useStoragePersistedState<{ n: number }>("count", { n: 10 }),
      );

      act(() => {
        result.current[1]((prev) => ({ n: prev.n + 1 }));
      });

      expect(result.current[0]).toEqual({ n: 11 });
      expect(window.localStorage.getItem("count")).toBe('{"n":11}');
    });

    it("should warn when a functional update replaces a corrupt stored value", () => {
      window.localStorage.setItem("count", CORRUPT);

      const { result } = renderHook(() =>
        useStoragePersistedState<{ n: number }>("count", { n: 0 }),
      );

      act(() => {
        result.current[1]((prev) => ({ n: prev.n + 1 }));
      });

      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining('"count" could not be decoded'),
        expect.anything(),
      );
    });

    it("should log a corrupt stored value only once across rerenders", () => {
      window.localStorage.setItem("guide", CORRUPT);

      const { rerender } = renderHook(() =>
        useStoragePersistedState<Guide>("guide", { active: false }),
      );
      rerender();
      rerender();

      const parseErrors = vi
        .mocked(console.error)
        .mock.calls.filter((args) =>
          String(args[0]).includes('Error parsing storage key "guide"'),
        );
      expect(parseErrors).toHaveLength(1);
    });

    it("should decode again when the stored value changes after a failure", () => {
      window.localStorage.setItem("guide", CORRUPT);

      const { result } = renderHook(() =>
        useStoragePersistedState<Guide>("guide", { active: false }),
      );
      expect(result.current[0]).toEqual({ active: false });

      act(() => {
        setStoragePersistedState<Guide>("guide", { active: true });
      });

      expect(result.current[0]).toEqual({ active: true });
    });
  });
});

describe("setStoragePersistedState", () => {
  describe("Corrupt stored value", () => {
    beforeEach(() => {
      window.localStorage.clear();
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
      window.localStorage.clear();
    });

    it("should overwrite a corrupt stored value with a direct set", () => {
      window.localStorage.setItem("guide", CORRUPT);

      setStoragePersistedState<Guide>("guide", { active: true });

      expect(window.localStorage.getItem("guide")).toBe('{"active":true}');
    });

    it("should pass null to a functional update when the stored value is corrupt", () => {
      window.localStorage.setItem("count", CORRUPT);
      const updater = vi.fn((prev: { n: number } | null) => ({
        n: (prev?.n ?? 0) + 1,
      }));

      setStoragePersistedState<{ n: number }>("count", updater, {
        codec: {
          encode: (value) => JSON.stringify(value),
          decode: (raw) => JSON.parse(raw as string) as { n: number },
        },
      });

      expect(updater).toHaveBeenCalledWith(null);
      expect(window.localStorage.getItem("count")).toBe('{"n":1}');
    });
  });
});
