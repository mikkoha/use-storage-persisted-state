# use-storage-persisted-state

[![npm version](https://img.shields.io/npm/v/use-storage-persisted-state)](https://www.npmjs.com/package/use-storage-persisted-state)
[![types](https://img.shields.io/npm/types/use-storage-persisted-state)](https://www.npmjs.com/package/use-storage-persisted-state)
[![license](https://img.shields.io/npm/l/use-storage-persisted-state)](LICENSE)
[![bundle size](https://img.shields.io/bundlephobia/min/use-storage-persisted-state)](https://bundlephobia.com/package/use-storage-persisted-state)
[![bundle size (gzip)](https://img.shields.io/bundlephobia/minzip/use-storage-persisted-state)](https://bundlephobia.com/package/use-storage-persisted-state)

A robust, type-safe React hook for persisting state backed by `localStorage`, `sessionStorage`, or memory.

`useStoragePersistedState` works like `useState`, but it automatically persists your state to the browser and keeps it synchronized across all components, tabs, and even direct localStorage changes, or manual changes in DevTools.

For the background and motivation behind this package, see [React localStorage backed state: easy to start, hard to get right](https://mikkohaapanen.com/tech-blog/persisting-react-state-localstorage/).

## Features (Why another storage hook?)

- **Type safety**: Full TypeScript type inference and safety.
- **Sync between components**: Keeps state synchronized across all components using the same key.
- **Cross-tab sync**: Automatically synchronizes state across tabs (using native `StorageEvent`).
- **External change detection**: Detects changes made directly to storage (e.g., via DevTools or `window.localStorage.setItem`) using (optional) polling.
- **SSR ready**: Safe for Server-Side Rendering (e.g., Next.js) using proper hydration techniques (React `useSyncExternalStore` with a shim for React 16.8+ support).
- **Custom serialization**: Supports custom serializer implementation for advanced use cases like data schema migration.
- **Graceful error handling**: Automatically falls back to in-memory storage if `QuotaExceededError` occurs or storage is unavailable.

## Installation

```bash
npm install use-storage-persisted-state
```

## Usage

### 1. Basic usage

```tsx
import { useStoragePersistedState } from "use-storage-persisted-state";

function Counter() {
  const [count, setCount] = useStoragePersistedState("count", 0);

  return (
    <button onClick={() => setCount((prev) => prev + 1)}>Count: {count}</button>
  );
}
```

### 2. Basic sync example

Any component using the same key will stay in sync, even across different tabs. The state survives page reloads, because it is stored in `localStorage` (default).

```tsx
import { useStoragePersistedState } from "use-storage-persisted-state";

function ComponentA() {
  const [username, setUsername] = useStoragePersistedState(
    "user_name",
    "Guest",
  );
  return (
    <input value={username} onChange={(e) => setUsername(e.target.value)} />
  );
}

function ComponentB() {
  const [username] = useStoragePersistedState("user_name", "Guest");
  return <p>Hello, {username}!</p>;
}
```

### 3. Explicit codec (undefined default value)

If your default value is `undefined` or `null`, you must provide an explicit codec so the hook knows how to serialize/deserialize the data.

```tsx
import {
  useStoragePersistedState,
  StringCodec,
} from "use-storage-persisted-state";

function FavoriteColor() {
  // We use StringCodec explicitly since defaultValue is undefined and Codec cannot be inferred.
  const [color, setColor] = useStoragePersistedState<string | undefined>(
    "favorite_color",
    undefined,
    { codec: StringCodec },
  );

  return (
    <input
      value={color ?? ""}
      onChange={(e) => setColor(e.target.value || undefined)}
      placeholder="Enter your favorite color"
    />
  );
}
```

```tsx
import {
  useStoragePersistedState,
  JsonCodec,
} from "use-storage-persisted-state";

function UserProfile() {
  // We use JsonCodec explicitly since Codec inference from 'null' is ambiguous (could be string | null, number | null, etc.)
  const [user, setUser] = useStoragePersistedState<{ name: string } | null>(
    "user_profile",
    null,
    { codec: JsonCodec },
  );

  if (!user)
    return <button onClick={() => setUser({ name: "Alice" })}>Login</button>;

  return <div>Welcome, {user.name}</div>;
}
```

By default, the codec is inferred from the type of `defaultValue` if possible.

- If `defaultValue` is a primitive type (string, number, boolean), the value is stored as a simple string (with StringCodec, NumberCodec, or BooleanCodec respectively).
- If `defaultValue` is an object or array, a built-in `JsonCodec` is used by default.
- There is nothing magical about codecs; they are just objects with `encode` (e.g., `JSON.stringify`) and `decode` (e.g., `JSON.parse`) methods. You can provide your own codec for custom serialization logic.

### 4. Read and write outside React

You can read and write values without using the hook. These utilities still parse via codecs and notify active hooks using the same key. You can, of course, also use window.localStorage/sessionStorage directly, but then you have to handle serialization and hook notifications yourself (if you're not using polling or want immediate updates).

```tsx
import {
  readStoragePersistedState,
  setStoragePersistedState,
  JsonCodec,
} from "use-storage-persisted-state";

// Read a number value with inferred NumberCodec.
const count = readStoragePersistedState("count", 0);

// Explicit codec is required since the default value is null.
const user = readStoragePersistedState<{ name: string } | null>(
  "user_profile",
  null,
  { codec: JsonCodec },
);

// Write an object value with inferred JsonCodec.
setStoragePersistedState("user_profile", { name: "Alice" });
```

### More examples

More type-checked usage examples live in `examples/`-folder.

## Advanced usage

### Data schema migration with custom codec

You can handle schema migrations (e.g., renaming fields) by creating a custom codec.

```tsx
import {
  useStoragePersistedState,
  Codec,
  JsonCodec,
} from "use-storage-persisted-state";

interface OldSettings {
  darkMode: boolean;
}

interface NewSettings {
  theme: "dark" | "light";
}

const SettingsCodec: Codec<NewSettings> = {
  encode: (value) => JSON.stringify(value),
  decode: (value) => {
    if (value === null) return { theme: "light" };

    try {
      const parsed = JSON.parse(value);

      // Migration logic: convert old boolean to new string enum
      if ("darkMode" in parsed) {
        return { theme: parsed.darkMode ? "dark" : "light" };
      }

      return parsed;
    } catch {
      return { theme: "light" };
    }
  },
};

function Settings() {
  const [settings, setSettings] = useStoragePersistedState<NewSettings>(
    "app_settings",
    { theme: "light" },
    { codec: SettingsCodec },
  );

  return <div>Current Theme: {settings.theme}</div>;
}
```

## Options

`useStoragePersistedState(key, defaultValue, options)`

- `key: string` - The storage key to be used with `localStorage`, `sessionStorage`, or `memory` storage.
- `defaultValue: T` - The default value to use if there is no value in storage. Note: this is not just the initial value; it is returned whenever the stored value is missing (e.g., after removal or a read error).
- `options?: StoragePersistedStateOptions<T>` - Optional configuration object. See table below.

| Option                     | Type                                                 | Default          | Description                                                                                                                                                                                                |
| -------------------------- | ---------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `codec`                    | `Codec<T>`                                           | Inferred         | Defines how to encode/decode values. Required if `defaultValue` is `null`/`undefined`.                                                                                                                     |
| `storageType`              | `'localStorage'` \| `'sessionStorage'` \| `'memory'` | `'localStorage'` | Which storage backend to use. `memory` is a simple in-memory storage that does not persist across reloads.                                                                                                 |
| `crossTabSync`             | `boolean`                                            | `true`           | Enables syncing between tabs via listening to native `StorageEvent`.                                                                                                                                       |
| `pollingIntervalMs`        | `number` \| `null`                                   | `2000`           | Polling interval (milliseconds) to detect changes made outside this hook (e.g. devtools). Set `null` to disable polling.                                                                                   |
| `staleValueOnWriteFailure` | `'keep'` \| `'remove'`                               | `'keep'`         | What to do with the value already in storage when a write fails (e.g. `QuotaExceededError`). `'remove'` deletes it so later page loads don't read an outdated value, then retries the write once. See FAQ. |

## FAQ

### Why the Codecs? Why not just use JSON for everything?

Using JSON for everything works, but it has some downsides:

- All primitive values are not handled by `JSON.stringify` and `JSON.parse` as cleanly as one might expect in this context.
  - `hello` (string) becomes `"hello"` in storage (note the literal quotes).
  - Parsing a string value that looks like JSON (e.g., `{"name":"Alice"}`) will return an object, not the original string.
  - Parsing a string without literal quotes (e.g., `hello`) will throw a syntax error.
  - `number`: Special values like `NaN`, `Infinity`, and `-Infinity` are not preserved. They all become `null`.

- This can lead to confusion and bugs, especially if localStorage is accessed directly or by other libraries or debugged via DevTools. Or, if the project already uses localStorage before adding this hook. Or, if you want to remove, or prepare for the possibility of removing, the hook later but keep using the stored data.

### How is `QuotaExceededError` handled?

If `localStorage` or `sessionStorage` is full, writing to it will typically throw a `QuotaExceededError`. This library catches the error and keeps the new value in memory for that key, and logs a warning once per key. Your application won't crash, and all hooks in the tab see the new value until the page is reloaded, even though it couldn't be persisted.

While a key is held in memory, a successful write to the same key from another tab replaces the in-memory value, and the next successful write in this tab moves the key back to storage.

By default, the previous value stays in storage, so a later page load reads that older value. Set `staleValueOnWriteFailure: 'remove'` to delete it instead: later page loads then get `defaultValue` rather than an outdated value. With `'remove'`, the write is retried once after the old value is removed, which often succeeds because removing it frees space.

### What if storage is not available at all?

Accessing `localStorage` or `sessionStorage` can throw (e.g. when cookies are blocked or in a sandboxed iframe), or the storage can be `null` when it is disabled. In these cases the library logs a warning and uses in-memory storage for the whole page session. Hooks keep working and stay in sync within the tab, but values are not persisted and are not synced across tabs. A read that throws is treated as a missing key, so the hook returns `defaultValue`.

### How is this different from other storage hooks?

This package shares similarities with, for example:

- `use-storage-state`
- `usehooks-ts` (`useLocalStorage`)
- `use-local-storage-state`

Key differences include:

- built-in or custom serialize/deserialize support that saves by default primitive types as simple strings, and objects and arrays as JSON
- automatic in-memory fallback (or, can be used as a memory-only synced state hook)
- robust sync behavior with optional polling for catching all external changes to underlying storage
- full TypeScript type inference and safety
- SSR ready with proper hydration using `useSyncExternalStore` (with React 16.8+ support via shim)
- handles edge-cases like `QuotaExceededError`, and other storage unavailability
- provides read/write utilities for use where hooks cannot be used, while maintaining sync and serialization

### How does the hook handle null and undefined values?

When the state is set to `null` or `undefined`, the hook will remove the corresponding item from the underlying storage (`localStorage`/`sessionStorage`). This means that subsequent reads will return the `defaultValue` provided to the hook until an explicit value is set.

## Publishing

Follow this checklist to publish a new version.

### One-time setup

- Ensure you have npm access to the package: `npm whoami` and `npm owner ls use-storage-persisted-state`.

### Release checklist

1. Bump the version: `npm version patch|minor|major` (this creates a git tag).
2. Push the changes and tag: `git push && git push --tags`
3. Run release checks and build the package:`npm run prepublishOnly`
4. Verify the tarball contents: `npm pack --dry-run`
5. Publish: `npm publish` (might need `npm login` first).

## TODO

- [ ] Better type inference for null/undefined default value cases. Could we get rid of the explicit codec requirement in these cases?
- [ ] Does the name "coded" make the serializer/deserializer concept sound too complicated? Should rename to "serializer" or similar?
- [ ] Global config
- [ ] Polling should be disabled by default?
- [ ] null vs undefined in return value. Should/could we return undefined instead of null when the user defined type is T | undefined? (Currently the returned value is in this case T | undefined | null, but undefined is never actually returned.)
