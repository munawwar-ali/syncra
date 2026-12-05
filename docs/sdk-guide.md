---
description: 'Reference and patterns for the Syncra Silk client SDK and React hooks: documents, collections, sync status, presence, tabs and error handling.'
---

# SDK guide

`@syncra/client` is framework-free. `@syncra/react` adds hooks. Both are ESM and TypeScript-first.

## Create a client

```ts
const client = createClient({
  url: 'https://sync.example.com',
  publishableKey: 'pk_live_...',
  getToken: async () => (await fetch('/api/syncra-token')).json().then((j) => j.token),
  // optional
  storage: 'indexeddb', // or 'memory' for tests
  schemas: { todos: todoSchema }, // anything with safeParse(), e.g. a Zod schema
});
```

`getToken` is called on connect and again before the token expires. Return a token minted by your backend (`POST /v1/tokens`). One client per signed-in user; call `client.clearLocalData()` on logout to remove that user's offline copy.

## Documents

```ts
const doc = client.doc('notes', 'welcome');
await doc.whenLoaded(); // local data is available (works offline)
await doc.whenSynced(); // resolves after the first sync with the server

doc.setFields({ title: 'Hello' }); // root Y.Map named "data"
doc.text().insert(0, 'hi'); // root Y.Text named "text"
doc.close(); // release when you are done
```

`doc.ydoc` is the underlying `Y.Doc`, so any Yjs binding works (Tiptap, ProseMirror, CodeMirror, Monaco). Every local change is saved to IndexedDB before it is offered to the network.

## Collections

A collection lists documents using an index document, so lists work offline too.

```ts
const notes = client.collection('notes');
const doc = notes.create(); // new id, created locally first
notes.setTitle(doc.id, 'Meeting');
notes.list(); // [{ id, title, createdAt, updatedAt }]
notes.remove(doc.id);
```

Collection and document ids must match the patterns in `@syncra/shared` (`COLLECTION_REGEX`, `DOC_ID_REGEX`). Names starting with `__` are reserved.

## Sync status

```ts
client.subscribe((s) => console.log(s.connection, s.pendingOps, s.lastSyncedAt));
```

| `connection`                              | Meaning                                                       |
| ----------------------------------------- | ------------------------------------------------------------- |
| `live`                                    | Connected and up to date                                      |
| `connecting`, `authenticating`, `syncing` | Getting connected or catching up                              |
| `offline`                                 | No network; edits are saved on the device                     |
| `backoff`                                 | Waiting before the next retry (exponential, with full jitter) |
| `quota-blocked`                           | The plan limit was reached; edits are kept and retried        |
| `auth-expired`                            | The token could not be refreshed; sign in again               |
| `error`, `idle`                           | Failure or not started                                        |

## React

| Hook                                          | Returns                                               |
| --------------------------------------------- | ----------------------------------------------------- |
| `useSyncStatus()`                             | The status object above                               |
| `useDoc(collection, id)`                      | `{ doc, state }`, closes the document on unmount      |
| `useYMap(doc, name?, selector?)`              | The root map as JSON; a selector limits re-renders    |
| `useYText(doc, name?)`                        | The root text as a string                             |
| `useCollection(name)`                         | Entries of a collection, reactive and offline-capable |
| `usePresence(doc)` / `usePresenceSetter(doc)` | Other users' cursors and your own presence            |

## Presence

```ts
doc.presence.set({ name: 'Ada', color: '#7c3aed' }); // throttled before sending
```

## Multiple tabs

Tabs of the same user share one connection through a leader (Web Locks, with a BroadcastChannel and localStorage fallback). Closing the leader tab hands over to another tab without losing edits.

## Guarantees and limits

- Delivery is at-least-once, and operations are idempotent, so duplicates are harmless.
- Concurrent edits to text and arrays merge. Concurrent writes to the same map key resolve to one value (last writer by Yjs rules); the other value is discarded.
- On restart, documents that still have unsent edits are re-opened automatically so they sync even if your UI does not show them.
- Local storage can fill up: the client reports a `StorageFullError` and keeps the in-memory copy.
- There are no queries or server-side validation of document contents, and no end-to-end encryption.

## A complete example: a shared checklist

This example uses only the calls described above. It lists items from a collection, adds one, and shows the sync state.

```tsx
import { SyncraProvider, useCollection, useSyncStatus } from '@syncra/react';
import { createClient } from '@syncra/client';

const client = createClient({
  url: 'https://sync.example.com',
  publishableKey: 'pk_live_...',
  getToken: async () => (await fetch('/api/syncra-token')).json().then((j) => j.token),
});

function Checklist() {
  const items = useCollection('checklist'); // reactive, works offline
  const status = useSyncStatus();

  const add = () => {
    const doc = client.collection('checklist').create(); // new id, created locally first
    client.collection('checklist').setTitle(doc.id, 'New item');
    doc.close();
  };

  return (
    <>
      <p>
        {status.connection}, {status.pendingOps} unsynced
      </p>
      <button onClick={add}>Add</button>
      <ul>
        {items.map((i) => (
          <li key={i.id}>{i.title}</li>
        ))}
      </ul>
    </>
  );
}

export const App = () => (
  <SyncraProvider client={client}>
    <Checklist />
  </SyncraProvider>
);
```

Notice that `add` does not `await` anything. The collection entry and the document exist locally the moment the call returns, and they reach the server later.

## Step by step: choosing the right data shape

How you structure a document decides how well it merges. A short checklist:

1. **Use Y.Text for prose.** Two people typing in the same paragraph both keep their characters.
2. **Use separate map keys for independent fields.** `{ title, done }` as two keys lets one person rename while another ticks the box. Both changes survive.
3. **Do not store a whole object under one key** if parts of it change independently. Concurrent writes to one key keep only one value.
4. **Use arrays or one document per item for lists.** Appending to a shared array merges; replacing the whole array does not.
5. **Keep documents small.** A single update is limited to 1 MiB by default (`MAX_UPDATE_BYTES`), so split very large content across documents.

## Validating data with schemas

The `schemas` option accepts any object with `safeParse()`, such as a Zod schema, keyed by collection name. Use it to catch bad shapes on the client. The server does not validate document contents, so a schema is a guard for your own code, not a security boundary.

```ts
import { z } from 'zod';

const todoSchema = z.object({ title: z.string(), done: z.boolean().default(false) });
const client = createClient({ /* ... */ schemas: { todos: todoSchema } });
```

## Logging out and switching users

Create one client per signed-in user. On logout call `client.clearLocalData()` so the next person on a shared device cannot read the previous user's offline copy. If you skip this step, the data stays in IndexedDB.

## Error handling

| Situation               | What you see                        | What to do                                                                                                      |
| ----------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Token endpoint fails    | `connection` becomes `auth-expired` | Fix your endpoint, then sign in again                                                                           |
| Server unreachable      | `offline`, then `backoff`           | Nothing; edits are saved and sent later. Retries use exponential backoff with full jitter, capped at 30 seconds |
| Plan limit reached      | `quota-blocked`                     | Edits are kept and retried; check the tenant's usage in the dashboard                                           |
| Browser storage is full | `StorageFullError`                  | Free space or clear old data; the in-memory copy is kept                                                        |
| Invalid id              | An error when you open the document | Match `COLLECTION_REGEX` and `DOC_ID_REGEX`; do not start names with `__`                                       |

## Troubleshooting

- **Edits do not appear on another device.** Check that both clients use the same collection and document id, and that the token's `access` rules include them. A token without access to a collection cannot read or write it.
- **`pendingOps` never reaches 0.** The client is offline, blocked by quota, or authenticating. Read `connection` first.
- **A value I wrote disappeared.** Two clients wrote the same map key concurrently, and one value won. Split the field into separate keys.
- **The list is empty after sign-in.** Lists use an index document that must sync once. Wait for the first sync; after that it works offline.
- **Re-renders are too frequent.** Pass a selector to `useYMap(doc, name, selector)`.

## FAQ

**Can I use the client without React?** Yes. Use `createClient`, `client.doc` and `client.subscribe` directly.

**Does `doc.close()` delete anything?** No. It releases the in-memory document. Local data stays on the device.

**Can I test without a browser?** Set `storage: 'memory'` for tests.

**Is there end-to-end encryption?** No. See [security](./security.md).

## Related pages

- [Getting started](./getting-started.md) for a first working app
- [Architecture](./architecture.md) for what happens after `setFields`
- [Protocol](./protocol.md) for messages, acknowledgements and reconnect rules
- [FAQ](./faq.md) for guarantees and limits
