# swizdash

- Before any push: `npm run check`, `npm test` and `npm run build`. On Windows the root helper's tests are skipped: run `npm test` on Linux too when `helper/` changed.
- Every fix comes with a test that fails without it. A web change that no test covers is checked in a browser, and the PR says so.
- An audit of the code, or a review of a whole part of it, follows the `audit` skill (`.claude/skills/audit/SKILL.md`). A bug found later that an audit missed adds its class to that skill.
- This repository is public: no server address, account name or production detail in code, docs, commits or PRs.
