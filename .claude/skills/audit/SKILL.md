---
name: audit
description: Full audit of the swizdash code (root helper, server, web app, catalog, CI). Use when the user asks for an audit of this repository, or a review of a whole part of it rather than of a diff.
---

# Audit swizdash

Reading alone has missed most of the bugs below, some of them twice. An audit is done when every part was read **and** the scenarios were run.

## 1. Read, without the history

- Export the default branch to a temporary folder and audit that copy. Leave the issues, PRs, releases, commits, `CHANGELOG.md` and past audits for step 5, when the user wants an unbiased look: they tell you where to stop looking.
- Read every file whole. A long output gets cut: read it again in parts. Keep a list, and name in the report what was not read.
  - `helper/swizdash-helper`: root, the most sensitive
  - `server/src/*.ts`, `server/test/*.ts`
  - `web/src/**`, `web/test/**`, `web/public/theme.js`, `web/index.html`, `web/vite.config.ts`, `web/vitest.config.ts`
  - `catalog/apps.json`, against the scripts of the swizzin repository
  - `.github/`, `scripts/`, `package.json` files, `README.md`
  - in the swizzin repository: `sources/functions/swizdash`, `scripts/{install,remove,upgrade,nginx}/swizdash.sh`. The systemd sandbox and nginx decide what a bug can reach

## 2. Run

- `npm run check`, `npm test`, `npm run build`, `npm audit --prefix web`, and `shellcheck -x -s bash helper/swizdash-helper scripts/smoke.sh`.
- `npm test` on Linux: elsewhere the helper's tests are skipped. A skipped test is not a passed one.
- The page in a browser, as the master **and** as another user. Without a swizzin server:
  - Start `node server/src/main.ts` with `SWIZDASH_ROOT` on the repository, `SWIZDASH_PORT=8799` (the port `web/vite.config.ts` expects), `SWIZDASH_MASTER=admin`, and `SWIZDASH_TOKEN_FILE`, `SWIZDASH_PASSWD`, `SWIZDASH_DATA` and `SWIZDASH_JOBS` in a temporary folder. The passwd file needs a line per user with its home in `/home/<name>`.
  - Then `SWIZDASH_DEV_TOKEN=<token> SWIZDASH_DEV_USER=<user> npm --prefix web run dev`.
  - A job is two files in `SWIZDASH_JOBS`: `1700000000-install-sonarr.job`, which contains `install sonarr`, and `1700000000-install-sonarr.log`. Lines added to the log make it advance; `[swizdash] exit 0 lock 1` ends it well, `exit 1 lock 0` as a failure. Where `systemctl` exists, put a fake one that prints `active` first in the server's `PATH`, or the job shows as failed at once.

## 3. Questions to answer, each by running it

Each one is a bug this code had. Look for the same class everywhere, not only at the place named.

**Failure at start and at the end**
- Each file read or opened when the server starts: missing, damaged, not writable, disk full. Does the page still open?
- A job that fails, watched from start to end in each window that can show it. Is the result on screen?
- What was stopped for an action: is it started again on every way out (failure, time limit, kill)?

**A secondary failure that hides the main thing**
- Each `Promise.all` and each `await` in a route: if that one part fails, what disappears from the page?
- Each error shown: does it say what happened and what to do? "exit code 1" does not.

**False "all is well"**
- Each empty list, "up to date", "no alert", "none": can a failed or partial check show it?
- Each health value read (SMART, RAID, ECC, sensors, disks): does the bad case reach the home page?
- jq's `//` turns `false` into the fallback. A missing value is not a zero.

**Limits**
- Each cap (lines, bytes, count, time): run just under and just over it. Does the page say that something was cut, and are the newest kept?
- One command argument is at most 128 KB on Linux.
- Two figures shown side by side: do they count the same period and the same things?

**Secrets**
- Each `--arg`, each command line: every account can read it in `ps`. An app's journal, a config file or a URL can hold a key, not only passwords.
- Never write "secrets never do X" without listing every place checked.

**Root helper**
- For each refusal ("cannot stop nginx"): which other command gets the same effect? The caller is untrusted, whatever the page's buttons offer.
- Each action against one already running: install, removal, backup, restart, reboot, two at a time.
- Each answer that a user's own process can give in place of their app: size, type, first answer only.

**Several users**
- Each action of the master: does it touch other users, and does the page say so before?
- Each route and each text as a user who is not the master.

**Text from the system**
- Each parser with the rare forms: several marks (`(W)(F)`), names with `-` or spaces, no value, two devices of the same name.

**Web**
- Lists: unique keys, a cut list that says so, data that arrives while the user scrolls or types.
- After each change made from the page: is everything that depends on it read again?

## 4. Check each finding

- Reproduce it. When that is not possible, the report says "read in the code" and why.
- Severity is impact times likelihood. Say what an attacker must already have.
- Weigh the fix against the risk: a finding not worth fixing is said as such.
- Test servers only, never production. Put back what was changed.

## 5. Compare with the history

- Only now read the issues, PRs, releases, commits, changelog and past audits: which findings are known, chosen, or fixed and back?
- Check that the past audits' fixes still hold in the code.

## 6. Report

- For each finding: what, where (`file:line`), how it was established, the risk in plain words, the fix.
- What was not read, not run or not tested has its own section.
- Each fix comes with its test. A new class of bug is added to step 3, in the same PR.
