---
description: 'Run Syncra Silk yourself with Docker Compose: required settings, backups, upgrades, scaling, health checks and troubleshooting.'
---

# Self-hosting

Syncra Silk runs as a set of containers: sync nodes, a worker, three PostgreSQL databases (one control plane and two data shards), Redis, and Nginx. The reference setup is `infra/compose/docker-compose.yml`.

::: warning Status
The compose file passes `docker compose config`, but the images have not been built or run by the project's author. Measured results in [benchmarks](./benchmarks.md) come from a single-node run without Docker.
:::

## Run it

```bash
docker compose -f infra/compose/docker-compose.yml up -d --build
docker compose -f infra/compose/docker-compose.yml up -d --scale server=3   # three sync nodes
```

| URL                                 | What                              |
| ----------------------------------- | --------------------------------- |
| `http://localhost:8080/`            | Dashboard                         |
| `http://localhost:8080/notes/`      | Demo: collaborative notes         |
| `http://localhost:8080/inspection/` | Demo: field inspection PWA        |
| `http://localhost:3000`             | Grafana (Prometheus is pre-wired) |

On first start the `migrate` service creates the schema on all databases and a demo tenant. Its log and `.syncra/.syncra-demo-credentials.txt` show the demo login and keys once.

## Settings you must change before exposing it

The compose file ships development defaults so a fresh clone starts. Copy `.env.example` to `.env` and set at least:

| Variable                     | Purpose                                                                                                                                                                      |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`          | Password for all three databases                                                                                                                                             |
| `JWT_ACCESS_SECRET`          | Signs dashboard sessions (32+ random bytes)                                                                                                                                  |
| `ENCRYPTION_KEY`             | Base64, 32 bytes. Encrypts tenant signing secrets and webhook secrets. **Losing it makes those secrets unrecoverable**                                                       |
| `METRICS_TOKEN`              | When set, `/metrics` requires it as the basic-auth password (Prometheus uses the same value). When empty, `/metrics` is open on the internal network; Nginx never exposes it |
| `PUBLIC_URL`, `CORS_ORIGINS` | Your public address and allowed browser origins                                                                                                                              |
| `DEMO_MODE=false`            | Disables the unauthenticated demo token endpoint and the demo data seed                                                                                                      |
| `SEED_DEMO_TENANT=false`     | Skips creating the demo tenant                                                                                                                                               |
| `TRUST_PROXY=true`           | Only when behind a reverse proxy you control, so rate limits see real client addresses                                                                                       |

Generate secrets with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.

The full list of settings, with defaults, is in `.env.example` and `apps/server/src/config.ts`.

## Plans and billing

Self-hosted installs default to the `selfhost` plan and `BILLING_ENABLED=false`: quotas are not enforced and no invoices are produced. Invoices are simulated; there is no payment provider integration.

## Backups

All state is in PostgreSQL (the control database and the shards). Back up all three databases together with `pg_dump`, plus your `.env`. Redis holds only transient data (fan-out hints, rate limits), and the server recovers from its loss.

## Upgrades

Run `migrate` (it is part of `docker compose up`) before starting new server and worker versions. Take a backup first; there are no down-migrations.

## Operations

- Health: `GET /healthz` (process), `GET /readyz` (databases and Redis).
- Metrics: Prometheus scrapes every node and the worker, with alert rules in `infra/prometheus/alerts.yml`; the Grafana dashboard is provisioned automatically.
- Logs are JSON with a request id. Secrets, tokens and document contents are never logged.
- Scaling: add `--scale server=N`. To add a data shard, see [sharding](./sharding.md).
- Chaos and load tests: `loadtest/` (see [benchmarks](./benchmarks.md)).

## Not provided

No managed backups, no automatic TLS (terminate TLS in front of Nginx), no e-mail delivery (invitation links are shown in the dashboard), no payment processing.

## Step by step: from a fresh clone to a hardened install

1. **Clone and copy settings.** Run `cp .env.example .env`.
2. **Generate secrets.** Make a database password, a `JWT_ACCESS_SECRET` of at least 32 characters, and an `ENCRYPTION_KEY` (base64, 32 bytes) with the command above. Store them in a password manager, not only in `.env`.
3. **Set your addresses.** Put your public URL in `PUBLIC_URL` and your app origins in `CORS_ORIGINS`.
4. **Turn off demo features.** Set `DEMO_MODE=false` and `SEED_DEMO_TENANT=false`.
5. **Start it.** Run `docker compose -f infra/compose/docker-compose.yml up -d --build`.
6. **Check health.** `GET /healthz` answers when the process is up. `GET /readyz` also checks the databases and Redis, so use it for load balancer checks.
7. **Put TLS in front.** There is no automatic TLS. Use a load balancer or reverse proxy, and set `TRUST_PROXY=true` so rate limits see real client addresses.
8. **Take a first backup** before you create real data (see below).

An example `.env` fragment:

```bash
PUBLIC_URL=https://sync.example.com
CORS_ORIGINS=https://app.example.com
DEMO_MODE=false
SEED_DEMO_TENANT=false
TRUST_PROXY=true
METRICS_TOKEN=<random value>
```

## Services in the compose file

| Service                 | Role                                                     | Host port  |
| ----------------------- | -------------------------------------------------------- | ---------- |
| `nginx`                 | Entry point for the dashboard, demos, API and WebSockets | 8080       |
| `server`                | Sync node; scale with `--scale server=N`                 | none       |
| `worker`                | Snapshots, compaction, webhooks, usage rollups, invoices | none       |
| `migrate`               | Creates the schema and, if enabled, the demo tenant      | one-shot   |
| `redis`                 | Fan-out hints, presence, shared rate limits              | none       |
| `prometheus`, `grafana` | Metrics and dashboards                                   | 9090, 3000 |
| `toxiproxy`             | Network fault injection for chaos tests                  | 8474, 8666 |

The compose file also defines the control database (`pg-control`) and the shard databases.

TODO: decide whether `toxiproxy`, Prometheus and Grafana should be published on public interfaces in production; the reference file maps them to host ports for convenience.

## Restoring a backup

1. Stop `server` and `worker`.
2. Restore the control database and both shard databases from the same point in time. Restoring them from different times can leave shard data that the control database does not know about.
3. Restore your `.env`, including the same `ENCRYPTION_KEY`. Without it, tenant signing secrets and webhook secrets cannot be decrypted.
4. Start `server` and `worker`, then check `GET /readyz`.

## Common errors and troubleshooting

| Symptom                                     | Likely cause                                                                                           | Fix                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Server exits at start with a config error   | A required variable is missing or invalid (for example `JWT_ACCESS_SECRET` shorter than 32 characters) | Compare your `.env` with `.env.example`; the server validates settings on boot   |
| `migrate` fails                             | A database is not reachable yet or the password does not match                                         | Check `POSTGRES_PASSWORD` and the database URLs, then run it again               |
| Browser blocked by CORS                     | The origin is missing from `CORS_ORIGINS`                                                              | Add it and restart `server`                                                      |
| Everyone shares one rate limit              | Requests appear to come from the proxy                                                                 | Set `TRUST_PROXY=true` only when a proxy you control is in front                 |
| `/metrics` returns 401                      | `METRICS_TOKEN` is set                                                                                 | Use it as the basic-auth password; Prometheus already uses the same value        |
| Webhooks to a private address fail          | Private targets are blocked by default                                                                 | Use a public endpoint; `WEBHOOK_ALLOW_PRIVATE=true` is for trusted networks only |
| Secrets cannot be decrypted after a restore | A different `ENCRYPTION_KEY` was used                                                                  | Restore the original key                                                         |

## FAQ

**Can I use managed PostgreSQL or Redis?** The settings are plain connection URLs (`CONTROL_DATABASE_URL`, `SHARD_DATABASE_URLS`, `REDIS_URL`). TODO: document tested managed services; none have been tested.

**How many nodes do I need?** One is enough to start. Add more with `--scale server=N` for capacity or availability; see [capacity](./capacity.md) for measured limits.

**How do I upgrade?** Take a backup, then bring the stack up with the new version so `migrate` runs first. There are no down-migrations.

**Does it send e-mail?** No. Invitation links are shown in the dashboard.

**Is Kubernetes supported?** TODO: no Kubernetes manifests are provided in this repository.

## Related pages

- [Deployment](./deployment.md) for the hosted demo setup
- [Security](./security.md) for what the settings protect
- [Sharding](./sharding.md) to add data shards
- [Capacity](./capacity.md) and [benchmarks](./benchmarks.md) for measured numbers
