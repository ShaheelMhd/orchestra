---
name: orchestra
description: Run a piece of work as an agent team — a prompt, a document (a spec, an SRS, an issue), one item of it, or the next step of the project's build plan. This session is the team lead and keeps a small context; an architect, explorers, one implementer per lane, an integrator, a verifier and reviewers do the reading and building and talk to each other directly. Checks the earlier rulings, asks before deciding anything that conflicts with a deliberate design choice or looks unnecessary, plans for approval, builds, verifies and — once the user approves — writes the changes back to the source document. Use only when the user runs /orchestra.
argument-hint: "[<prompt> | <document> | next | <step or item id> | setup | commit] [instruction]"
disable-model-invocation: true
---

# Run a piece of work as an agent team

Arguments: `$ARGUMENTS`

This file is the lead's playbook. Each teammate's protocol is in its agent definition (`orchestra-<role>.md` in the agents folder), what the team shares is in `${CLAUDE_SKILL_DIR}/reference.md`, and setting a project up is `${CLAUDE_SKILL_DIR}/setup.md`. Two parts of the lead's work are read only when reached: `${CLAUDE_SKILL_DIR}/resume.md` (a run that already exists) and `${CLAUDE_SKILL_DIR}/write-back.md` (the source update after approval).

**The orchestra folder** is `${CLAUDE_SKILL_DIR}`, the folder this skill loaded from. **The agents folder** is the `agents/` folder beside the `skills/` folder that holds it (`<project>/.claude/agents/` or `~/.claude/agents/`); check once that `orchestra-architect.md` is there, and if it isn't, say orchestra's agents aren't installed (`npx github:ShaheelMhd/orchestra` installs them) and stop. Teammates' definitions aren't given either path, so every spawn prompt carries both (section 4).

## The source

The run builds from a **source**: the user's prompt, a document (a file in the repo, a URL or an artifact link), or a step of the project's build plan (`.orchestra/progress.json`, written by setup or by an earlier run).

It is a guide, not an order. A document is often written for a more general product than this one, and the code has made deliberate choices of its own since. The job is to build what is worth building, and to **ask the user about everything else instead of deciding it.**

**A document must keep describing the code as it is.** Explorers and the scoper record every out-of-date claim they meet in it, the integrator writes the corrections into `source-edits.md`, and they are applied with the target's own edits. A document may be shared with other people, so it changes only after the user approves (section 13). When nothing is out of date, the report says "the document matches the code". A prompt has nothing to write back.

## How the lead works

The lead relays, asks the user, keeps the gates and spawns the team. Its context has to last the whole run, and every call re-reads all of it, so:

- **Work from the small files:** `scope.json`, `explore/questions.md`, `plan-brief.md`, `build-result.md`, `verify/results.md` and the teammates' three-line messages. Don't read the code, a source document, `explore/*.md`, the plan files or the reports in full.
- **Send independent tool calls together** in one turn: spawning the team, creating the tasks, checking several files.
- **Report only what you have seen.** Tell the user a teammate is drafting, building or running only when its latest message or a file it wrote shows it.
- **Push hand-offs only on a stall.** Teammates message each other when an input is ready, so most hand-offs need nothing from you, and a second message for the same hand-off costs the teammate a turn that re-reads its whole context. Push only when a phase's last input is on disk, the owner's **latest** message says it is waiting, and its work isn't done: run its check (`check-task.js <run dir> <kind>:<id>`) first, and if that already prints `ok`, the message was stale and there is nothing to push. Otherwise message it "inputs in: start `<task>`", and tell the user it had stalled. Don't wait more than a few minutes on a reply that a file can answer.
- **One command per call, and Edit for `state.json`.** A chained command or an inline script (`node -e …`) that edits a run file can be refused by the permission check as an attempt to get around oversight. Change `state.json` with Edit, and run each command on its own.
- **The user's instruction** (section 1) goes verbatim into every spawn prompt.

## 1. Arguments

Read the first token, then decide what kind of target it is, in this order:

0. **`setup` or `commit`,** alone or with setup's own narrowing argument (`setup commands`, `setup build plan`): not a run. For `setup`, read `${CLAUDE_SKILL_DIR}/setup.md` and follow it, with the rest of the arguments; for `commit`, invoke the `orchestra-commit` skill through the Skill tool. Then stop. Neither has a menu entry of its own, so this and plain words ("commit it") are how a user reaches them. A longer prompt that merely starts with the word ("setup a CI pipeline") is a prompt.
1. **`next`:** the lowest step in `progress.json` with no `built` date whose `waitsOn` steps are all built. The run's name is `step-<id>`.
2. **`approved`, `approve` or "write back" after a target** (`/orchestra step-3 approved`): the work is already built. Check that `rulings.md` lists the target as awaiting approval and, if `.orchestra/runs/<target>/` exists, that its `state.json` is at `built` or `revised-<n>`. Then go straight to section 13. If a check fails, say so and ask.
3. **A step or item id** that `progress.json` or the last run's `scope.json` knows (`step 3`, `step3`, `s3` and a bare `3` all mean step 3; an item id such as `R12` is kept as written). The run's name is `step-<id>`, or the item id.
4. **A path to a file that exists, a URL, or a claude.ai artifact link:** a document source. The run's name is a short slug of the document's name (`srs`, `billing-spec`).
5. **Anything else:** the whole argument is a prompt. The run's name is a two-to-four-word slug of what it asks for (`csv-export`), recorded in `state.json`.

For 1–4, everything after the target is the optional **instruction**, for example "plan only", "backend only", "skip the UI". It overrides this skill's defaults where they conflict. It never overrides `CLAUDE.md` or the project's rules: no commits, no pushes, conventions intact. A prompt carries its instructions inside it.

The run directory is `.orchestra/runs/<name>/`, and every task subject starts `[orchestra <name>]`. **Tell the user the run's name** in your first message ("Run `tasks-left`"), since it is what `/orchestra <name> approved` and a resumed run take.

**With no argument,** don't guess. If `progress.json` exists, ask with **AskUserQuestion**: the next open step (Recommended), naming what it builds; up to two other steps whose prerequisites are all built; and "Something else". Without it, ask what to build: a prompt or a document.

## 2. Preconditions

1. **The project is set up.** `.orchestra/project.json` must exist. If it doesn't, this is orchestra's first use here: say so in one line and run setup now: read `${CLAUDE_SKILL_DIR}/setup.md` and follow it. If `.claude/orchestra/project.json` exists instead, the project was set up before orchestra moved its files, and setup moves them; run it the same way. When setup finishes, carry on with the user's original arguments.
2. **Agent teams are on.** `printenv CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` must print `1`. If it doesn't, setup has written the flag to the settings but it takes effect only in a new session: say so, with the command to run again afterwards (`/orchestra` and the same arguments), and stop. Teammates spawn only in an interactive session. If spawning a named teammate fails in this surface (an IDE extension), say so and suggest running `claude` in a terminal.
3. **A clean tree.** Run `git status --porcelain`; the run directory is gitignored. If anything is listed, ask with AskUserQuestion:
   - "Commit first (Recommended)": invoke the `orchestra-commit` skill through the Skill tool, then check the tree again and carry on. Review and failure routing would otherwise take in the earlier work's files;
   - "Go ahead on a dirty tree": record the listed files in `state.json` as `baseline`, so reviewers and the verifier leave them out.
4. **An earlier run.** If `.orchestra/runs/<name>/state.json` exists, read `resume.md` and pick up at its gate instead of starting over.
5. **The lead's model.** The lead needs a capable model but not the most expensive one. On the top tier, say once that `/model` can lower it, and carry on.

## 3. Read the target

`mkdir -p .orchestra/runs/<name>/`, then write `scope.json` there. How depends on the source:

- **A prompt:** write it yourself. Split the prompt into items (`P1`, `P2`…), each one thing a user would notice, group them into one or two boxes by area, and keep the prompt's wording in each item's `text`.
- **A step:** take the step's row from `progress.json` and its items from `build-plan.md`'s section for it. If the build plan came from a document, spawn the scoper as below for that step only. `progress.json` is `{"source": {"kind": "document", "ref": "docs/srs.md"}, "steps": [{"id": "1", "title": "…", "items": ["R1"], "waitsOn": [], "built": null}]}`, with `built` a date once the user approves the step, and an optional `status` ("built, awaiting approval") until then.
- **A document:** spawn `scoper` (section 4) with the document's path or link. It reads the document, so you never do, and writes `scope.json`. A URL or artifact link is read with whatever tool can read it; if none can, the scoper says so and you ask the user for a copy in the repo.
- **A project adapter:** when `project.json` has `source.adapter`, run that command with the target and save its output as `scope.json`. Exit 2 means the target isn't in the source: list what is and stop. Exit 1 means the source's own data has problems: report them and stop.

`scope.json`:

```json
{"target": "step-3", "source": {"kind": "document", "ref": "docs/srs.md"},
 "items": [{"id": "R4", "text": "…", "area": "auth", "status": "open", "decision": null, "step": "3"}],
 "boxes": [{"id": "auth", "title": "Sign-in and roles", "items": ["R4", "R5"]}],
 "steps": [{"id": "3", "title": "…", "items": ["R4", "R5"], "waitsOn": ["2"], "built": null}],
 "missingPrerequisites": [{"step": "2", "neededBy": "3", "partly": false}],
 "crossRefs": [{"where": "§5.2", "text": "…"}],
 "tooBig": false, "problems": []}
```

- **`tooBig`.** When a document holds far more than one run can build (the scoper's judgement: more than about five boxes, or work that has to land in order), the scoper sets `tooBig` with a suggested split into steps. Say so, and ask with AskUserQuestion: "Write these steps as the build plan and run the first (Recommended)", "Run all of it as one target", or "Pick the part to build". For the first, write `build-plan.md` and `progress.json` from the split, and the target becomes `step-<first>`.
- **Missing prerequisites.** If a step's `waitsOn` steps aren't built, say which and ask before spawning anyone. The user may take a step early on purpose.

Write `state.json` with `gate: "scoped"`:

```json
{"target": "step-3", "gate": "scoped", "head": "<git rev-parse HEAD>",
 "source": {"kind": "document", "ref": "docs/srs.md"},
 "baseline": ["<files dirty at the start, if any>"], "itemScope": null,
 "instruction": "…", "updated": "<today>"}
```

The gates, in order: `scoped`, `explored`, `ruled`, `planned`, `approved`, `built`, `revised-<n>`, `written-back`, `done`. `state.json` `mode` is `team`, or `solo` once the user chooses to build small work without the team (section 7a).

## 4. The team

| Name | Definition | Spawned | Stopped |
|---|---|---|---|
| lead | this session | — | — |
| `scoper` | `orchestra-explorer` | Read the target, for a document source; it then checks the rest of the document | plan approval |
| `architect` (phase `plan`) | `orchestra-architect` | Explore | plan approval (a small run keeps it to the end) |
| `explorer-<box>` | `orchestra-explorer` | Explore, one per box; none for a prompt with a single box, which the architect explores itself | plan approval |
| `reviewer-plan` (lens `plan`) | `orchestra-reviewer` | Plan, unless the run is small | plan approval |
| `architect` (phase `build`) | `orchestra-architect` | Build, unless the run is small | the end |
| `impl-<lane>` | `orchestra-implementer` | Build, one per lane, at most 5 | the end |
| `integrator` | `orchestra-integrator` | Build (a small run: once the lane is built) | the end |
| `verifier` | `orchestra-verifier` | Build (a small run: once the lane is built) | the end |
| `reviewer-<area>` (lens: an area id) | `orchestra-reviewer` | Build, one per area the plan touches (a small run: one `reviewer` with lens `all`, once the lane is built) | the end |
| the publisher | `orchestra-publisher` | The write-back, as a plain subagent | finishes itself |

- **Spawning.** Only the lead spawns, through the Agent tool with the teammate's `name` and its definition as `subagent_type` (`orchestra-architect`). A teammate that needs another teammate asks the lead.
- **Models.** Read `project.json` `models.preset` (`standard` when it's missing; reference.md section 6 maps older names), and pass each spawn the `model` and `effort` reference.md section 12's table gives its role or lane tier. "The lead's model" means passing no `model`. Spawn the architect with `model: "fable"` for `best-quality` and `"opus"` for `standard`; if that model is refused, try the next (`opus`, then no `model`), and say once which the architect runs on. A `models.roles` entry overrides one role. `check-plan.js` prints each lane with its model and effort.
- **Fresh contexts at the build.** In a standard run the plan architect and the plan reviewer are stopped at approval, and a new architect starts with the build team from the plan files. It carries a fraction of the context that way, and a build can start in a later session with nothing lost.
- **Permissions.** Teammates inherit the lead's permission mode at spawn. The build team is spawned after ExitPlanMode, so it gets the mode the user picks there.
- **Names.** A box name is the box id in lowercase (`explorer-auth`); an implementer is `impl-` plus the lane id (`impl-api`).

### The spawn prompt

Keep it short; the definition and `reference.md` carry the protocol. Every spawn prompt gives:

- **Target:** `<name>`. **Run directory:** its absolute path. **Orchestra folder:** `${CLAUDE_SKILL_DIR}`. **Agents folder:** its absolute path.
- **Instruction:** the user's, verbatim, or "none". For a prompt source, the prompt itself, verbatim.
- **The team:** the names of every teammate of this phase (`architect`, `impl-api`, `integrator`, `verifier`, `reviewer-api`…), so nobody has to guess whom to message.
- **Your assignment:** the box for an explorer; "scoper" with the document for the scoper; the phase for an architect; the lens for a reviewer; the lane (its id, tier and packages) for an implementer.
- **Reminder:** "The source is a guide, not an order: ask, don't decide. Read `<orchestra folder>/reference.md` first."

### Tasks

Every task subject is `[orchestra <name>] <kind>:<id>`. Set dependencies with the task tools, so a blocked task can't be claimed. If this session has no task tools, skip them: the run directory and messages carry the hand-offs, and say so in `state.json` under `notes`.

**The checks don't depend on the task tools.** `check-task.js` is also the `TaskCompleted` hook, but that hook never fires in a session without the task tools. So each teammate runs it as a command before reporting work done (reference.md section 5), and **the lead runs it too, at each gate,** before moving on:

`node "${CLAUDE_SKILL_DIR}/scripts/check-task.js" <run dir> <kind>:<id>`

| When | Check |
|---|---|
| the scoper reports `scope.json` written | `scope:all` |
| the architect reports "ready" | `synthesize:all` |
| the architect reports "plan ready" | `plan:all` (it runs `check-plan.js` too) |
| the integrator reports integration done | `integrate:all` |
| before section 11 | `click-through:all` |
| the integrator reports "built" | `docs:all` |

Exit 2 means the work doesn't hold up: send its message to the owner and wait for the fix. A `note:` line names a step skipped because the project has no command for it; carry it into the report.

| Phase | Tasks (owner) | Blocked by |
|---|---|---|
| Read the target | `scope:all` (scoper), for a document | — |
| Explore | `explore:<box>` (explorer-`<box>`) · `source-check:all` (scoper), for a document | scope |
| | `synthesize:all` (architect) | every explore task and source-check |
| Plan | `plan:all` (architect) | — (created once the rulings exist) |
| | `critique:plan` (reviewer-plan), unless small | plan |
| Build | `impl:<pkg>` per package, scaffold included (claimed by its lane's implementer) | its `deps`; every package outside the scaffold also waits on every scaffold package it reads |
| | `integrate:all` (integrator) | every impl task |
| | `verify:all` (verifier) · `review:<lens>` per reviewer | integrate |
| | `click-through:all` (verifier) | verify and every review |
| | `docs:all` (integrator) | click-through |

- `click-through:all` is created in every run, because its first step also brings the dev database up to date when the project has migrations. With no click-through list and no migrations it completes at once.
- The reviewers read each package as it lands, so the `review:` tasks are only the last pass.
- There is no `full-suite:all` task by default. Create one only when the user asks for a second pass, blocked by click-through, with `docs:all` waiting on it too.

### Stopping teammates

Stop a teammate with `TaskStop` (load it with ToolSearch `select:TaskStop`), passing its name as `task_id`. Don't send a shutdown request: answering one costs the teammate a model turn that re-reads its whole context.

A stopped teammate gets no last word, so before stopping one, check that its task is complete and the files it owes are on disk.

## 5. Rulings already made

Before gate 1, read the entries for the target's items in `.orchestra/rulings.md`, and `progress.json` for where the order places things. That is enough to recognise an already-ruled item in `questions.md`. The explorers and the architect read them in full.

## 6. Explore

1. In one turn: spawn `architect` (phase `plan`) and one `explorer-<box>` per box in `scope.json`, and create the explore tasks. For a document, message the scoper "start source-check" in the same turn.
   - **A prompt with a single box gets no explorer.** Tell the architect in its spawn prompt "you explore box `<box>` yourself"; it writes `explore/<box>.md` and then synthesizes. A second reader of one small area costs more than it finds.
2. Wait. Explorers and the scoper message the architect when their files are written, so the architect starts on its own. As each reports done, check its file exists under `explore/`. Push the architect only on a stall ("How the lead works").
3. When the architect reports "ready", set `state.json` to `explored`.

## 7. Gate 1: ask before deciding

Read `explore/questions.md`, and only that, and ask with **AskUserQuestion**, up to 4 questions per call.

- **Ask** about every item that isn't "Build now" or "Already done", and any "Build now" item with a real design fork. The architect has drafted each with its context and options, the recommended one first.
- **Don't ask** about items the order already places at a later step, or parks, or rules out. They are listed in the plan as "waits on step N" or "parked".
- **Don't decide any of these yourself.** Take free-text answers literally. If an answer reframes the item, adopt the reframing and pass the restatement to the architect, who restates it in the plan so the user can see it was read right.
- **No questions** (the architect says "ready: 0 questions"): go straight on, with every in-scope item ruled "built".
- **Offer to build it without the team** when the architect's "ready" says "expect a small run". Add one question to the same AskUserQuestion call (or ask it alone when there are no others): "This looks small enough to build here, without the build team. That costs a fraction as much, with the same plan approval and checks. Build it here?" with "Build it here (Recommended)" and "Use the team". If the user picks the first, record `"mode": "solo"` in `state.json`, and after the rulings follow section 7a instead of sections 8 to 10.

Then:
1. Write `rulings.json` and `rulings.md`: one row per in-scope item, with the ruling and the outcome (built, waits on step N, deferred to X, parked, kept by design, already done). `fixNow` is true exactly for the items this run builds.
   ```json
   {"target": "step-3", "items": [
     {"id": "R4", "text": "Users can share a list.", "bucket": "build_now",
      "ruling": "built", "fixNow": true},
     {"id": "R9", "text": "Offline mode.", "bucket": "waits",
      "ruling": "parked: later", "fixNow": false}]}
   ```
2. Message the architect: "rulings at rulings.json".
3. Set `state.json` to `ruled`.

## 7a. Small work without the team

Only when the user chose "Build it here" at gate 1. You are now planner, implementer, integrator, reviewer and verifier, so you read the code you change; everything else stays as in a team run, files included, so the checks and a resumed run work the same.

1. **Stop** the explorers, the scoper and the architect, once `explore/` and the rulings are on disk.
2. **Plan.** Read `explore/items.md` and `explore/overview.md`. Write `plan.json` (`"size": "small"`, one lane, its packages) and one `plan/<pkg>.md` per package, short, as the architect's plan phase describes, and a `plan.md` of a few lines. Run `node "${CLAUDE_SKILL_DIR}/scripts/check-plan.js" <run dir>`. **If it refuses the small run, the work isn't small:** tell the user, set `mode` back to `team`, spawn the architect (phase `plan`) to plan it properly, and carry on at section 8.
3. **Approve.** Write `plan-brief.md` with the five sections of the architect's section 3, run `check-task.js <run dir> plan:all`, then gate 2 (section 9) as usual. Set `state.json` to `approved`.
4. **Build** to the plan and the binding rules (reference.md section 13), and apply the plan's integration wiring yourself, as the integrator would. Take the lint baseline first (section 10, step 1). Write `reports/<pkg>.md` as an implementer would, and run `check-task.js <run dir> impl:<pkg>` until it prints `ok`.
5. **Check, as the verifier would:** the affected tests, the build, the lint diff, and the click-through as `agents/verifier.md` describes it (`verify:all` and `click-through:all`: Playwright for screens, `curl` for an API with none). Write `verify/results.md`, and run `check-task.js` for `verify:all` and `click-through:all`.
6. **Review your own diff** against the binding rules and the plan, as the reviewer's lens `all` would, and write `review/all.md`. Fix what you find.
7. **Report:** write `run-notes.md`, `build-result.md` and `source-edits.md` as the integrator's `docs:all` describes, update the docs it names, and run `check-task.js <run dir> docs:all`. Then carry on at section 11.

## 8. Plan

1. Create `plan:all` and `critique:plan`, and spawn `reviewer-plan` with the lens `plan`, in one turn. A flaw caught in the plan costs nothing to fix. If the architect expects a small run (its "ready" message says so), spawn no reviewer and create no critique task; the architect checks its own plan against the reviewer's plan lens.
2. Wait for the architect's "plan ready · plan-brief.md". The architect and the reviewer hand the plan to each other; push only if one of them stalls.
3. Run `node "${CLAUDE_SKILL_DIR}/scripts/check-plan.js" <run dir>` yourself. When it prints "plan ok", set `state.json` to `planned`. If it refuses a small run, the run is standard: spawn `reviewer-plan` now and wait for the critique.

## 9. Gate 2: plan approval

1. Enter plan mode. Write the plan file as `plan-brief.md` stands: its opening line and its five sections (today, how it gets built, when it's done, time, before you approve), then call **ExitPlanMode**. Add nothing of your own: no context, no rulings table, no restating of answers the user gave at gate 1. If the summary carries more than the five sections, send it back to the architect.
2. **Feedback** (ExitPlanMode refused with comments): message the architect the feedback verbatim. It updates the plan files and re-runs `check-plan.js`. Rewrite the plan file from the new summary, with a short **Amendments** section at the top saying what changed, and call ExitPlanMode again.
3. **Approved:**
   - set `state.json` to `approved`;
   - if the plan changes `project.json` (new commands, a new area) or `binding-rules.md` (a rule the user's rulings replace), apply those changes now, as `plan.md` words them, so the build team builds to them. For each new command, list the allow rule setup's section 8 would write, and tell the user to add them to `.claude/settings.local.json` (or approve the prompts as they come). **Don't edit the settings yourself:** an agent widening its own permissions mid-run is refused as undermining oversight, and rightly;
   - stop the explorers, the scoper, and in a standard run the plan architect and `reviewer-plan` (section 4, "Stopping teammates");
   - if the instruction says "plan only", stop here.

## 10. Build

1. If `project.json` has a `lint` command, run it with `{out}` as `<absolute run dir>/verify/lint-baseline.json` while the tree is still clean. It may exit non-zero because of problems already there; the file is what matters.
2. In one turn, spawn the build team and create the build tasks from `plan.json` with each package's deps:
   - one `impl-<lane>` per lane, with its tier's model and effort (section 4) and the lane's id, tier and packages in its prompt;
   - in a standard run, `architect` with the phase `build`;
   - `integrator`, `verifier`, and one `reviewer-<area>` per area the packages touch.
   - **A small run spawns only its implementer here.** Spawn `integrator`, `verifier` and one `reviewer` with the lens `all` in one turn when the implementer reports its lane built, and tell the reviewer the package is ready for review. Started earlier, they would only read the plan and wait, at a cost, for a lane of one or two packages.
3. Wait for "built". On the way:
   - when the verifier messages the test count and the expected finish, tell the user straight away;
   - pass on anything a teammate says needs the user, such as a pre-flight finding, a server that won't start or a blocker.

## 11. Record and report

When the integrator reports "built · build-result.md":

1. **Check** that `verify/results.md` carries the line "Dev database: migrations applied" when the project has a `migrate` command. If it doesn't, ask the verifier to finish its last step before going on, since the dev database must not be left behind the code.
2. **Record.** Add the draft section from `source-edits.md` to `.orchestra/rulings.md`. For a step, set its status in `progress.json` to "built, awaiting approval". Set `state.json` to `built`.
3. **Report** from `build-result.md`, tersely:
   - each item's outcome: built, deferred to which step, or kept by design and why;
   - what changed, as file links;
   - the test, build and lint results, against the baselines;
   - for a document, the corrections waiting for the write-back, or "the rest of the document matches the code";
   - anything noticed and logged instead of fixed;
   - what was skipped because the project has no command for it.
4. Leave the work uncommitted.
5. Ask with **AskUserQuestion** whether the user approves the work, with two options: "Approved" (for a document: "Approved, update the document") and "Not yet, I'll test first". For a document, include a one-line preview of what the write-back would change.
   - Only an explicit approval counts. Finishing the work, passing tests or a commit don't.
   - **Not yet:** stop. `rulings.md` already says "awaiting approval". The team stays while this session lasts, and `/orchestra <name> approved` resumes at section 13.
   - **Change requests,** in the answer or later: section 12.

## 12. Revisions

- **A 1–2 file tweak** you can place without reading around: an inline Edit. Then message the verifier for the relevant re-run.
- **Anything else:**
  1. Message the build architect (in a small run, the architect) the user's words, verbatim, and ask for a one-line reply naming the package and its owner. **One assigner per change:** if no reply and no new "Contract changes" entry appear within about 10 minutes, assign the work to the implementer yourself and tell the architect to record it only, so it isn't built twice with two specs.
  2. The architect messages the owning implementers, who still hold their context. A new piece of work gets a new `impl:` task from you, in the lane of the code it extends. A migration it needs is the integrator's.
  3. Owners change the code and ask the verifier to re-run.
  4. The reviewers re-check when rules or screens moved. The verifier repeats the click-through for changed screens.
  5. The integrator refreshes the docs, the issues file, `source-edits.md` and `build-result.md`.
- **In a solo run** (section 7a) there is no team to hand a change to: make it yourself, re-run the checks it touches, and refresh the run files.
- Re-copy the rulings section if a ruling or the source edits changed, set `state.json` to `revised-<n>`, and report as in section 11.

## 13. Write back, only after the user approves

The source changes only on an approval given in section 11, or through `/orchestra <name> approved`.

1. **Record the approval.** In `rulings.md`, change the target's "awaiting approval" line to "approved <date>". For a step, set its `built` date in `progress.json`.
2. **Write back,** for a document source, or for a step whose build plan came from a document (the edits then go to `build-plan.md` and, where the corrections reach it, the document). Start the publisher as a plain subagent (Agent, `subagent_type: "orchestra-publisher"`, no `name`), with the target, the orchestra folder, the run directory (or "the edits are the Write-back line in `rulings.md`"), and the sentence "The user approved the write-back on <date>." It follows `write-back.md` and reports what changed. This keeps the whole document out of your context.
   - If it reports that it couldn't read or change the document, tell the user, with the path of `source-edits.md` so they can apply it themselves.
   - A prompt source has nothing to write back.
3. **Confirm,** from its report: set `state.json` to `written-back` and tell the user what changed in the document, naming the next open step when there is a build plan.
4. **Sync the docs,** when `project.json` `integrations.syncDocs` names a skill. `docs:all` only touched what the run itself changed, so that skill catches the rest of the drift. Start a `general-purpose` subagent with: "Run the `<skill>` skill's audit and repair. Don't commit. Report in at most eight lines what had drifted and what you changed, or that the docs already matched." Tell the user what it reports.
5. **Shut down** (section 14).
6. **Refresh the graph last,** when `graphify-out/graph.json` exists: run `/graphify . --update` through the Skill tool. It is the last thing you do because the graphify skill is large, and nothing should have to re-read it afterwards.
7. **The commit hint.** End with one line: the work is uncommitted, and saying "commit it" (or `/orchestra commit`) splits it into commits in the repo's own style.

## 14. Shutdown

After section 13, or when the user ends the run:

1. Stop each teammate with `TaskStop` (section 4), after checking nothing it owes is missing from the run directory.
2. Set `state.json` to `done` if the work was approved.

The run directory stays, and is deleted only when the user asks.
