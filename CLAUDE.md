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
7. **What Logan pastes:** never hand him a file from the chat to paste — it can be out of date
   the moment another chat merges. Send the GitHub link instead (always the latest merged code;
   "Raw" button for copy-paste):
   https://github.com/llogkith-spec/kith-crm/blob/main/kith-manager.gs ·
   https://github.com/llogkith-spec/kith-crm/blob/main/kith-autopilot.gs ·
   https://github.com/llogkith-spec/kith-crm/blob/main/kith-relay.gs
   and say which of those files changed. Web pages go live on GitHub Pages by themselves.
8. **Merge:** PR + squash-merge via `gh api` (`gh pr create` doesn't work here). On a 405,
   fetch, rebase, re-test, retry. Never force-push `main`.

