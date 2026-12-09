# use-storage-persisted-state

[![npm version](https://img.shields.io/npm/v/use-storage-persisted-state)](https://www.npmjs.com/package/use-storage-persisted-state)
[![types](https://img.shields.io/npm/types/use-storage-persisted-state)](https://www.npmjs.com/package/use-storage-persisted-state)
[![license](https://img.shields.io/npm/l/use-storage-persisted-state)](LICENSE)
[![bundle size](https://img.shields.io/bundlephobia/min/use-storage-persisted-state)](https://bundlephobia.com/package/use-storage-persisted-state)
[![bundle size (gzip)](https://img.shields.io/bundlephobia/minzip/use-storage-persisted-state)](https://bundlephobia.com/package/use-storage-persisted-state)

Like `useState`, but saved to `localStorage` and kept in sync across components and browser tabs.

Use it for state you want the browser to remember but that isn't worth storing on a server, such as preferences, dismissed banners and unsent form drafts. The hook is fully typed, works with server-side rendering, and can optionally pick up changes made outside React, such as edits in DevTools. It can use `sessionStorage` or plain memory instead of `localStorage`.

For the background and motivation behind this package, see [React localStorage backed state: easy to start, hard to get right](https://mikkohaapanen.com/tech-blog/persisting-react-state-localstorage/).

## Example

Say users can choose between millimeters and inches. They can switch from a toggle in the toolbar or from the settings page, and every measurement in the app has to follow, even after a reload. These components live in different parts of the tree:

```
App
├─ Toolbar
│  └─ UnitsToggle    reads + writes
├─ SettingsPage
│  └─ UnitsSelect    reads + writes
└─ Drawing
   └─ Length ×100    reads only
```

With `useState`, you would keep the value in `App` and pass it down as props or through a context provider. You would also save it in an effect, load it on startup, and listen for `storage` events to update other tabs. With `useStoragePersistedState`, each component uses the same key, and that's all. Whichever control changes the unit, the other control and every `Length` update right away, and so do other open tabs. See [the code for this example](#2-sharing-a-value-between-components).

## Features (Why another storage hook?)

- **Type safety**: Full TypeScript type inference and safety.
- **Sync between components**: Keeps state synchronized across all components using the same key.
- **Cross-tab sync**: Automatically synchronizes state across tabs (using native `StorageEvent`).
- **External change detection**: Optionally detects changes made directly to storage in the same tab (e.g., via DevTools or `window.localStorage.setItem`) using opt-in polling.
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

### 2. Sharing a value between components

Any component using the same key stays in sync, wherever it is in the tree, and so do other tabs. The value survives page reloads, because it is stored in `localStorage` (default). This is the code for the [units example](#example): two components write the value, and `Length` only reads it.

```tsx
import { useStoragePersistedState } from "use-storage-persisted-state";

type Units = "mm" | "in";

// In the toolbar
function UnitsToggle() {
  const [units, setUnits] = useStoragePersistedState<Units>("units", "mm");
  return (
    <button onClick={() => setUnits(units === "mm" ? "in" : "mm")}>
      Units: {units}
    </button>
  );
}

// On the settings page
function UnitsSelect() {
  const [units, setUnits] = useStoragePersistedState<Units>("units", "mm");
  return (
    <select value={units} onChange={(e) => setUnits(e.target.value as Units)}>
      <option value="mm">Millimeters</option>
      <option value="in">Inches</option>
    </select>
  );
}

// Anywhere a measurement is shown; it only reads the value
function Length({ mm }: { mm: number }) {
  const [units] = useStoragePersistedState<Units>("units", "mm");
  return units === "mm" ? <>{mm} mm</> : <>{(mm / 25.4).toFixed(2)} in</>;
}
```

The value is stored as plain `mm` or `in`, so it is easy to read in DevTools. Every component passes the same default; if the defaults differ, each component shows its own default until a value is stored.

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

You can read and write values without using the hook. These utilities still parse via codecs and notify active hooks using the same key. You can, of course, also use window.localStorage/sessionStorage directly, but then you have to handle serialization and hook notifications yourself (unless you enable polling, which picks up such writes after a delay).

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
| `pollingIntervalMs`        | `number` \| `null`                                   | `null`           | Opt-in polling interval (milliseconds) to detect changes made in this tab outside this library (e.g. DevTools). `null` or omitted: no polling. See FAQ.                                                    |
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

### What if a stored value cannot be decoded?

A stored value can be invalid, for example JSON that was edited by hand or written by an older version of your app. If the codec throws while decoding it, the error is logged once and the hook returns `defaultValue`. The next write replaces the invalid value: a functional update gets `defaultValue` as its previous value (`null` with `setStoragePersistedState`). A value that decodes but has the wrong shape is not detected; validate it in a custom codec if that matters (see [Data schema migration with custom codec](#data-schema-migration-with-custom-codec)).

### Why not just use Context or lifted state?

You can. Lifting state up or putting it in a context lets components share a value, but saving that value is a separate job, and it takes more code than it first seems:

- Load the saved value on startup, without a hydration mismatch in server-side rendering.
- Save it on every change, converting values to and from strings.
- Listen for `storage` events so other tabs update.
- Handle full or blocked storage without crashing.
- Keep storage as the only source of truth. A common pattern copies the value into React state and writes it back in an effect. That runs one render late and can overwrite a newer value from another component or tab.

This hook does all of that, and it needs no provider: any component can read the key. Context and lifted state are still the right tools for state that shouldn't outlive the page.

### How is this different from other storage hooks?

This package shares similarities with, for example:

- `use-storage-state`
- `usehooks-ts` (`useLocalStorage`)
- `use-local-storage-state`

Key differences include:

- built-in or custom serialize/deserialize support that saves by default primitive types as simple strings, and objects and arrays as JSON
- automatic in-memory fallback (or, can be used as a memory-only synced state hook)
- robust sync behavior, with opt-in polling for catching all external changes to underlying storage
- full TypeScript type inference and safety
- SSR ready with proper hydration using `useSyncExternalStore` (with React 16.8+ support via shim)
- handles edge-cases like `QuotaExceededError`, and other storage unavailability
- provides read/write utilities for use where hooks cannot be used, while maintaining sync and serialization

### When should I enable polling?

Usually you don't need to. Writes through the hook or the read/write utilities update every hook immediately, and changes from other tabs arrive through the browser's `storage` event (`crossTabSync`). Polling only adds detection of writes made in the same tab outside this library, such as edits in DevTools, direct `window.localStorage.setItem` calls, or third-party scripts. Those changes show up after up to one interval.

Polling is off by default because it runs a timer that reads storage on every tick, even when nothing changes. To enable it for one hook, pass an interval, for example only during development:

```tsx
const [theme, setTheme] = useStoragePersistedState("theme", "light", {
  pollingIntervalMs: import.meta.env.DEV ? 1000 : null,
});
```

Before version 2.0.0, polling was on by default with a 2000 ms interval. To keep that behavior, pass `pollingIntervalMs: 2000`.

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
- [ ] null vs undefined in return value. Should/could we return undefined instead of null when the user defined type is T | undefined? (Currently the returned value is in this case T | undefined | null, but undefined is never actually returned.)
