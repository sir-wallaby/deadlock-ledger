# deadlock-ledger

A self-hosted [Deadlock](https://store.steampowered.com/app/1422450) stat
tracker. It pulls **your own account's** match history straight from Steam's
Game Coordinator and renders it in a single-page web dashboard.

![Ranked season — rank card, MMR history, per-hero record, match list](docs/screenshots/ranked-dashboard1.png)

![Season matches and Match MMR — every player's MMR before → after, plus the rank ladder](docs/screenshots/ranked-dashboard2.png)

![Standard match detail — scoreboard, last hits, net worth, duration](docs/screenshots/standard-match.png)

## Layout

- [`gc-tap/`](gc-tap/) — Rust backend, single binary. Logs in as you (own
  account only) and fetches match history, ranked state, per-match metadata,
  and avatar from the Game Coordinator; publishes the data files when the
  game exits.
- [`deadlock-lwc/`](deadlock-lwc/) — [LWC](https://lwc.dev) on
  [LWR](https://lwr.dev) frontend, served by nginx. Pure client-side, pinned
  to your own account. Reads `/data/*.json` when present, falling back to the
  public [api.deadlock-api.com](https://api.deadlock-api.com/v1) (dev mode,
  and the pre-2026 beta matches the GC no longer retains).

Each dir is a git subtree — start with its `AGENTS.md`.

## gc-tap

```sh
cd gc-tap
cargo build --release
./target/release/deadlock-gc-history login    # interactive (Steam Guard), once
./target/release/deadlock-gc-history fetch    # write the data files
```

State lives in XDG dirs (`~/.config/deadlock-gc-history/` and
`~/.local/share/deadlock-gc-history/`); `status` and `check` verify offline
and end-to-end. `./push.sh` publishes to the deployment host, triggered on
game exit by `game-watch.sh`.

## deadlock-lwc

```sh
cd deadlock-lwc
npm install
npm run dev     # dev server at http://localhost:3000
npm run build   # static build into site/
```

Deployed as a multi-stage Docker build (node builds, nginx serves) that
read-only-mounts the data dir at `/data/`.

## Status

Backend stable. Frontend live for Standard (all-time summary + per-match
detail) and Ranked (season dashboard + match MMR view); Brawl and deeper
per-match stats (teamfight share, damage taken) in progress.