---
description: 'How Syncra Silk works: client SDK, sync nodes, worker, PostgreSQL shards and Redis, the life of an edit, catch-up, storage and multi-tenancy.'
---

# Architecture overview

Syncra Silk is built on [Yjs](https://yjs.dev). Clients keep a full local copy of each document and exchange Yjs updates with a sync server over WebSockets. PostgreSQL is the source of truth; Redis only carries hints between server nodes.

## Components

```mermaid
flowchart LR
  subgraph Browser
    UI[App UI] --> SDK[Syncra client SDK]
    SDK --> IDB[(IndexedDB<br/>updates + outbox)]
  end
  SDK <-- WebSocket / HTTP --> NGINX[Nginx]
  NGINX --> S1[Sync node 1]
  NGINX --> S2[Sync node N]
  S1 & S2 <-- pub/sub hints --> REDIS[(Redis)]
  S1 & S2 --> CTRL[(Control DB<br/>tenants, keys, audit)]
  S1 & S2 --> SH0[(Shard 0<br/>operations, snapshots)]
  S1 & S2 --> SH1[(Shard 1)]
  W[Worker<br/>snapshots, compaction,<br/>webhooks, invoices] --> CTRL & SH0 & SH1
  DASH[Dashboard] -- REST + SSE --> NGINX
```

| Component  | Role                                                                                                 |
| ---------- | ---------------------------------------------------------------------------------------------------- |
| Client SDK | Local-first storage, outbox, reconnect state machine, multi-tab leader election                      |
| Sync node  | WebSocket gateway, auth, rate limits, per-document write batching, REST API                          |
| Worker     | Snapshots, compaction, checkpoints, webhook delivery, usage rollups, invoices                        |
| Control DB | Tenants, users, API keys, webhooks, usage, audit log                                                 |
| Shards     | Append-only operations and snapshots, assigned by a consistent-hash ring ([sharding](./sharding.md)) |
| Redis      | Cross-node fan-out hints, presence, shared rate-limit buckets. Not a source of truth                 |

## Life of an edit

```mermaid
sequenceDiagram
  participant A as Client A
  participant N as Sync node
  participant P as PostgreSQL shard
  participant B as Client B
  A->>A: apply edit to local Y.Doc, save to IndexedDB + outbox
  A->>N: UPDATE (opId, Yjs update)
  N->>P: append operation (idempotent on clientId + opId)
  P-->>N: committed, seq
  N-->>A: ACK (opId, seq)
  N-->>B: broadcast update (also via Redis to other nodes)
  B->>B: merge into local Y.Doc
```

An edit is acknowledged only after it is committed. If an acknowledgement is lost, the client resends; the server recognizes the operation and acknowledges it again. Delivery is at-least-once, and operations are idempotent.

## Reconnecting and catching up

On connect, the client sends its state vector and receives only what it lacks (delta sync). If a server node misses a broadcast, it notices a gap in the sequence numbers and reads the missing operations from PostgreSQL. A periodic check does the same when Redis was unavailable. Because the database is the truth, losing Redis delays fan-out but loses no data.

## Storage lifecycle

Each document is an append-only log of operations. The worker writes snapshots, verifies that replaying the snapshot yields the same document, and only then deletes the operations it covers. Checkpoints taken over time power the history view and restore.

## Multi-tenancy

Documents and operations are stored with their tenant id, and every lookup is scoped to the caller's tenant. Client tokens are signed with a per-tenant secret, and token access rules limit collections, documents and read/write mode. See [security](./security.md).

## What Syncra Silk is not

It is not a database: there are no queries over document contents. It does not provide end-to-end encryption. Relational sync is out of scope; see the [comparison](./comparison.md).

## Design decisions and why

**Local first.** Every client owns a full copy of the documents it opens. Reads never wait for the network, and the same code path serves online and offline use. The cost is that the device stores data and the server cannot reject an edit based on a query over contents.

**Append-only log in PostgreSQL.** Each edit becomes an immutable operation row. Appending is cheap, replaying is deterministic, and history, restore and audit follow from the same data. The worker's snapshots keep the log from growing without bound.

**Idempotent operations.** The pair of client id and operation id identifies an edit. If an acknowledgement is lost, the client resends and the server answers again without applying the edit twice. This is why delivery can be at-least-once without duplicate data.

**Redis as a hint, not a store.** Nodes publish and subscribe through Redis to forward updates quickly. A node that misses a message notices a gap in sequence numbers and reads from PostgreSQL. Redis also holds presence and shared rate-limit buckets. Losing it slows fan-out but does not lose data.

**A control plane separate from data.** Tenants, users, keys, webhooks, usage and the audit log live in the control database. Documents and operations live in shards, placed by a consistent-hash ring, so you can add shards without rewriting the control data. See [sharding](./sharding.md).

## Step by step: tracing one edit through the system

1. You call `doc.setFields({ done: true })`. The local Y.Doc changes immediately and the UI re-renders.
2. The SDK writes the Yjs update to IndexedDB and puts it in the outbox with an operation id.
3. If a connection is live, the SDK sends an `UPDATE` message over the WebSocket. If not, the update waits and `pendingOps` counts it.
4. A sync node checks the token's access rules, applies rate limits, and batches writes for the document in short windows (`BATCH_WINDOW_MS`, 20 ms by default).
5. The node appends the operation to the document's shard. When the commit succeeds, it sends an `ACK` with the sequence number.
6. The node broadcasts the update to other connected clients and, through Redis, to other nodes.
7. Receiving clients merge the update into their own Y.Doc. Yjs guarantees that all copies converge, regardless of arrival order.
8. Later the worker takes a snapshot, verifies that replaying it matches the live document, and removes the covered operations.

## Failure behaviour

| Event                        | Effect                                   | Recovery                                                                      |
| ---------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------- |
| A sync node stops            | Its WebSocket clients disconnect         | They reconnect through Nginx to another node and catch up with a state vector |
| Redis is unavailable         | Cross-node fan-out is delayed            | Nodes read gaps from PostgreSQL; rate limits fall back to per-node buckets    |
| The worker stops             | Snapshots, compaction and webhooks pause | The log keeps growing; restart the worker and it resumes                      |
| A client is offline for days | Its edits wait in IndexedDB              | Delta sync on reconnect; concurrent changes merge                             |

TODO: add measured recovery times once they are recorded in [benchmarks](./benchmarks.md); none are claimed here.

## Troubleshooting by layer

- **Edits reach the server but not another client.** Check that both clients open the same document and that the second token allows reading it. Then check `GET /readyz`, which includes Redis.
- **Clients keep reconnecting.** Look at `GET /healthz` first, then the node logs, which are JSON with a request id. Secrets, tokens and document contents are never logged.
- **History is missing recent changes.** Checkpoints are taken at intervals (`CHECKPOINT_INTERVAL_MS`, five minutes by default), so very recent changes may not have one yet.
- **Database load is high.** Check how often snapshots run (`SNAPSHOT_EVERY_OPS`, `SNAPSHOT_EVERY_BYTES`, `SNAPSHOT_IDLE_MS`).

## FAQ

**Is PostgreSQL required?** Yes. It is the source of truth.

**Can several nodes serve the same document?** Yes. Nodes share state through PostgreSQL, and Redis speeds up fan-out between them.

**What happens to old operations?** The worker deletes them only after a verified snapshot covers them.

**Does Syncra Silk merge relational data?** No. See the [comparison](./comparison.md).

## Related pages

- [Protocol](./protocol.md) for message formats
- [Security](./security.md) for tenancy and tokens
- [Sharding](./sharding.md) for adding data shards
- [SDK guide](./sdk-guide.md) for the client side
