# Resuming a run in a new session

Read this when `.orchestra/runs/<name>/state.json` already exists at the start. In-process teammates don't survive `/resume` or a new session, but the run directory does, and every teammate starts from its files.

1. Read `state.json` and tell the user where the run stands. If its `mode` is `solo`, the lead does every step itself (SKILL.md section 7a): carry on from the gate without spawning a build team.
2. Pick up by gate:

| Gate | What to do |
|---|---|
| `scoped` | Spawn the plan architect, the explorers and, for a document, the scoper, and carry on at Explore. |
| `explored` | The questions are ready. Go to gate 1; spawn the plan architect when the rulings are written. |
| `ruled` or `planned` | Spawn the plan architect and, unless the run is small, `reviewer-plan`, and carry on at Plan. The architect reads what exists and continues from it. |
| `approved` | Recreate the `impl:` tasks for every package whose report doesn't say `Status: done`, plus the tasks after them. Spawn the implementer of each lane that still has one; they carry on from their report checkpoints, comparing their own paths against the report first. Then spawn the architect (phase `build`), the integrator, the verifier and the reviewers as in Build. |
| `built` or `revised-<n>` | Report from `build-result.md` if the user hasn't seen it, and ask for approval. Spawn teammates only when a revision needs them, each with the model its role or lane gives. |
| `written-back` | Only the docs sync, the graph refresh and the shutdown are left. |

An approval instruction (`/orchestra <name> approved`) goes straight to the write-back, as `SKILL.md` section 1 says.
