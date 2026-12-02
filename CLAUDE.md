# KITH CRM — rules for every Claude chat working in this repo

Logan works on these systems from several Claude chats at once. To stop chats
undoing or repeating each other's work:

1. **Start:** `git pull`, then read **NOW.md** (current state, decisions,
   pending steps) and `git log --since="24 hours ago" --oneline` before changing
   anything. If what Logan asks for is already done or decided there, say so
   instead of redoing it.
2. **Before pushing:** `git fetch` and rebase onto the latest `main` — other
   chats push here all day. Run the tests for any file you touched
   (`node <name>.test.js`).
3. **Finish:** add your changes to NOW.md in the same push — a dated line under
   *Done today*, any new rule under *Decisions*, and anything Logan still has to
   do by hand under *Waiting on Logan* (remove items once they're done).
4. **This repo is public.** Never put customer names, phone numbers, regs or
   prices for named customers in NOW.md or commit messages. Customer follow-ups
   live in the CRM, not here.
5. Write to Logan in plain, short English; he uses voice/typing on the go.
6. **Never redo or revert another chat's change** unless Logan asks for exactly that. Build on it.
7. **Logan doesn't paste Apps Script any more (2 Dec 2026).** A merge to `main` that changes `kith-relay.gs`,
   `kith-autopilot.gs`, `kith-manager.gs` or `kith-sop-joseph.gs` is deployed by `.github/workflows/apps-script-deploy.yml`:
   tests → pull the "KITH whatsapp" project → swap the 4 files in by name → refuse if a stranger file is in the project or
   the files clash → push → new version of the relay web app. So **make sure the tests pass before merging** — main is live
   within ~2 minutes. Don't tell Logan to paste; tell him what changed and that it's live. If a deploy goes red, he checks
   https://github.com/llogkith-spec/kith-crm/actions/workflows/apps-script-deploy.yml. Secrets: `CLASPRC`, `DEPLOYMENT_ID`.
   `kith-feeds.gs` is NOT in this project and is not auto-deployed.
8. **Merge:** PR + squash-merge via `gh api` (`gh pr create` doesn't work here). On a 405,
   fetch, rebase, re-test, retry. Never force-push `main`.

