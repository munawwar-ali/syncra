---
description: 'Run Syncra Silk locally with Docker Compose, try the offline demos, and add offline sync to a React app in about 15 minutes.'
---

# Getting started (15 minutes)

You will run Syncra Silk locally, open the two demo apps, then add offline sync to a small React app.
Syncra Silk is built on [Yjs](https://yjs.dev). Documents are Yjs documents; Syncra Silk adds the server, tenancy, quotas, dashboard and a client runtime.

## 1. Start the stack (about 5 minutes)

You need Docker with Compose v2.

```bash
git clone https://github.com/munawwar-ali/syncra.git
cd syncra
docker compose -f infra/compose/docker-compose.yml up
```

The first start builds the images, so it takes a few minutes. When the `migrate` service finishes, it prints a block like this and saves it to `.syncra/.syncra-demo-credentials.txt`:

```
==================== Syncra demo credentials ====================
Dashboard:         http://localhost:8080/
Login:             demo@syncra.dev
Password:          ...
Publishable key:   pk_live_...
Secret key:        sk_live_...
Demo notes app:    http://localhost:8080/notes/
Demo inspections:  http://localhost:8080/inspection/
```

These are shown once. Rotate them before exposing the instance to a network.

::: warning Status
The compose stack has been validated with `docker compose config`, but its images have not been built or run by the project's author yet. If a step fails, please open an issue.
:::

## 2. Try the demos (about 3 minutes)

1. Open the **notes** app in two browser windows and sign in with two names.
2. Type in one window and watch the other update. Click **Go offline** in the chaos panel, type more, reload the page, then go online. Both windows end with the same text.
3. Open the **inspections** app. Sign in as an Inspector, open a site, start an inspection, then switch your browser to offline mode and keep working.
4. Open the **dashboard** and log in. The overview shows live operations per second; the document inspector lets you scrub through a document's history.

## 3. Add Syncra Silk to your app (about 7 minutes)

Packages are not published to npm yet. Use the workspace packages from the cloned repository (`packages/client`, `packages/react`), or `pnpm pack` them.

Your backend mints a short-lived token for each signed-in user, using your **secret key**. Never ship the secret key to a browser.

```ts
// your backend
const res = await fetch('http://localhost:8080/v1/tokens', {
  method: 'POST',
  headers: {
    authorization: `Bearer ${process.env.SYNCRA_SECRET_KEY}`,
    'content-type': 'application/json',
  },
  body: JSON.stringify({
    userId: 'user-42',
    ttlSeconds: 3600,
    access: [{ collection: 'todos', docs: '*', mode: 'rw' }],
  }),
});
const { token } = await res.json();
```

In the browser:

```tsx
import { createClient } from '@syncra/client';
import { SyncraProvider, useDoc, useYMap, useSyncStatus } from '@syncra/react';

const client = createClient({
  url: 'http://localhost:8080',
  publishableKey: 'pk_live_...',
  getToken: () =>
    fetch('/api/syncra-token')
      .then((r) => r.json())
      .then((j) => j.token),
});

function Todo({ id }: { id: string }) {
  const { doc } = useDoc('todos', id);
  const todo = useYMap<{ title?: string; done?: boolean }>(doc);
  const status = useSyncStatus();
  return (
    <label>
      <input
        type="checkbox"
        checked={todo.done ?? false}
        onChange={(e) => doc?.setFields({ done: e.target.checked })}
      />
      {todo.title ?? '...'} ({status.connection}, {status.pendingOps} unsynced)
    </label>
  );
}

export const App = () => (
  <SyncraProvider client={client}>
    <Todo id="first" />
  </SyncraProvider>
);
```

Edits are written to IndexedDB first, so the app works with no network. They are sent when a connection is available.

## Check that it works

Open the app, turn the network off in your browser tools, change the checkbox, reload, and turn the network back on. The unsynced counter returns to 0, and the dashboard's document browser shows the change.

## Next

- [SDK guide](./sdk-guide.md)
- [Self-hosting](./self-hosting.md)
- [Architecture](./architecture.md)

## What you just built

It helps to know what the pieces do before you debug them.

- **Your backend** holds the secret key and mints short-lived tokens. It decides which collections and documents a user may read or write by putting an `access` list in the token request.
- **The browser SDK** keeps a full copy of each document you open in IndexedDB. Every `setFields` call changes the local Yjs document and is stored on the device before anything is sent.
- **The sync server** receives updates over a WebSocket, commits them to PostgreSQL, acknowledges them, and forwards them to other connected clients.

Because of this split, the UI never waits for the network. The `useSyncStatus()` values (`connection` and `pendingOps`) tell you where each edit is, not whether it will be kept.

## Prerequisites and ports

| You need                    | Why                                                               |
| --------------------------- | ----------------------------------------------------------------- |
| Docker with Compose v2      | Runs the server, worker, databases, Redis and Nginx from one file |
| Git                         | To clone the repository (packages are not on npm yet)             |
| Node.js 22 and pnpm         | Only if you build or pack the client packages yourself            |
| Free ports 8080, 3000, 9090 | Nginx (dashboard and demos), Grafana, Prometheus                  |

If you only want to try the code without Docker, `pnpm dev` starts a local stack with embedded PostgreSQL and one node. It is meant for development, not for running a real service.

## Step by step: your first synced document

1. Start the stack and copy the **publishable key** and **secret key** from the credentials block.
2. Add an endpoint to your backend that calls `POST /v1/tokens` with the secret key, as in the example above, and returns `{ token }` to the signed-in user. Use the user's real id for `userId`, because tokens are issued per user.
3. Create one client with `createClient` and give it `getToken`. The SDK calls it when it connects and again before the token expires, so it must be safe to call repeatedly.
4. Wrap your app in `SyncraProvider` and open a document with `useDoc('todos', 'first')`. Writes go to the local copy first, so this works before the server has seen the document.
5. Make an edit with the network on, then open the dashboard's document inspector and find `todos / first`. You should see the operation there.
6. Repeat the edit offline. The `pendingOps` counter rises, and it drops back to `0` after reconnecting.

TODO: document the other access modes besides `rw` once they are confirmed in the token API reference (`openapi.yaml`).

## Common errors and troubleshooting

| Symptom                                                    | Likely cause                                 | What to do                                                                                                              |
| ---------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `docker compose up` fails with "port is already allocated" | Another program uses 8080, 3000 or 9090      | Stop it, or change the host side of the `ports` entry in the compose file                                               |
| Dashboard login fails                                      | You are using stale credentials              | The block is printed once by `migrate`; read `.syncra/.syncra-demo-credentials.txt`                                     |
| `POST /v1/tokens` returns 401                              | Wrong or missing secret key                  | Send `authorization: Bearer sk_live_...`, and keep the key on the server                                                |
| Status stays `auth-expired`                                | `getToken` fails or returns an expired token | Check your token endpoint's response in the network tab                                                                 |
| Status shows `quota-blocked`                               | A plan limit was reached                     | Edits are kept and retried; check the tenant's plan and usage in the dashboard (TODO: confirm where limits are changed) |
| Status shows `backoff`                                     | The server was unreachable                   | The client retries with exponential backoff and jitter; check `GET /healthz`                                            |
| A browser console error mentions CORS                      | Your app's origin is not allowed             | Add the origin to `CORS_ORIGINS` and restart the server                                                                 |

API errors use a stable code (for example `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `VALIDATION_FAILED` 422, `RATE_LIMITED` 429, `QUOTA_EXCEEDED` 402). `UNAUTHENTICATED`, `RATE_LIMITED`, `QUOTA_EXCEEDED`, `UNAVAILABLE` and `INTERNAL` are marked retryable; the rest are not.

## FAQ

**Do I have to use React?** No. `@syncra/client` is framework-free, and `@syncra/react` is a thin layer of hooks on top. See the [SDK guide](./sdk-guide.md).

**Can I use my own editor?** Yes. `doc.ydoc` is a normal Yjs document, so Yjs bindings for Tiptap, ProseMirror, CodeMirror and Monaco apply.

**Where is the data stored?** On the device in IndexedDB, and on the server in PostgreSQL. Redis only carries hints between server nodes.

**Is this safe to expose to the internet?** Not as shipped. Follow [self-hosting](./self-hosting.md) first: change the secrets and turn off demo mode.

**What if I lose the demo credentials?** Run `docker compose down -v` to remove the volumes and start again, which creates a fresh demo tenant. This deletes the data in the stack.

## Related pages

- [SDK guide](./sdk-guide.md) for every client method and hook
- [Architecture](./architecture.md) for how an edit travels
- [Self-hosting](./self-hosting.md) before you expose the server
- [FAQ](./faq.md) for guarantees and limits
