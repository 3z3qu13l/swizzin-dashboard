# swizdash

- Before any push: `npm run check`, `npm test`, `npm run build` and `shellcheck -x -s bash helper/swizdash-helper scripts/smoke.sh`, after the last change: the CI runs all four. On Windows the root helper's tests are skipped: run `npm test` on Linux too when `helper/` changed.
- Every fix comes with a test that fails without it. `web/test` covers the window of a job, the stop confirmation, and what matters most on the System, Downloads and Updates pages, in the Atelier layout, against a fake server (`web/test/page.tsx`): add to it. Nothing has a size there: what depends on the layout, or that no test covers, is checked in a browser, and the PR says so.
- An audit of the code, or a review of a whole part of it, follows the `audit` skill (`.claude/skills/audit/SKILL.md`). A bug found later that an audit missed adds its class to that skill.
- This repository is public: no server address, account name or production detail in code, docs, commits or PRs.
