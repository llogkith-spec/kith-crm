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
