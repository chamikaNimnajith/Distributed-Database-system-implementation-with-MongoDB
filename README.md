# MERN + MongoDB Replica Set CRUD Demo

This project replaces your manual `docker run` commands with a single
`docker-compose.yml`, and adds a small MERN (MongoDB, Express, React, Node)
app that performs CRUD against the replica set.

## Project layout

```
mern-mongo-replica/
├── docker-compose.yml
├── mongo-init/
│   └── init-replica.sh      # auto-runs rs.initiate() once nodes are up
├── backend/                 # Express + Mongoose API
│   ├── Dockerfile
│   ├── package.json
│   ├── server.js
│   ├── models/Item.js
│   └── routes/items.js
└── frontend/                 # React UI
    ├── Dockerfile
    ├── package.json
    ├── public/index.html
    └── src/
        ├── index.js
        ├── index.css
        └── App.js
```

## What docker-compose does

- `node01`, `node02`, `node03`: the three `mongo:4.0.4` replica set members,
  exposed on host ports `30001`, `30002`, `30003` (matching your original
  `docker run` commands), each with its own named volume for persistence.
- `mongo-setup`: a one-shot helper container. It waits until all three nodes
  respond to a ping, then runs the exact same `rs.initiate()` config you used
  manually. It's idempotent — if you restart the stack and the replica set
  is already initiated, it just skips.
- `backend`: Node/Express API, connects to the replica set using the
  connection string `mongodb://node01:27017,node02:27017,node03:27017/merncrud?replicaSet=mongoSet`,
  and retries on startup in case Mongo isn't fully ready yet.
- `frontend`: React dev server on port 3000, calls the backend at
  `http://localhost:5000/api/items`.

All containers share one custom bridge network, `mongoNet`, so container
names (`node01`, `node02`, `node03`) resolve via Docker's internal DNS —
exactly like in your manual setup.

## How to run it

1. Put all these files on your Docker host, preserving the folder structure.
2. From the project root:
   ```bash
   sudo docker compose up -d --build
   ```
   (or `docker-compose up -d --build` on older installs)
3. Watch the replica set initiate:
   ```bash
   sudo docker logs -f mongo-setup
   ```
   You should see it wait for each node, then print
   `Replica set mongoSet is initiated and ready.`
4. Once that's done, the backend will connect (it retries automatically).
   Check it:
   ```bash
   sudo docker logs -f backend
   ```
   Look for `Connected to MongoDB replica set: ...` and
   `Backend API listening on port 5000`.
5. Open the app in a browser: **http://localhost:3000**

## Verifying the replica set manually (optional)

Same as before, just against the compose-managed containers:

```bash
sudo docker exec -it node01 mongo
rs.status()
```

You should see one PRIMARY and two SECONDARY members named
`node01:27017`, `node02:27017`, `node03:27017`.

## Using the app

- Add an item with the form (name required, description and quantity
  optional).
- Edit / Delete using the row buttons.
- Every write goes to the PRIMARY and reads use the default read
  preference (primary), so you're exercising the real replica set, not a
  standalone Mongo instance.

## Testing the API directly (optional)

```bash
curl http://localhost:5000/api/health

curl -X POST http://localhost:5000/api/items \
  -H "Content-Type: application/json" \
  -d '{"name":"Keyboard","description":"Mechanical","quantity":5}'

curl http://localhost:5000/api/items
```

## Tearing down

```bash
sudo docker compose down
```

Add `-v` if you also want to delete the Mongo data volumes:
```bash
sudo docker compose down -v
```

## Handling primary failover gracefully

If you stop the current PRIMARY (`docker stop node0X`) and refresh the app,
there's an unavoidable window — usually ~10-12 seconds — where the replica
set has no PRIMARY while the other two nodes detect the failure and hold an
election. This build handles that window as follows:

1. **Reads keep working during the election.** The backend's Mongo
   connection uses `readPreference: "primaryPreferred"`, and the GET routes
   set it explicitly too. That means `GET /api/items` gets served from a
   SECONDARY the moment there's no PRIMARY, instead of erroring. Writes
   (`POST`/`PUT`/`DELETE`) still need a PRIMARY, so those will fail/queue
   until the election finishes — that's expected and correct (you don't want
   writes going to a node that might not survive as primary).
2. **The driver waits instead of failing instantly.**
   `serverSelectionTimeoutMS: 15000` and `heartbeatFrequencyMS: 2000` mean
   the Node driver tolerates the election window and notices the new
   PRIMARY quickly once elected, rather than erroring after 5s during a
   scenario that resolves in ~10s.
3. **The frontend never blanks the screen.** `App.js` no longer clears the
   item list on a failed fetch — it keeps showing the last successful
   result, shows a small "Reconnecting..." banner, and retries with
   exponential backoff (1s -> 1.5s -> ... capped at 8s) plus a steady 5s
   background poll, until the API responds again.
4. **(Optional) Shrink the election timeout itself.** `mongo-init/init-replica.sh`
   has a commented-out block that lowers `electionTimeoutMillis` from the
   10s default to 2s via `rs.reconfig()`. This shortens the outage window
   further, at the cost of the replica set being more trigger-happy about
   calling elections on transient blips (fine for a local demo; think twice
   in production).

With just fixes 1-3 in place: stopping the primary now causes at most a
brief "Reconnecting..." banner instead of an empty page, and the moment a
new PRIMARY is elected, the poll picks it back up automatically — no manual
refresh needed.

## Notes / things worth knowing

- `mongo:4.0.4` is quite old (2018-era). It works fine for this demo, but if
  you don't specifically need that version, consider a newer image (e.g.
  `mongo:6.0`) for security patches — the compose file and init script would
  need `mongo` shell replaced with `mongosh` in that case.
- The frontend runs via `react-scripts start` (the CRA dev server) inside
  the container for simplicity. For a production build, you'd instead build
  static files (`npm run build`) and serve them with something like nginx.
- If you ever see the backend stuck retrying, it almost always means
  `mongo-setup` hasn't finished electing a PRIMARY yet — just give it another
  10–20 seconds; `docker-compose`'s `depends_on` only waits for container
  start, not for replica set readiness, which is why the backend has its own
  retry loop.
