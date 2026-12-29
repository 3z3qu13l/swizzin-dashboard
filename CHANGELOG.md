# Changelog

## Unreleased

- The update command shown for Jellyfin updates all its packages: it named its server only, whose web interface stayed on the former version.

## 0.1.39

- rTorrent, qBittorrent and Jellyfin can be installed from the Apps page: swizzin-light installs them without a question.
- An install or a removal is stopped after 6 hours, no longer 2: a small server can take longer than that to build qBittorrent. What to run then is right for an install too.
- When the server lacks memory for a build, the log keeps the end of box's output, with its error: systemd stopped the whole job at once.
- The README describes the dashboard on swizzin-light, which replaces the 3z3qu13l/swizzin fork.

## 0.1.38

- Before the dashboard reads an app with a user's password or API key, it checks more strictly that the port is held by that user's own program: it reads the account from the field `ss` keeps for it, not from anywhere on the line. A port another account holds gets nothing, as before. `box upgrade swizdash` applies it.

## 0.1.37

- The socket nginx reaches swizdash through opens to nginx's account only, no longer to the group `www-data`, in which an admin may have put users. swizdash already refused a request without its token. `box upgrade swizdash` writes it, with swizzin's 3z3qu13l/swizzin#477 (`box update`); `scripts/smoke.sh` checks it.

## 0.1.36

- A service's logs show again when they are over 128 KB (their last 200 KB): the page said "The helper failed (exit code 126)". Their lines, which may hold API keys, no longer go through a command's arguments, which any account of the server could read for an instant.
- Restart and Shut down are refused while box installs, removes or upgrades an app, and the window says so before when the job was started from the page: stopping apt halfway leaves packages half installed. They also say so when systemd could not schedule them, instead of announcing a restart.
- The window opened with "Show progress" stays when the job ends, and says how it ended: it closed at that very moment, so a failed install went unseen. The log follows its end until you scroll up, and opens there: four new lines at once were enough to leave it behind.
- A damaged usage history (`/var/lib/swizdash/history.db`) no longer keeps the dashboard from starting: it is kept as `history.db.damaged` and a new one starts. On a full disk or without rights on it, the dashboard runs without its charts, says so in their place, and tries again every 10 s.
- A service that does not start, stop or restart shows systemd's reason, not "The helper failed (exit code 1)", and one that does not answer in time says that it may still be running. In the journal, both are `result=failed`; `refused` is only for what the helper refuses.
- The apps show when the root helper cannot list the scripts of box: only Install and Remove wait for it.
- Software RAID: a write-mostly disk that failed shows as faulty, not active, and disks named like `dm-0` are listed.
- The home page and the System counter also warn about a disk with reallocated sectors and about uncorrected memory errors.
- Stop and Restart name the users concerned when an app runs for others than you.
- Temperatures show the hottest first and say how many are left out, and two NVMe disks no longer share one name.
- Fail2Ban: the figures and the chart count the same 7 days, and say when only the 5000 newest bans are known.
- The count of app updates is read again when an install or a removal ends while the Apps page is open.
- The root helper refuses to back up an app managed with box only: it would have stopped nginx for it. No button asked for it.
- Disk health no longer wakes a disk that sleeps: it shows as asleep, with what it said when last awake. A failing one still shows as failing. After a restart of swizdash, this update included, it shows no result until it is awake. Some USB adapters may still wake their disk.
- shinkro shows its version and its updates: it was never checked, without a word.
- The Downloads page no longer says "every user" to a user who only sees their own torrents.
- Once the server is back after a restart asked from the page, the page reads everything again once: it asked in a loop until the window was closed.
- Copy diagnostics also leaves out the server's name in the names of the disks: Debian's installer names an LVM volume after it.
- Downloads: the list says that it is cut at 1000 torrents when nothing matches too, a client that is gone no longer empties it, and "No torrent client is running" says that one may not have answered. Disk health says that smartmontools is missing on a server with RAID too.
- Tests: the web app has its first ones: the window that follows an install or a removal, the confirmation of a stop or a restart in both layouts, and the System, Downloads and Updates pages.
- Dependencies: lucide-react 1.95.0, @vitejs/plugin-react 6.4.0, oxlint 1.99.0; vitest 5.1.2, @testing-library/react 16.3.3 and jsdom 31.3.0 for the tests.

## 0.1.35

- Dependencies: radix-ui 1.9.1, react-router 8.5.5, lucide-react 1.94.0, @tanstack/react-query 5.108.9, vite 8.4.5, typescript 7.1.2.

## 0.1.34

- Disk health shows a disk whose SMART check fails as failing, in red: it showed as "unknown", in grey, and nothing warned of it.
- The home page and the System counter warn about a disk that fails its SMART check and a RAID array that is degraded, inactive or rebuilding: both only showed in System, Health tab. The disks' SMART status is now read when the admin opens any page, at most once every 10 minutes. "Some checks could not run" shows beside the other alerts too, and "Open an app" shows the error when the app list cannot be read, instead of an empty card.
- From the next update on, a page left open across it says so, with a Reload button, when a part of it no longer loads: opening System or Downloads left the whole page blank. A missing file under `assets/` is a 404, no longer the home page kept a year by the browser.
- System packages shows an error when apt fails, instead of "Every system package is up to date", and says when apt has no package lists. An app installed from apt then shows as not checked, not up to date. The date shown is when apt last refreshed its lists, no longer when the page read them.
- An install or removal that ends while the page asks for its state no longer shows as failed.
- Restarting nginx from the page checks its config first, and refuses with nginx's own error: a broken config left nginx down, and every web app and the dashboard with it.
- A removal that fails, or whose backup is stopped after 30 minutes, starts the app's services that were running again. A backup stopped halfway leaves no cut archive in the list.
- A settings backup is capped at 2 GB as intended, not 4. Over 5000 bans, the Fail2Ban chart keeps the newest, not the oldest. The kernel's "KVM: Vulnerable" and "Processor vulnerable" count as vulnerable, and the states it does not know are counted as unknown.
- The root helper limits the size of what a torrent client or a *arr app answers (32 MB for a torrent list, 64 KB for the rest), the memory used to read it, and checks the type of each value: a user could run their own program on their client's port and fill the server's memory.
- Tests: the root helper's commands run in CI (SMART, Fail2Ban, quota, nginx restart, torrent clients, removal and backup), with stub commands.

## 0.1.33

- Disk health shows a software RAID array that could not be assembled (`inactive` in `/proc/mdstat`, no level), in red, with the disks found: it was left out, and a server whose only array was down said it had no RAID. An array in `(read-only)` or `(auto-read-only)` is shown too. An Intel RST (IMSM) or DDF container, inactive by design, is left out: its arrays are listed on their own.
- Stop and Restart, of an app or of one of its services, ask first: one click could cut the access through Tailscale or Shell In A Box, or stop a torrent client for every user. Start still runs at once. A failed action shows its error once, not twice when the details are open.
- When the page has loaded but `/api/meta` fails (a server error, or the server restarting), the page shows the server's answer instead of empty cards and endless spinners. Without the user name from nginx nothing loads at all: the browser shows the server's own message, "run box update", as before.
- Copy diagnostics says "Copy failed" when the server or the browser's clipboard refuses, instead of nothing, and leaves out the server's name and every account name (the master's is also the SSH and sudo account), including in the folders disks are mounted on; it also works in Safari, which allows a copy only right after the click. Disk health shows the server's error when the hardware or SMART data cannot be read, instead of saying the disks are virtual or leaving the card empty without a word. The header search lists only apps that have an address, no longer swizdash itself, and Enter opens the first one; a screen reader hears each app's state, not only its colour (#99).
- The header search works with the keyboard: Up and Down move through the apps found, Enter opens the one selected, Escape clears the field, and a screen reader announces the list and the app selected (#102).
- A removal from the page backs up each folder as the account that owns it, and prints a restore command run as that account: ZNC's, in `/home/znc`, was read as the master, the backup failed and ZNC could not be removed; a folder an app account owns under a root folder (The Lounge, Tautulli, Jellyfin, Emby, Quassel, Ombi in `/opt`, `/var/lib` or `/etc`) was read and restored as root, which must not walk a tree an account can change. The account is the owner of the first part of the path, from `/`, that root does not own, so a link planted in a folder cannot make root read as someone else; the API keys the details panel shows are read the same way. The Lounge's settings file is looked for where swizzin writes it, `/opt/lounge/.thelounge/config.js`, and ZNC's folder shows as present (#95).
- Fewer root and systemctl processes: a service's journal is read at most once per user and unit every 2 s, however many requests ask for it, and the states of the services once every 2 s per user, however many pages they have open (both read again right after a start, stop or restart). Before, any signed-in user could start root processes as fast as they sent requests (#94).
- An app's services start, stop or restart in parallel: one after the other, two slow ones could outlast nginx's timeout and show an error while the action went on, and a failure skipped the rest. A missing version is asked again once a minute, not on every refresh (#98).
- The root helper logs every call asked of it that changes something (start, stop or restart, install, removal and its backup, reboot or power-off) to the system journal under `swizdash-helper`, with the sudo account (`swizdash` for the page, `root` for the backup a removal runs; the dashboard's own audit names the web user): that audit is written by the dashboard, which could not be trusted after a break-in. Read with `journalctl -t swizdash-helper _UID=0`: any account can write a line under that name, only root's are the helper's. A disk's SMART check is skipped only for a stuck smartctl run by root: any local account could name a process after it to hide a failing disk (#97).
- Clean-up: the root helper no longer has a version probe run as the master (no catalog entry used it, a test now keeps `{user}` out of `version.cmd`); the live usage in the header is only mounted, and polled, where the screen shows it; the running-job banner names the app, not its id; container detection and the passwd path are each read in one place.
- CI tests Node 24, the oldest a server may keep, as well as 26. The release pins its Node version and prints it with the tar and gzip versions, so a checksum can be rebuilt with the same tools; it refuses a tag whose commit is not on `main` or whose version differs from `package.json` or `web/package.json`, and attests the archive's build provenance. Checkouts keep no token, `npm run package` works in a path with a space, and the README no longer promises an upgrade from the page (#100).
- Tests: the server's token, cross-site and JSON checks, the request size limit, paths that try to leave the public folder (sent as written), job ids, a user's request for another user's unit (refused before anything is looked up), and which instances each user sees; the test of `run`'s last-resort kill can now fail (#96).

## 0.1.32

- The Port column of Deluge, Flood, qBittorrent, qui, autobrr and Transmission reads the master's upstream file under its new name, `/etc/nginx/conf.d/swizzin-<master>.<app>.conf` (3z3qu13l/swizzin#393): with the old name it showed "—" once swizzin renamed the file.
- Dependencies: lucide-react 1.92.0, react-router 8.5.4, vite 8.4.4, oxlint 1.98.0, prettier 3.10.3, @types/react 19.3.4, @types/node 26.6.12.

## 0.1.31

- Decluttarr, Dispatcharr, Maintainerr, Ombi, Prowlarr, Seerr, Sonarr, Superstation and transfer.sh get a Remove button: their removal only asks whether to delete the app's data, and without a terminal it keeps it. Organizr loses its Remove button: swizzin now asks before deleting its database, and without a terminal removes nothing (3z3qu13l/swizzin#324).
- calibre-web gets an Install button: its install no longer needs a terminal. Its only question, whether to install Calibre when neither Calibre nor a library exists, takes its default (yes) without one, and swizzin's `CALIBREWEB_INSTALL_CALIBRE` answers it (3z3qu13l/swizzin#369).

## 0.1.30

- The root helper reads the files, API key and backups of Sonarr, Radarr, Lidarr, Prowlarr and Mylar in the master's home: swizzin no longer lets another user own them (3z3qu13l/swizzin#311), and the owner it stored before is no longer read, so a key left by an older install cannot point the dashboard at another user's folder. An app still installed for another owner shows no files, key or version, and a removal from the page saves nothing (its data stays in the owner's home): move it first, as swizzin's CHANGELOG says.

## 0.1.29

- When the master is signed in, the account that manages the whole server, a Master band runs across Atelier's menu under swizdash's name, and Mosaïque's top bar shows a Master badge after swizdash's name (its icon alone on a phone). Another user sees neither.
- Development: the web app's dev server passes `SWIZDASH_DEV_USER` as the signed-in user, which the server needs since 0.1.27.

## 0.1.28

- The swizzin panel leaves the catalog: swizzin no longer has any script for it (3z3qu13l/swizzin#303).

## 0.1.27

- Every swizzin user can log in, with their own password, once swizzin's nginx lets them (3z3qu13l/swizzin, swizdash 0.1.27 and later). The master keeps the whole page. Another user sees only the apps that run under their name, with start, stop, restart and logs, the pages each user has (ruTorrent, the download listings), their own torrents and quota, and the server's CPU, memory and network load. System, Updates, installs, removals, files and API keys stay the master's.
- The server refuses every route to another user unless it is declared for every user, and the root helper's new `user` command runs only that user's own services: a second barrier if one of those routes let another user's unit through.
- Needs swizzin's nginx config that passes the user name: until `box update` and `box upgrade swizdash` write it, swizdash answers 403 to everyone and says so. The release says so in its `package.json` (`"features": ["users"]`), which swizzin reads before letting other users in.
- Tautulli's Open link goes to `/tautulli/`, the path swizzin's nginx serves, not the old `/plexpy/` redirect; Resilio Sync's goes to `https://…:8888/gui`, the scheme swizzin turns on for its web UI (`force_https`).

## 0.1.26

- File Browser, Rapidleech and XMRig leave the catalog: swizzin no longer has any script for them (3z3qu13l/swizzin#296).

## 0.1.25

- File Browser is no longer installed by swizzin (archived upstream, no more security fixes, 3z3qu13l/swizzin#275): its entry stays so the servers that still run it can stop or remove it from the dashboard (`box update` tells them to move to FileBrowser Quantum).
- Decluttarr's description no longer names Readarr, which swizzin no longer installs.

## 0.1.24

- The list of settings backups no longer fails before the first removal from the page, when `/var/backups/swizdash` does not exist yet: the removal window showed no count of earlier backups, and the helper exited with an error.

## 0.1.23

- Home and the System menu say when the server waits for a reboot (`/run/reboot-required`, or a newer kernel in `/boot` than the one running), with the packages that asked for it (#66).
- Home and the System menu warn when a disk is almost full: from 90% used, and in red from 95% (#67).
- Each service of an app has a Logs button: the last 100 lines of its journal, whether it runs and since when, and how many times systemd restarted it. The root helper reads them for catalog units only, and removes escape and control characters (#68).
- A removal from the page first saves the app's settings, its config file and data folder from the catalog, for its owner or for every user of an app with one instance per user, to `/var/backups/swizdash/<app>-<date>.<user>.tar.gz`: readable by root only, never deleted by the page. The app is stopped while they are copied, and each archive is read and written by `tar` running as that user, so a link in a user's folders leads nowhere else. If the backup fails, there is less than 1 GB and 5% of the disk to spare, or the settings are over 2 GB (Plex, Jellyfin, Emby: remove them over SSH), nothing is removed. The job's log gives the restore command. The confirmation says when the page does not know an app's settings, and names the entries that stop working without the app (#69).
- System > Activity shows the five processes using the most CPU and the five using the most memory, with their account. Only the short name is shown, never the command line, whose arguments can hold passwords. A server whose `/proc` hides other accounts' processes (`hidepid`) says so.

## 0.1.22

- Sonarr, Radarr, Lidarr and Prowlarr installed for a user other than the master show their version, files and API key: the helper reads the owner swizzin stored for the app (`swizdb <app>/owner`), the master when there is none or when it is not a swizzin user, and checks that their port belongs to that user. Mylar installed for another user shows its data folder too (#62).
- The S.M.A.R.T. card asks every disk at once, 25 s in all: a few disks that do not answer no longer empty the card, and each one shows as unknown, the others with their data. A disk whose smartctl is still stuck from an earlier refresh is not asked again (#63).
- The README is shorter, with screenshots on made-up data. The security and threat model sections are gone.

## 0.1.21

- The helper only sends a password or an API key to a local port when the process listening there belongs to the expected user: the master for Sonarr, Radarr, Lidarr and Prowlarr, the torrent's user for qBittorrent, Transmission and Deluge. Another local user who binds the port first, while the app is stopped or starting, gets nothing. The *arr apps are only asked for their version while their service runs (#29).
- Bazarr's and Tautulli's configs, outside the homes, are read as the owner of their folder instead of root, so a link planted there cannot show a root-only file (#31).
- A password with a line break is no longer written into curl's config for Transmission, where it would have added a curl option (#41).
- An install or removal from the page is stopped after 2 hours: a box that hangs no longer blocks every later job. The job window says so, and shows "Stopped after 2 hours" when it happens (#34).
- Only box runs started by root block an install or removal: a local user can no longer block them with a process named like a box script (#35).
- The S.M.A.R.T., fail2ban and quota cards stop waiting on a disk or a command that does not answer: the helper puts a timeout on `smartctl`, `fail2ban-client` and `quota`, and the dashboard stops reading a command's output soon after it ends (#33).
- The release archive is reproducible: rebuilding a tag gives the checksum swizzin pins, and the Release steps now ask for that rebuild before pinning (see Release in the README). The Release workflow builds with a read-only token, and only publishes the archive in a second job that runs no npm.
- The server writes a line to the journal (`journalctl -u swizdash`) for each action: start, stop or restart of a service, install or removal, reboot or power off, clearing the history, with the app and the unit: `result=ok`, or `refused` with the reason when it was turned down or failed. For an install or removal, `ok` means the job started. Refused requests get a line too: a missing or wrong token on the socket, a cross-site request, a request the server or the helper turned down, with the reason. Refusals are limited to 5 lines a minute of each kind, then one line counts the others. No line holds a token, password or API key (#32).
- The installed version of a git checkout (Medusa, SickGear, Tautulli, ruTorrent, the old swizzin panel) is read by the helper, running git as the checkout's owner: the server no longer turns off git's ownership check with `safe.directory=*` (#36).
- An inherited name such as `constructor` as history range gets a 400, not a 500 with a stack trace in the journal (#37).
- The server no longer sends `X-Frame-Options: DENY`, which conflicted with the `SAMEORIGIN` of swizzin's nginx; `frame-ancestors 'none'` in the CSP still forbids framing. HSTS is not sent: it would cover every port of the host and break the apps served over plain HTTP on their own port, such as Plex (#38 stays open for it).
- Dependencies: radix-ui 1.8.4, lucide-react 1.89.0, @tanstack/react-query 5.108.7, vite 8.4.2, @vitejs/plugin-react 6.3.1, oxlint 1.97.0, prettier 3.10.2, the Manrope and JetBrains Mono fonts, actions/setup-node 7.2.0. Dependabot may open up to 10 pull requests per ecosystem.

## 0.1.20

- Airsonic leaves the catalog: swizzin no longer has its remover (3z3qu13l/swizzin#243).

## 0.1.19

- Maintainerr (Media Management) in the catalog: rules that find unwatched or old media in Plex, Jellyfin and Emby and remove it through Sonarr and Radarr. It opens under `/maintainerr/`, behind the site password, since it has no login of its own. It shows its installed version and checks its latest release on GitHub. Its removal asks whether to delete its data, so it runs over SSH. It needs swizzin with its box scripts (3z3qu13l/swizzin#220).
- Mylar shows its version again and checks its latest release: swizzin now installs it from the MylarComics/mylar3 fork as a release, with no git checkout to read (3z3qu13l/swizzin#224).

## 0.1.18

- New apps in the catalog: Seerr (Media Requests), Tailscale (Remote Access) and Decluttarr (Media Management). They need swizzin with their box scripts (3z3qu13l/swizzin#165, #166 and #169): on a swizzin without them, they show without an Install button. Seerr opens on its own HTTPS port, and is removed over SSH only (its removal asks whether to delete its data). Tailscale has no web page, and its updates come from its apt repository (shown with the system's apt updates): without an auth key (`TAILSCALE_AUTHKEY`), the install prints the command to run over SSH to join the tailnet. Stopping or removing it from the page cuts the access you have through the tailnet. Decluttarr has no web page either, and is removed over SSH only; it shows its installed version, and is not listed in the updates, since it publishes tags and no GitHub releases. Requestrr's description names Seerr among the apps it sends requests to.

## 0.1.17

- New apps in the catalog: Dispatcharr (Media Servers), Listenarr and Sportarr (Media Management), Notifiarr (Communication) and Requestrr (Media Requests). They need swizzin with their box scripts (3z3qu13l/swizzin#143 to #147): until then they show without an Install button. Dispatcharr and Listenarr open on their own HTTPS port. Notifiarr installs over SSH only (its install asks for the notifiarr.com API key), and Dispatcharr is removed over SSH only (its removal asks whether to delete its data). Listenarr shows no newer version: it only publishes prereleases, and swizzin pins the one it installs.

## 0.1.16

- XMRig is no longer installed by swizzin, which drops its cryptocurrency mining: its entry says so, and stays for the servers that still have it to remove it.
- Rapidleech is no longer installed by swizzin (its project is archived since 2021): its entry says so, and stays for the servers that still have it. Its install folder is the one swizzin uses, `/home/<user>/rapidleech` (it said `/srv/rapidleech`).

## 0.1.15

- Superstation IPTV (Media Servers) in the catalog: an IPTV player in the browser, with a TV guide and recordings. It cannot run under a sub-path, so it opens on the port of its own nginx site (`/etc/nginx/sites-enabled/superstation`). It shows its installed version and checks its latest release on GitHub. Its removal asks whether to delete its profiles, lists and recordings, so it runs over SSH. It needs swizzin with its box scripts.

## 0.1.14

- Gotify (Communication) and Uptime Kuma (Monitoring) in the catalog. Gotify opens on `/gotify/`; Uptime Kuma cannot run under a sub-path, so it opens on the port of its own nginx site (`/etc/nginx/sites-enabled/uptimekuma`). Both show their installed version and check their latest release on GitHub. They need swizzin with their box scripts.
- Dependencies: lucide-react 1.85.0, vite 8.4.0, oxlint 1.96.0.

## 0.1.13

- A second layout, Mosaïque, picked in the theme menu and saved for each browser: the menu moves into the header (icons only on a phone), and each page becomes a board of widgets in one to three columns by width. Home adds the swizzin and swizdash updates and the traffic per day; Apps shows a widget per category, with the same actions and details as the table; Downloads keeps its tiles, filters and sortable columns, the torrents across the board. Atelier, the layout so far, is unchanged and stays the default. In Mosaïque, Home loads the charts library for its traffic widget. Each widget keeps its column, so unfolding an app or searching the apps moves no other widget (a narrower or wider window does deal them again). Switching layouts keeps the theme menu open, the header search and the page as they were (its search, an unfolded app).
- The theme menu's blur slider is now "Header blur": it only shows when the page scrolls under the header. The left menu sits over the plain backdrop, where blur changes nothing.
- With the system setting "reduce motion", transitions are now off instead of near zero: a near-zero duration gave every property a transition, so a size or style read right after a change was the old one.

## 0.1.12

- Each torrent client's directory listing (nginx fancyindex, with the flat theme) has its own entry: rTorrent files, Deluge files, qBittorrent files and Transmission files, in File Management. An entry shows once its client's web page and nginx are installed (ruTorrent writes the rTorrent listing), opens `/<client>.downloads/` from Apps, the menu's Open list and the Home page, and shows the theme's version. A newer release of [3z3qu13l/nginx-fancyindex-flat-theme](https://github.com/3z3qu13l/nginx-fancyindex-flat-theme) is listed once in Updates, under that name, with `box update`, which installs it once swizzin pins it.
- Home: "X of Y apps are running" leaves out the apps that run no service of their own (ruTorrent, the listings), and "Open an app" lists them.
- Catalog: `requires` marks an entry with no swizzin script of its own, installed when those apps are; `upgrade` gives the command that updates it when it is not `box upgrade <id>`.

## 0.1.11

- Downloads: the torrent table sorts by name, client, status, progress, size or ratio. A click on a column's header sorts it, a second click reverses the order. Progress, size and ratio sort the largest first, status in the order of the tiles. The sort lasts until the page is left; the filters and "Show all" keep it. The header and the sorting are shared pieces (`SortHeader` in `components/ui.tsx`, `useSorted` in `lib/hooks.ts`).

## 0.1.10

- The Home, Apps and Updates pages no longer load the charts library (184 kB gzipped).
- The Server card shows swizzin's version even when /etc is kept in git (etckeeper).
- The catalog format is documented on `CatalogApp` (`server/src/apps.ts`), and the README describes the code layout.

## 0.1.9

- Five themes instead of three, with translucent panels over a colored backdrop: Aurore (the default, from Night), Givre (light, from Day), Crépuscule, Abysse, and Ardoise (nearly opaque, from Dusk). A theme chosen before is replaced by the closest one. The theme menu also sets the panel opacity and the blur of the header and menu, for each browser. With the system setting "reduce transparency" (Chrome and Edge), panels are opaque.
- The header no longer overflows the window between 1024 and 1279 pixels wide: there, the live CPU, memory and network values show without their trend lines.
- Pages reorganized, in the menu order Home, System, Apps, Updates, Downloads, with counters for failed apps, pending updates and active torrents. The menu's app list is now called Open.
  - Home: one sentence on the server, badges for what needs a look (none when nothing does), the resources, storage and downloads cards, and the running apps to open.
  - System: two tabs, Activity (figures, history, traffic) and Health (hardware, disks, Fail2Ban, inventory).
  - Apps: one page for Application control, Package management and Updates, with five filters: Installed, Running, Stopped, Updates, Available. Installed apps can be searched. Remove is in an app's details. The banner of an install or removal in progress shows on every filter.
  - Updates: swizzin and swizdash, the system packages and the apps, in one place.
  - Downloads: a page of its own instead of the side panel. Tiles for each status and the list of clients filter the torrents, kept in the address. Each client shows its folder, size and share done. Traffic per day is below.
  - Old links to `/?mode=packages` and `/?mode=updates` open the matching Apps filter.
- Homepage leaves the catalog: swizzin no longer installs it, swizdash replaces it.

## 0.1.8

- transfer.sh (File Management) in the catalog: swizdash installs it, shows its updates, and checks its latest release on GitHub. It needs nginx, and swizzin with its box scripts. Its removal asks whether to delete the shared files: it runs with `box remove transfersh` over SSH.

## 0.1.7

- Ombi is checked against its latest GitHub release, whether swizzin installed it from GitHub (Debian 13 and later) or from apt: its installed version is read from either. The command is `box upgrade ombi`. Where Ombi comes from apt (Ubuntu), apt.ombi.app may publish a release a little after GitHub: the update shows before apt has it.

## 0.1.6

- Komga (Readers) in the catalog. Airsonic, archived upstream, is no longer installed by swizzin: it stays listed for servers that have it, to stop or remove it.

## 0.1.5

- Kavita (Readers) and FileBrowser Quantum (File Management) in the catalog: swizdash installs, removes and updates them, and checks their latest release on GitHub. They need swizzin with their box scripts.

## 0.1.4

- Installed apps say when a newer version exists, and how to update them: an Updates tab next to Application control and Package management (apps to update, all checked apps, those that could not be checked, with the command to copy), a badge next to the version in Apps, and an Apps section in System updates. On phones the tabs read Control, Packages and Updates. Apps installed with apt are checked against apt's candidate, without the network. Apps downloaded from GitHub are checked against their latest release, every 6 hours at most, and again after 15 minutes when GitHub could not be reached. The command is `box upgrade <app>` when swizzin has one, `apt-get install --only-upgrade <package>` for apt.
- Latest releases, for the apps and swizdash itself, are read where `github.com/<repo>/releases/latest` redirects to, as swizzin does, instead of the GitHub API: the API allows 60 calls an hour per address without an account, often shared on seedbox hosts.
- The installed version of SABnzbd, qui and autobrr shows again: SABnzbd is no git checkout, qui and autobrr are in `/usr/bin`.

## 0.1.3

- System updates also say whether swizzin and swizdash are up to date, and how to update them: swizzin against the branch `box update` follows on the remote of `/etc/swizzin`, swizdash against its latest release on GitHub. The server checks at most every 3 hours, apart from the rest of the page. Offline or over the GitHub limit, it says "could not check" and tries again 10 minutes later. An `/etc/swizzin` that `box update` leaves alone (a link, or a `.dev.lock` file) is "managed manually".
- The hardware panel shows CPU cores switched off, thermal throttling and ECC memory errors since the last boot, and the CPU microcode. Cores switched off on purpose (SMT off, `maxcpus=`) are not a warning. What the machine does not report, like most virtual machines and containers, says "Not available on this machine" rather than a green status.

## 0.1.2

- The phone menu works like a dialog: the focus goes in and stays there, Escape closes it, and the focus comes back to the ☰ button. Closed, it leaves the keyboard order. A wider window or another page closes it.
- Closing a window or the download activity panel gives the focus back to the button that opened it.
- "Started 5 seconds ago" and the other server times stay right when the server and browser clocks differ: every API answer carries the server time (`x-server-time`).
- After a restart from the Power menu, the window says when the server is back up, from its boot time, and refreshes the data, or the whole page when swizdash changed version. After 5 minutes without it, it says so.

## 0.1.1

- Unit tests for the parsers, the catalog and the caches, run by CI and before each release.
- `scripts/smoke.sh` checks an installed swizdash from the server: services, permissions, every protection and the API.
- Content-Security-Policy on every page: only swizdash's own scripts and fonts load.
- Sonarr, Radarr, Lidarr and Prowlarr versions show again when their URL base has no leading slash.

## 0.1.0

First release: app dashboard with download activity, package management through `box`, Software menu and system dashboard.
