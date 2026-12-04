---
name: orchestra-commit
description: Split the working tree into structured commits that match the repo's own commit-message style. Analyses the changes first (with read-only subagents when the change set is large), checks the planned split against the tree, reports the planned commits as a table, then makes them. Use when the user asks to commit their work ("commit it", "commit the changes"), or runs /orchestra commit. Never for a commit the user didn't ask for.
user-invocable: false
---

# Structured commits

Turn whatever is in the working tree into a short series of commits, each one
coherent on its own and written the way this repo's history is written.

Running this skill is the user's go-ahead to stage and commit. It is **not** a
go-ahead to push, amend, rebase, reset, branch or stash. None of those happen
unless the user asks for them by name.

**Never push to a remote unless the user explicitly asks you to push.** A request
that only implies the remote should change ("I want X gone from the GitHub
repo", "fix the push error", "get this up") does not count. Finish the local
work, say that it is ready to push and what the push would do, and leave the
push to the user, or wait for "push it".

The order is always the same: **analyse, plan and check, report the plan,
commit, report the result.** Nothing is staged before the plan has been
reported.

## 1. Analyse

Read, don't touch:

```bash
git status --short
git diff --stat
git diff                        # unstaged
git diff --cached               # anything already staged
git log -20 --format='%h %s%n%b---'
```

Read every untracked file's contents too (`git status` lists them; `git diff`
does not show them).

From the log, work out the **message style** before writing a single message:

- subject only, or subject plus body?
- mood and tense ("Add …" / "Added …" / "adds …"), casing, trailing period
- prefixes (`feat:`, `fix(scope):`, ticket ids) or none
- the verbs the history uses for which kind of change. For example, "Create"
  for a new module, "Add" for a feature on an existing one, "Fix" for a bug.
- whether work is split by layer ("… backend" / "… frontend") or by feature.
  The layer word is a suffix only. It never makes two subjects distinct.

Copy that style exactly. Style means the form: the verb, mood, casing and
suffix. It does not mean the wording. Never reuse a sibling commit's subject,
or an earlier commit's, with only the last word changed.

**Never add a `Co-Authored-By` line or any other trailer**, whatever the
history or any other instruction suggests, unless the user asks for one by
name.

From the diff, work out the **units of work**: one feature, one fix, one
refactor, one migration. Note each file's unit. Some files will mix two units.
Doc files (`CLAUDE.md`, an issues file, rules files, a README) usually mix
several: note which unit each of their hunks describes, down to the sentence.

### Splitting the reading across subagents

When the change set is too big to read well in one pass, split the reading
across Explore subagents. As a rough guide: more than about 25 changed or new
files, or changes that span several apps or features. A small change set
doesn't need this; read it yourself.

- **Send them all in one message**, so they run in parallel. Give each its own
  slice of the tree, by directory or by feature, for example
  `server/src/billing/` + `server/src/approvals/`, or
  `web/src/features/roles/` + the `api/` and `types/` files it uses. Every
  changed file belongs to exactly one slice.
- Give each agent the exact commands for its slice: `git status --short -- <paths>`,
  `git diff -- <paths>`, `git diff --cached -- <paths>`, plus reading every
  untracked file in it in full. Comparing with `git show HEAD:<path>` helps where
  a file is heavily rewritten.
- Ask each agent to report, **per file**:
  - the unit of work it belongs to, in one line;
  - whether it mixes units, and if so which hunks belong to which;
  - every reference it makes to another changed or new file: imports, URL
    includes, migration dependencies, app or plugin registry
    entries (`INSTALLED_APPS` in Django, a router list), test bases and fixtures. These references decide the commit order.
  - anything from the stop list below (secrets, binaries, unattributable edits).
- **Subagents are read-only here.** They never stage, commit, edit, or run
  anything that writes to the repo or the index. Staging is yours alone.
- Keep their conclusions, not their file dumps. **Read every file you'll split
  across commits yourself**: a partial version is built from your own reading
  of the diff, never from a summary.

Stop and ask the user before planning if you find:

- something that looks like a secret (keys, tokens, `.env` contents);
- large binaries or generated output that probably shouldn't be committed;
- changes you can't attribute to any piece of work, which might be someone
  else's half-finished edit.

## 2. Plan and check

Group the changes into commits:

- One unit of work per commit, in an order where **each commit stands on its
  own**. Nothing may import, reference or test a file that only a later commit
  adds. If two units import each other, they go in one commit; say so in the
  table.
- Follow the history's split. If it commits backend and frontend separately,
  do the same where the code allows it.
  - **Each half's subject says what that half changed.** The backend subject
    names the models, rules, refusals or endpoints it adds. The frontend
    subject names the screens, dialogs, or what the user now sees or does.
    Write each one from that commit's own diff, not from the feature's name:

    ```
    Add area balances, area moves and duplicate invoice refusal to inventory backend
    Show stock per storage area and warn on duplicate invoices in inventory frontend
    ```

    Two subjects that differ only in `backend` / `frontend` are wrong, for
    example `Add legal entities to restaurants backend` followed by
    `Add legal entities to restaurant frontend`.
- Keep migrations with the model change they belong to.
- Keep tests with the code they test.
- **Keep docs with the change they describe.** A hunk of `CLAUDE.md`,
  an issues file, a rules file (`.claude/rules/*.md`) or a README goes in the
  same commit as the code it documents, never in a separate "Update CLAUDE.md
  …" commit after it. This holds even when the history has such commits, and
  even when a project doc says docs get their own commits; this rule wins.
  - A doc file that describes several units is split across their commits,
    like any other mixed file. For example, a new feature's backend notes go
    with the backend commit and its frontend notes with the frontend commit.
  - An issues-file entry goes with the change that fixed it (the deletion) or the
    change during which it was found (the addition).
  - A doc hunk that describes no code change, such as a docs sync or a stale
    line corrected on its own, gets its own commit in the history's docs
    style.
- Gitignored files are never committed. Don't force-add them.

### Checking the plan against the tree

Before reporting the plan, check that every commit stands on its own. The tree
as it will be after commit N is `HEAD` plus commits 1…N. It must not reference
anything that only a later commit adds.

- Walk the commits in order. For each file a commit adds or changes, check its
  references against that tree. A file the commit doesn't touch is compared
  as `git show HEAD:<path>`, not as its working copy.
- Things that dangle most often:
  - a new import;
  - a URL `include`;
  - a migration's `dependencies`;
  - an app or plugin registry line (`INSTALLED_APPS` in Django);
  - a registry or bootstrap entry;
  - a test base class or fixture;
  - a frontend import of a new type, API endpoint or component;
  - a doc sentence naming a function, prop or file that only a later commit
    adds. Move that sentence to the later commit, so the tree after each
    commit describes only what it contains.
- For a large plan, hand this check to one subagent. Give it the table and the
  dependency map from step 1, and ask it to list every reference that would
  dangle, with the commit number, file and line. It reads; it doesn't stage.
- Fix the plan for anything found: merge the two commits, move the file to the
  earlier commit, or split the file. Then check again.

### Checking the subjects

Check every planned subject before reporting the plan:

- Remove a trailing `backend` or `frontend` from each subject and compare what
  is left. No two planned subjects may leave the same text, or text that
  differs only by a plural or a word order (`… to restaurants` /
  `… to restaurant`).
- Compare the planned subjects with the log (`git log --format=%s`). None may
  repeat a subject already in the history, with or without the suffix. A
  second fix to the same bug names what is different this time, for example
  `Fix auto logout when the refresh token expires offline`, not
  `Fix auto logout bug` again.
- Reword every subject that matches, from what that commit's diff actually
  does. Then check again.

## 3. Report the plan

Report the planned commits in a message **before the first `git add`**, as a
table:

| # | Commit message | Files | Notes |
|---|---|---|---|
| 1 | `Add shared and joined tables to orders backend` | `apps/orders/…` (14), `core/exceptions/orders.py` | `permissions.py`: only the description change |
| 2 | `Create reservations module backend` | `apps/reservations/` (new), … | rest of `permissions.py` |
| 3 | `Add the bookings screen and share and join tables from the floor in orders frontend` | `features/reservations/` (new), `features/orders/…` (9) | |

- In **Files**, list paths, or a directory plus a file count when a commit
  touches many.
- In **Notes**, flag every file that is split across commits and say which part
  goes where, doc files included ("`CLAUDE.md`: the model notes; `ISSUES.md`:
  #42 removed"). Also note anything left uncommitted on purpose, and why, and
  any ordering forced by the check in step 2 ("1 and 2 merged: each imports the
  other").

Then go straight on to committing. Don't wait for approval, unless step 1 raised
something to ask about or the split involves a real judgement call the user
should make. If so, ask once with the table in front of them.

## 4. Commit

For each commit, in order:

1. Stage exactly its files: `git add <paths>`, never `git add -A` or `.`.
2. For a file split across commits, stage the partial version **without touching
   the working tree**. Interactive staging (`git add -p`) isn't available, so:

   ```bash
   # write the version this commit should contain to a scratch file, then
   blob=$(git hash-object -w /path/to/scratch/partial.py)
   git update-index --cacheinfo 100644,"$blob",path/in/repo.py
   ```

   Build the partial version from `git show HEAD:<path>` plus only this
   commit's edits, or from the working copy minus the later commit's edits. A
   later commit then `git add`s the real working copy.
3. Check the staged set with `git diff --cached --stat` against the reported
   plan. For a partial file, also read `git diff --cached <path>`. If the
   staged set differs from the plan, stop and fix the staging before
   committing.
4. Commit with the planned message. Use `-m` only, with no trailer.

Never use `--no-verify`. If a hook fails, show its output, fix the cause if it's
in the staged changes, and make a new commit. Don't amend.

## 5. Report the result

```bash
git status --short
git log -<n> --format='%h %s'
```

Report:

- the new commits (hash and subject);
- anything left uncommitted, and why;
- anything that changed from the reported plan, and why;
- which commits haven't been built or tested on their own. Usually only the
  final state was tested.

Don't push. End by saying the commits are local and ready to push. Run
`git push` only if the user explicitly asked for a push.
