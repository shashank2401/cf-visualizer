# CF Intelligence · release handoff

Read [AGENTS.md](../AGENTS.md) first. CF Intelligence turns public Codeforces history into
evidence-based diagnostics, adaptive practice and private training journals. The release target is **₹0**
including storage, domain and login. No paid fallback, automatic billing, trials or keep-alives.

## Current release

The production redesign shipped from `main` at [`e3741cc`](https://github.com/shashank2401/cf-visualizer/commit/e3741cc644fb8416e1f806329a757609a6eaf0a4). [Main CI](https://github.com/shashank2401/cf-visualizer/actions/runs/49672066236) passed and Render reported the manual deployment live. The release environment could not independently verify public HTTP readiness or real OAuth because its proxy blocked the site. For local setup use the [README](../README.md#run-locally). Older branch and rollout instructions are in the [handoff archive](archive/HANDOFF.md).

## Working on the project

Start a branch from `origin/main` and follow the [contributor instructions](../AGENTS.md).
Explore uses public Codeforces data. My Training uses a separately selected handle and a guest or account workspace.
Preserve version checks, explicit guest import and per-problem confirmation of public acceptances.
A local checkout defaults to compatibility mode. See the [setup instructions](../README.md#run-locally) for local V2 practice.

## Release boundaries

Render follows `main` with automatic deployment disabled. Updating documentation requires no deployment.
Keep one free web service, one in-process worker and the existing direct Neon connection.
Do not change the workspace writer flag as part of an ordinary release.
See the [operations checklist](operations/LAUNCH_CHECKLIST.md), [technical guides](README.md) and [progress log](PROGRESS.md).
