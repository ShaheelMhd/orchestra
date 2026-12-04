<p align="center">
  <img src="assets/orchestra.jpg" alt="orchestra: a white-gloved hand conducting with a baton, which forms the slash between the angle brackets of a code tag" width="640">
</p>

# orchestra

Run a piece of work as a Claude Code **agent team**: a feature you describe, a spec or SRS, one item of it, or the next step of your build plan.

Your session becomes the team lead. Explorers check the work against your code, an architect turns what they find into questions for you and then into a plan, implementers build it in parallel lanes, an integrator wires it together, a verifier runs your tests and clicks through the changed screens, and reviewers check every package against your project's own rules. You approve the plan before anything is built, and the work before anything is written back.

```
/orchestra "let users share a list with another user"
/orchestra docs/srs.md
/orchestra next
```

## What a run does

1. **Reads the target.** A prompt is split into items. A document is read by a teammate (so the lead's context stays small) and turned into items; if it is more than one run can build, orchestra offers to split it into a build plan.
2. **Explores.** One explorer per area checks each item against the code: already built, worth building, conflicting with a deliberate choice, waiting on something else, or unfit for this project.
3. **Asks before deciding.** Anything that isn't plainly "build it" becomes a question for you, with options and a recommendation. orchestra never settles a design choice on its own, and doesn't ask again about what you've already ruled.
4. **Plans for your approval.** A short summary: what the app does today, what you'll use, what changes, how long it should take, and anything you'd want to stop on. Nothing is built until you approve it.
5. **Builds.** One implementer per lane, each owning its own files, built against a written contract so lanes run in parallel without stepping on each other. A run is judged small or standard by fixed rules, and a small run uses fewer teammates. When the work looks that small after exploring, orchestra offers to build it in your session without a build team, at a fraction of the cost, with the same plan approval and checks.
6. **Verifies.** Your affected tests (not the whole suite), the build, a lint diff against where you started, and a click-through of the changed screens when Playwright is installed.
7. **Reports and waits.** What was built, what was deferred and why, the results against your baselines, and anything noticed and logged rather than fixed. The work stays uncommitted.
8. **Writes back, on approval.** When the source was a document, it is updated to describe the code as it now is. Then "commit it" splits the work into commits in your repo's own style.

Every step leaves files in `.orchestra/runs/<target>/`, so a run picks up where it left off in a new session.

## Requirements

- **Claude Code with agent teams.** Agent teams are an experimental Claude Code feature, turned on with `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` (setup does it), and they need an interactive session: orchestra doesn't run with `claude -p`. orchestra runs only as an agent team. Claude Code's documentation doesn't say which plans include agent teams, so check yours.
- **git.** orchestra tells a run's changes from the rest through `git status`.
- **Node.** The checks that hold each teammate's work to the plan are Node scripts. Without Node a run still works, but nothing enforces those checks.

A team run uses many more tokens than a single session: several teammates each read the code they work on. It is meant for work that spans several areas, where the planning, the parallel lanes and the reviews pay for themselves. For a one-file change, a plain session is cheaper.

## Install

One command, for every project:

```
npx github:ShaheelMhd/orchestra
```

or for the project you're in only:

```
npx github:ShaheelMhd/orchestra --project
```

That puts the `/orchestra` command (with its setup and check scripts), its commit skill and seven agents (`orchestra-architect`, `-explorer`, `-implementer`, `-integrator`, `-verifier`, `-reviewer`, `-publisher`) into `~/.claude` or the project's `.claude`. Start a new Claude Code session afterwards, since agents are read when a session starts. Run the same command to update, and add `--uninstall` to remove it.

The first `/orchestra` in a project sets it up before it runs (`/orchestra setup` runs setup again any time, for example after the project's commands change). Setup scans the repo and proposes a **project profile**: your areas, and the commands to test, type-check, build, lint, migrate and serve them. You confirm or correct it. It also:

- writes the rules the team builds to, from your `CLAUDE.md`, rules files and code;
- writes a `CLAUDE.md` and rules files if yours are missing or unclear, when you agree;
- asks whether you are building toward a spec or an SRS, and offers a build plan of ordered steps for `/orchestra next`, or helps you draft the SRS first;
- offers the extras below;
- turns on agent teams, adds allow rules for the team's commands and a one-hour cache for idle teammates, in your own `.claude/settings.local.json` (never committed), and lists what it wrote.

Everything orchestra keeps lives in `.orchestra/`. The profile, rules, rulings and build plan are meant to be committed; the run folders are gitignored.

## Using it

| Command | What it builds |
|---|---|
| `/orchestra "<what to build>"` | what the prompt describes |
| `/orchestra <path, URL or artifact link>` | the document's items, or a build plan of it if it's large |
| `/orchestra next` | the next unbuilt step of the build plan |
| `/orchestra <step or item id>` | that step or item |
| `/orchestra <target> approved` | resumes at the write-back, after you've tested |
| `/orchestra <target> plan only` | stops after the plan is approved |
| `/orchestra setup` | sets the project up again, or refreshes it (`/orchestra setup commands` checks only the commands) |
| `/orchestra commit`, or just "commit it" | splits the working tree into commits in your repo's style |

The `/` menu shows one entry, `/orchestra`. Setup and commit stay out of it and are reached through `/orchestra setup` and `/orchestra commit`.

Anything after a document, step or item id is an instruction for the run: "backend only", "skip the UI", "plan only".

## Models

Setup asks which preset to use:

- **Standard** (the default): the architect, who plans the work, on Opus; the implementers, reviewers and integrator on the model of the session that starts `/orchestra`; the roles that mostly read, run and report (explorers, the scoper, the verifier, light implementers) on Sonnet.
- **Best quality:** the same, with the architect on Fable (Opus where your plan doesn't have Fable).

To keep every role off Opus, override the architect in `.orchestra/project.json`: `"models": {"preset": "standard", "roles": {"architect": "sonnet"}}`.

## Extras

None is required.

- **[graphify](https://pypi.org/project/graphifyy/)** builds a knowledge graph of your code. When it's there, teammates query it before searching, which reads far fewer tokens, and a run ends by updating it.
- **Playwright** (`/plugin install playwright@claude-plugins-official`) lets the verifier click through the changed screens. Without it, the report says the screens weren't checked by hand.
- **A docs-sync skill** in your repo, if you have one, runs after each approved run.

## What orchestra won't do

- Commit, push, branch or stash on its own. Its commit skill commits only when you ask ("commit it", `/orchestra commit`), and never pushes.
- Decide a ruling for you, or ask again about one you've made.
- Change your source document before you approve the work.
- Run tests against a database that isn't local.

## License

MIT, see `LICENSE`.
