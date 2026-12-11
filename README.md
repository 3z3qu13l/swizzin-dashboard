# swizdash

A web dashboard for [swizzin](https://swizzin.ltd) seedboxes. It runs next to the swizzin panel, on its own HTTPS port, behind the swizzin login of the master user.

- **Home**: what needs a look (failed apps, pending updates), disk space, CPU and memory, active torrents, and the running apps to open.
- **System**: an Activity tab with live usage, 30 days of history and daily traffic (vnStat); a Health tab with hardware, CPU vulnerabilities, thermal throttling and ECC memory errors, RAID and SMART, Fail2Ban bans. Copy a diagnostic for a bug report, clear the history, restart or shut down the server.
- **Apps**: every installed app with its status, version, port, services, files and API key, filtered by installed, running, stopped, with an update, or available. Start, stop, restart, open or remove each app, and install the others with `box`, following the log while it runs.
- **Updates**: whether swizzin, swizdash, the installed apps and the system packages are up to date, with the command to run. The apps are checked against apt, or against their project's latest release on GitHub every 6 hours: GitHub sees which of those apps the server has.
- **Downloads**: every torrent of rTorrent, qBittorrent, Transmission and Deluge, read only, filtered by status or client.
- **Header**: search an app to open it, live CPU, memory and network, and the theme button: the layout, five glass themes, the panel opacity and the header blur, to taste.
- **Two layouts**: Atelier, the menu on the left with the installed apps by category one click away (Open), or Mosaïque, the menu in the header and each page a board of widgets in up to three columns, Apps with a widget per category.

## Install

From a swizzin server whose `/etc/swizzin` comes from [3z3qu13l/swizzin](https://github.com/3z3qu13l/swizzin):

```
box install swizdash
```

The address is printed at the end (`https://<server>:8444` unless that port is taken). `box upgrade swizdash` installs the release swizzin pins (after `box update`) and `box remove swizdash` removes it.

Tested on Debian 13 and Ubuntu 26.04. Needs Node.js 24 or newer, which `box` installs if needed.

## How it works

| Part | Where | Runs as |
|---|---|---|
| Web app (React, Tailwind, ECharts) | `/opt/swizdash/public` | served by the server below |
| Server (Node.js, no dependency) | `/opt/swizdash/server` | `swizdash`, a system user without a shell |
| Socket for nginx | `/run/swizdash/http.sock` | opened by `swizdash.socket` |
| Root helper | `/usr/local/sbin/swizdash-helper` | root, through one sudo rule |
| History (SQLite) | `/var/lib/swizdash/history.db` | `swizdash` |
| Install and removal logs | `/var/log/swizdash/jobs` | written by root, read by `swizdash` |

### Security model

The dashboard can start services and run `box` as root, so every layer limits what a request can do:

1. **nginx** asks for the swizzin master's password, the only account allowed in.
2. nginx talks to the server through a **unix socket** opened by systemd, that only the `www-data` group can use, and adds a **secret token** to each request. The token sits in a file only root and `swizdash` can read, so other local users are refused. The server itself is not in the `www-data` group.
3. Requests that change something must be JSON and come from the dashboard's own page: a form or script on another site is refused.
4. The server **never runs as root**. It can only call the helper through sudo, and the helper **checks every argument**: services must be listed in the catalog, users must be swizzin users, apps must have a `box` script, and only one install or removal runs at a time.
5. Apps whose installer or removal asks questions are not offered: without anyone to answer, `box` would take the default answer, which can delete settings. The page says to run them over SSH.
6. The code in `/opt/swizdash` and the catalog belong to root, the `swizdash` user cannot change what the helper reads.
7. Passwords and API keys never appear in command lines, where any local user could read them: the helper hands them to `curl` and `jq` through standard input or the environment. It only sends them to a local port whose listener belongs to the app's user, so a process another user started on that port first gets nothing.
8. Files and sockets in a user's home are read as that user, never as root. The other files the catalog points to are read as the owner of their folder. Git checkouts are read by their owner: git's ownership check stays on.
9. `box` checks the SHA-256 of the downloaded archive before installing it: swizzin pins the version and its checksum.
10. nginx workers keep the token in memory and run as `www-data`, like PHP (ruTorrent). With `kernel.yama.ptrace_scope = 0`, the Debian default, any `www-data` process could read that memory: `box install` and `box upgrade swizdash` set it to 1, and `box remove swizdash` puts 0 back only where swizdash changed it. Ubuntu already uses 1.
11. Each action (service start, stop or restart, install, removal, reboot, power off, clearing the history) and each refused request (wrong token, cross-site request, refusal by the server or the helper) is written to the journal, `journalctl -u swizdash`, with what and on which app: `result=ok` when the helper did it, `refused` when the server or the helper turned it down or the command failed. For an install or removal, `ok` means the job started: how it ended is in the job's log on the page. Failed GET requests are not written. Refusals are limited to 5 lines a minute of each kind. Tokens, passwords and API keys are never written.

### Threat model

Who could try to reach root through the dashboard, and the layers above (by number) that stop them. Gaps still open are linked to their issue.

- **Another local user** (SSH, a swizzin user, an app running as one): cannot use the socket (2), cannot read the token (2), sees no secret in `ps` (7), and cannot make root follow a link in their home (8). Left: the listener is checked just before the request, so an app that restarts in those few milliseconds could still lose its port to another user.
- **`www-data`**, PHP apps such as ruTorrent and other web apps behind the same nginx: can open the socket but has no token (2), and cannot read it from nginx's memory once `ptrace_scope` is 1 (10). The dashboard has its own port, so the apps under the main site are another origin: their pages cannot send the dashboard's state-changing requests (3).
- **A compromised app running as the master or as its own user**: it owns that account. An app running as the master can also learn the master's password, which is the master's sudo password: the helper sends it to the master's torrent clients on the port their config names, and some apps keep it in their config in clear (Deluge, NZBGet). Root through the dashboard is not the obstacle there. An app running as its own user gets none of this. The helper reads the master's files and runs version probes in the master's home as the master (8), only puts a port and a plain path from an app's config in a URL, and treats everything it reads as data.
- **Malicious torrent or tracker data** (names, error messages from the clients): the helper reads rTorrent's socket as its user, gives each user 20 seconds and lists 1000 torrents at most, and only moves the values through `jq` as JSON strings, never into a command. The web app shows torrent names, app output and `box` logs as text (React, no `dangerouslySetInnerHTML`), and the Content-Security-Policy only runs swizdash's own scripts.
- **A malicious website visited by the admin**: a forged form or `fetch` is refused (3), GET routes change nothing, and power off or reboot needs the action typed in the request. The page cannot be framed (`frame-ancestors 'none'` in the CSP, and nginx's `X-Frame-Options: SAMEORIGIN` for older browsers). A DNS rebinding page is another origin: the browser does not send it the master's password, kept per origin, so nginx never adds the token (1, 2).
- **A compromised GitHub response, release asset or dependency**: the latest-version check only sends a `HEAD` to `github.com`, follows redirects within `github.com`, keeps the version digits of the tag, and only compares and shows them: the command shown comes from the catalog. `box` installs the archive only if its SHA-256 matches swizzin's pin (9). The server has no dependency; the web app's are bundled at release, updated by Dependabot, and GitHub Actions are pinned by SHA. The release is built without a write token and published by a job that runs no npm (#30). A compromised build dependency could still change the archive it builds: the archive is reproducible, and a local rebuild is checked before swizzin pins it (Release, step 3).
- **A network attacker**: only nginx listens, over HTTPS, and asks for the master's password (1); the server only answers on its socket. No `Strict-Transport-Security` (HSTS) is sent, on purpose: it would tell the browser to use HTTPS for every port of the host, for as long as `max-age` says. With swizzin's self-signed certificate, the browser would then refuse to open the dashboard at all. With a Let's Encrypt domain, apps served over plain HTTP on their own port (Resilio Sync on 8888), and every app after `box remove nginx`, would stop opening. A server whose apps all go through nginx with a Let's Encrypt certificate can turn it on for the whole site: add `add_header Strict-Transport-Security "max-age=86400" always;` (one day, to start with) to `/etc/nginx/snippets/ssl-params.conf`, then `systemctl reload nginx`. Do not use the commented-out line already there: its `includeSubDomains` also covers every subdomain, and `preload` puts the domain in the browsers' built-in list, which takes months to leave. `box upgrade nginx` rewrites that file, so do it again after one.

### The catalog

`catalog/apps.json` describes the apps `box` can install, and the pages that come with them (a torrent client's directory listing): category, systemd units (a trailing `@` is a per-user unit), web path, files, where the API key is, how to read the version, and whether the installer asks questions. An app missing from the catalog is not shown. Each field is described on `CatalogApp` in `server/src/apps.ts`.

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

nginx, systemd, sudo and the pinned release are set up by swizzin: `sources/functions/swizdash` and `scripts/{install,remove,upgrade}/swizdash.sh` in [3z3qu13l/swizzin](https://github.com/3z3qu13l/swizzin).

## Development

```
npm ci --prefix web
npm run check      # types, lint, formatting
npm test           # server unit tests
npm run build      # web app in dist/public
npm run package    # dist/swizdash.tar.gz
```

For the web app, start a server on a test machine with `SWIZDASH_PORT=8799 SWIZDASH_TOKEN_FILE=<file> node server/src/main.ts`, open a tunnel with `ssh -L 8799:127.0.0.1:8799 root@<server>`, then run `SWIZDASH_DEV_TOKEN=<token> npm --prefix web run dev`.

To try a local build: `SWIZDASH_ARCHIVE=/root/swizdash.tar.gz box install swizdash` (or `box upgrade swizdash`). Then copy `scripts/smoke.sh` to that server and run it as root: it checks the services, permissions, protections and API.

## Release

1. Set the version in `package.json`, `web/package.json` and `web/package-lock.json` (twice), and give the `CHANGELOG.md` section that number.
2. Push a matching tag (`v0.1.2`). The Release workflow checks, tests, builds and publishes `swizdash.tar.gz` and its `.sha256`.
3. Rebuild the tag locally from a clean clone (below) and check that its checksum matches the release's `.sha256`. Do not pin a release that does not match.
4. In [3z3qu13l/swizzin](https://github.com/3z3qu13l/swizzin), set `swizdash_version` and `swizdash_sha256` in `sources/functions/swizdash`: `box install` and `box upgrade` only install that release.

The archive is reproducible: GNU tar sorts its files, dates them from the last commit (or `SOURCE_DATE_EPOCH`) and sets their owner to root, and gzip leaves out the name and date. To check a checksum, rebuild its tag on Linux from a clean clone (an untracked file in `server/src`, `helper` or `catalog` changes it), like the Release workflow (same Node version, GNU tar and gzip), then compare with `swizdash_sha256` and the release's `.sha256`:

```
git checkout v0.1.2
npm ci --prefix web --ignore-scripts && npm run build && npm run package
cat dist/swizdash.tar.gz.sha256
```

On macOS, `npm run package` needs GNU tar (`brew install gnu-tar` gives `gtar`), and Apple's gzip may compress differently: compare the uncompressed archives instead, `gzip -dc swizdash.tar.gz | shasum -a 256` on both. Without GNU tar, `npm run package` warns and builds an archive that is not reproducible (in CI, it fails).

## License

GPL-3.0-or-later, like swizzin.
