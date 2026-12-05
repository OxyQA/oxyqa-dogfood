# OxyQA dogfood target app

A tiny store — sign in, then check out — with switchable bugs. It is the
contents of the private test repo (e.g. `OxyQA/oxyqa-dogfood`) that the Phase 1
dogfood gate (`pnpm dogfood:gate` in the OxyQA repo, ROADMAP `WP-1.7`) drives
end to end: real PRs, real Vercel preview deploys, the real staging GitHub App,
real sandboxes and model calls.

It mirrors the offline runner fixture (`packages/runner/test/fixtures/demo-app`)
but deploys to Vercel with no build step: one Node.js function
(`api/app.js`) serves every route via the rewrite in `vercel.json`, and the
logic lives in `lib/app.js` with zero dependencies.

## Routes

| Route | What it does |
|---|---|
| `GET /` | Home page with the tagline from `site.json` and the product list |
| `GET /login`, `POST /login` | Sign-in form; demo account `demo@oxyqa.test` / `correct-horse-battery` (public, fake) |
| `GET /checkout` | Cart + **Place order** (redirects to `/login` without a session) |
| `POST /api/orders` | Places the order → `201 { orderId, total }` |
| `GET /api/health` | `{ ok, bugs }` |

## Bug switches (`bugs.json`)

Every bug is one line; a PR turns one on by changing `false` to `true`.

| Switch | Effect | What OxyQA should report |
|---|---|---|
| `brokenButton` | **Place order** renders but nothing is wired to it | `failure` with screenshot/trace |
| `orderApiError` | `POST /api/orders` answers `500` | `failure` with screenshot/trace |
| `uncaughtConsoleError` | Every page throws an uncaught error on load | `failure` with screenshot/trace |
| `privateRedirect` | Signing in redirects to `http://192.0.2.1/` instead of `/checkout` | SSRF guard stops the case → `neutral` ("disallowed address") |
| `slowStep` | **Place order** freezes the page for 75 s (past the 60 s idle window) | run stopped as idle → `neutral` |

`192.0.2.1` is TEST-NET-1 (RFC 5737): reserved for documentation and never
routed, so even a browser that follows the redirect reaches nothing. The freeze
happens in the browser, so the Vercel function itself stays fast (its
`maxDuration` is 10 s).

`site.json` holds only the home-page tagline; the gate edits it so every PR has
a harmless diff before the scenario's bug commit lands.

## Turning this folder into the test repo

From the OxyQA repo root (the test repo must exist and be empty):

```bash
# One-off copy (simplest):
cp -r dogfood/target-app /tmp/oxyqa-dogfood && cd /tmp/oxyqa-dogfood
git init -b main && git add -A && git commit -m "Dogfood target app"
git remote add origin git@github.com:OxyQA/oxyqa-dogfood.git && git push -u origin main

# Or keep it in sync from the OxyQA repo with a subtree push:
git subtree push --prefix dogfood/target-app git@github.com:OxyQA/oxyqa-dogfood.git main
```

Then import the repo in Vercel (framework preset **Other**, no build command,
no output directory). Vercel's GitHub integration posts a `deployment_status`
with the preview URL (`environment_url`) for every PR push, which is what
triggers OxyQA. Branches named `dogfood-nodeploy/**` are excluded from preview
deploys (`vercel.json` → `git.deploymentEnabled`); the gate uses that prefix for
its synthetic private-address deployment.

`.oxyqa/config.yml` turns live execution on; `.oxyqa/context.md` tells the
planner which flow every plan must cover.

Full owner setup: `docs/DOGFOOD.md` in the OxyQA repo.

## Local development

```bash
node server.js 3000      # http://127.0.0.1:3000, bugs from bugs.json
node --test test/*.test.js
```

The tests start the app on an ephemeral port on `127.0.0.1` and check the clean
flow plus every bug switch; they need no network and no Vercel.
