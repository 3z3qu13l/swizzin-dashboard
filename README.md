<div align="center">

# swizdash

**A modern web dashboard for [swizzin-light](https://github.com/3z3qu13l/swizzin-light) seedboxes.**

Your server, your apps and your torrents on one page, behind the swizzin login: the master manages the server, every other user their own apps.

[![Release](https://img.shields.io/github/v/release/3z3qu13l/swizzin-dashboard?label=release)](https://github.com/3z3qu13l/swizzin-dashboard/releases)
[![CI](https://github.com/3z3qu13l/swizzin-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/3z3qu13l/swizzin-dashboard/actions/workflows/ci.yml)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue)](LICENSE)

![Home: the Master band under swizdash's name, storage, CPU and memory, active downloads and the apps to open](docs/screenshots/home.png)

</div>

> The screenshots use made-up data: user, torrents, disks and addresses are not from a real server.

## Features

| | |
|---|---|
| 🏠 **Home** | What needs a look (failed apps, pending updates, a pending reboot, an almost full disk), disk space, CPU and memory, active torrents, and the running apps to open. |
| 📈 **System** | Live usage, the top processes by CPU and memory, 30 days of history and daily traffic (vnStat). Health: hardware, CPU vulnerabilities, thermal throttling, ECC errors, RAID and S.M.A.R.T., Fail2Ban bans. Copy a diagnostic, clear the history, restart or shut down. |
| 🧩 **Apps** | Every app with its status, version, port, services, files and API key. Start, stop, restart or open it, read the last lines of each service's journal, remove it (its settings are saved first), install the others (those that ask no questions) with `box` and follow the log live. |
| ⬆️ **Updates** | swizzin, swizdash, the installed apps (apt or their latest GitHub release, checked every 6 hours) and the system packages, with the command to run. |
| ⬇️ **Downloads** | Every torrent of rTorrent, qBittorrent, Transmission and Deluge, for every user, read only, filtered by status or client. |
| 🎨 **Your way** | Two layouts (Atelier, a side menu with your apps one click away, or Mosaïque, a board of widgets), five glass themes, panel opacity and header blur. Search any app from the header. |

<table>
  <tr>
    <td><img src="docs/screenshots/system.png" alt="System: live usage, processor, memory and history charts"></td>
    <td><img src="docs/screenshots/apps.png" alt="Apps: installed apps with their status, version and port"></td>
  </tr>
  <tr>
    <td align="center"><b>System</b></td>
    <td align="center"><b>Apps</b></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/downloads.png" alt="Downloads: torrents of every client with status, progress and ratio"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>Downloads</b></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/mosaique.png" alt="The Mosaïque layout: the menu on top, with the Master badge, and the home page as a board of widgets"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>Mosaïque layout</b></td>
  </tr>
</table>

## Install

On a [swizzin-light](https://github.com/3z3qu13l/swizzin-light) server:

```
box install swizdash
```

The address is printed at the end (`https://<server>:8444` unless that port is taken). `box upgrade swizdash` installs the release swizzin pins (after `box update`) and `box remove swizdash` removes it.

Tested on Debian 13. Needs Node.js 24 or newer, which `box` installs if needed.

## Who can log in

swizzin-light has one user, the master below, who logs in with their swizzin password. The dashboard also knows the servers with several users that swizzin set up: each one logs in with their own password (an account with its home in `/home`).

| | The master | Another user |
|---|---|---|
| Apps | every app: install, remove, see its updates (the command to run over SSH), start, stop, logs, files and API keys | only their own instances (`rtorrent@<user>`, `deluged@<user>`…) and the pages each user has (ruTorrent, the download listings): start, stop, restart, open, logs |
| Torrents and quota | every user's | their own |
| Server | System, Updates, reboot, processes, disks, SMART, Fail2Ban | the CPU, memory and network load only |

nginx checks the password and passes the name on, and swizdash trusts it only with the token nginx adds. Every route of the server is the master's unless `server/src/main.ts` declares it with `userRoute`, and `server/test/roles.test.ts` lists those. The root helper runs another user's requests through its `user` command, which refuses a service that is not theirs: a second barrier if one of those routes let another user's unit through. A user's app is listed while their instance is enabled or running: one an admin stopped and disabled is hidden from them.

swizdash keeps its own port on purpose: its protection against requests sent from other sites checks that they come from its own address, and the apps on the main site (`https://<server>/...`) must not share it.

## How it works

| Part | Where | Runs as |
|---|---|---|
| Web app (React, Tailwind, ECharts) | `/opt/swizdash/public` | served by the server below |
| Server (Node.js, no dependency) | `/opt/swizdash/server` | `swizdash`, a system user without a shell |
| Socket for nginx | `/run/swizdash/http.sock` | opened by `swizdash.socket` |
| Root helper | `/usr/local/sbin/swizdash-helper` | root, through one sudo rule |
| History (SQLite) | `/var/lib/swizdash/history.db` | `swizdash` |
| Install and removal logs | `/var/log/swizdash/jobs` | written by root, read by `swizdash` |
| Settings saved before a removal | `/var/backups/swizdash` | root only, never deleted by the dashboard nor by `box remove swizdash` |

### The catalog

`catalog/apps.json` describes the apps `box` can install, and the pages that come with them (a torrent client's directory listing): category, systemd units (a trailing `@` is a per-user unit), web path, files, where the API key is, how to read the version, and whether the installer asks questions. An app missing from the catalog is not shown, and one `box` has no script for cannot be installed: the catalog also holds the apps swizzin had and swizzin-light has not. Each field is described on `CatalogApp` in `server/src/apps.ts`.

### Code layout

| Path | What |
|---|---|
| `server/src/main.ts` | HTTP routes, token and origin checks, static files, the helper-backed reads (SMART, Fail2Ban, quota, downloads) |
| `server/src/apps.ts` | the catalog, systemd states, installed versions |
| `server/src/system.ts`, `history.ts` | live usage from /proc, and its SQLite history |
| `server/src/extra.ts` | traffic, updates (apt, swizzin, GitHub), RAID, platform (DMI, virtualization, CPU vulnerabilities), CPU health, install and removal jobs |
| `server/src/parse.ts` | pure parsers, covered by `server/test` |
| `server/src/helper.ts`, `helper/swizdash-helper` | the sudo bridge, and the root helper whose commands are listed at its end |
| `server/src/journal.ts` | the journal lines for actions and refused requests, and their rate limit |
| `server/src/config.ts` | paths, and the `SWIZDASH_*` variables that override them |
| `web/src/pages`, `components`, `lib` | the pages, shared components, API client and queries (`lib/queries.ts`) |
| `web/public/theme.js` | applies the saved layout and theme before the first paint |

nginx, systemd, sudo and the pinned release are set up by swizzin: `sources/functions/swizdash` and `scripts/{install,remove,upgrade}/swizdash.sh` in [3z3qu13l/swizzin-light](https://github.com/3z3qu13l/swizzin-light).

## Development

```
npm ci --prefix web
npm run check      # types, lint, formatting
npm test           # server, root helper (on Linux only) and web app tests
npm run build      # web app in dist/public
npm run package    # dist/swizdash.tar.gz
```

For the web app, start a server on a test machine with `SWIZDASH_PORT=8799 SWIZDASH_TOKEN_FILE=<file> SWIZDASH_MASTER=<master> node server/src/main.ts` (without the master's name, nobody is the master), open a tunnel with `ssh -L 8799:127.0.0.1:8799 root@<server>`, then run `SWIZDASH_DEV_TOKEN=<token> SWIZDASH_DEV_USER=<user> npm --prefix web run dev`: the user is the swizzin account to be, the master or another one.

To try a local build: `SWIZDASH_ARCHIVE=/root/swizdash.tar.gz box install swizdash` (or `box upgrade swizdash`). Then copy `scripts/smoke.sh` to that server and run it as root: it checks the services, permissions, protections and API.

## Release

1. Set the version in `package.json`, `web/package.json` and `web/package-lock.json` (twice), and give the `CHANGELOG.md` section that number.
2. Push a matching tag (`v0.1.2`) on a commit of `main`. The Release workflow checks that both versions match the tag, then checks, tests, builds and publishes `swizdash.tar.gz` and its `.sha256`, with a build provenance attestation (`gh attestation verify swizdash.tar.gz -R 3z3qu13l/swizzin-dashboard`).
3. Rebuild the tag locally from a clean clone (below) and check that its checksum matches the release's `.sha256`. Do not pin a release that does not match.
4. In [3z3qu13l/swizzin-light](https://github.com/3z3qu13l/swizzin-light), set `swizdash_version` and `swizdash_sha256` in `sources/functions/swizdash`: `box install` and `box upgrade` only install that release.

The archive is reproducible: GNU tar sorts its files, dates them from the last commit (or `SOURCE_DATE_EPOCH`) and sets their owner to root, and gzip leaves out the name and date. To check a checksum, rebuild its tag on Linux from a clean clone (an untracked file in `server/src`, `helper` or `catalog` changes it), like the Release workflow (the same Node version, pinned in `.github/workflows/release.yml` and printed with the tar and gzip versions in its "Toolchain" step), then compare with `swizdash_sha256` and the release's `.sha256`:

```
git checkout v0.1.2
npm ci --prefix web --ignore-scripts && npm run build && npm run package
cat dist/swizdash.tar.gz.sha256
```

## License

GPL-3.0-or-later, like swizzin.
