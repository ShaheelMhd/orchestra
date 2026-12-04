// Exercises check-plan.js and check-task.js against a throwaway project, without a team
// run. Usage: node dev/test-scripts.js   (exit 1 if any case fails)

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const scripts = path.join(__dirname, "..", "skills", "orchestra", "scripts");
const project = fs.mkdtempSync(path.join(os.tmpdir(), "orchestra-test-"));
const runDir = path.join(project, ".orchestra", "runs", "t1");

function write(file, content) {
  const full = path.join(project, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, typeof content === "string" ? content : JSON.stringify(content, null, 2));
}

function git(...args) {
  spawnSync("git", args, { cwd: project, encoding: "utf8" });
}

const profile = {
  areas: [
    { id: "api", root: "server/", hasTests: true, compile: "node --check {files}", typecheck: null },
    { id: "web", root: "web/", hasTests: false, compile: null, typecheck: null },
  ],
  commands: { test: "npx vitest run {labels}", makeMigrations: null, migrationsCheck: null, migrate: null, migrateCheck: null, docsCheck: null },
  hotFiles: ["server/src/permissions.js"],
  integrationFiles: ["server/src/app.js"],
  docsFiles: ["README.md"],
  migrationDirs: ["migrations/"],
  models: { preset: "inherit" },
};

function standardPlan() {
  return {
    target: "t1", size: "standard", migrations: false,
    packages: [
      { id: "scaffold", kind: "scaffold", deps: [], owns: ["server/src/permissions.js"], closes: [], testLabels: [] },
      { id: "lists-api", kind: "api", deps: ["scaffold"], owns: ["server/src/lists/"], closes: ["P1"], testLabels: ["server/test/lists.test.js"] },
      { id: "lists-web", kind: "web", deps: ["scaffold"], owns: ["web/src/lists/"], closes: ["P1"], testLabels: [] },
    ],
    lanes: [
      { id: "api", tier: "heavy", packages: ["lists-api"] },
      { id: "web", tier: "standard", packages: ["lists-web"] },
      { id: "registries", tier: "light", packages: ["scaffold"] },
    ],
    integration: [],
    verify: { testLabels: ["server/test/lists.test.js"], clickThrough: ["Share a list"] },
  };
}

function smallPlan() {
  return {
    target: "t1", size: "small", migrations: false,
    packages: [{ id: "due-api", kind: "api", deps: [], owns: ["server/src/tasks/"], closes: ["P1"], testLabels: ["server/test/tasks.test.js"] }],
    lanes: [{ id: "api", tier: "standard", packages: ["due-api"] }],
    integration: [],
    verify: { testLabels: ["server/test/tasks.test.js"], clickThrough: [] },
  };
}

function setPlan(plan) {
  fs.rmSync(path.join(runDir, "plan"), { recursive: true, force: true });
  write(".orchestra/runs/t1/plan.json", plan);
  write(".orchestra/runs/t1/plan.md", "# plan\n");
  for (const pkg of plan.packages) write(`.orchestra/runs/t1/plan/${pkg.id}.md`, "## Interface\n");
}

function checkPlan() {
  const result = spawnSync(process.execPath, [path.join(scripts, "check-plan.js"), runDir], { encoding: "utf8" });
  return { status: result.status, out: `${result.stdout}${result.stderr}` };
}

function checkTask(task, where = runDir) {
  const result = spawnSync(process.execPath, [path.join(scripts, "check-task.js"), where, task], { cwd: project, encoding: "utf8" });
  return { status: result.status, out: `${result.stdout}${result.stderr}` };
}

function hook(subject) {
  const result = spawnSync(process.execPath, [path.join(scripts, "check-task.js")], {
    cwd: project, encoding: "utf8", input: JSON.stringify({ task_subject: subject, cwd: project }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: project },
  });
  return { status: result.status, out: `${result.stdout}${result.stderr}` };
}

let failures = 0;
function expect(name, result, status, text) {
  const ok = result.status === status && (!text || result.out.includes(text));
  if (!ok) {
    failures += 1;
    console.log(`FAIL ${name}: exit ${result.status} (wanted ${status})${text ? `, wanted "${text}"` : ""}\n${result.out.trim().split("\n").map((line) => `    ${line}`).join("\n")}`);
  } else {
    console.log(`ok   ${name}`);
  }
}

// The project
write(".orchestra/project.json", profile);
write(".orchestra/runs/t1/rulings.json", { target: "t1", items: [{ id: "P1", fixNow: true }, { id: "P2", fixNow: false }] });
write(".orchestra/runs/t1/state.json", { target: "t1", baseline: [] });
write("server/src/app.js", "module.exports = {};\n");
git("init", "-q");
git("add", "-A");
git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "base");

// check-plan.js
setPlan(standardPlan());
expect("plan: a standard plan passes", checkPlan(), 0, "plan ok: standard run");

setPlan(smallPlan());
expect("plan: a small plan passes", checkPlan(), 0, "plan ok: small run");

let plan = standardPlan();
plan.size = "small";
setPlan(plan);
let result = checkPlan();
expect("plan: small with three lanes is refused", result, 1, "3 lanes, not one");
expect("plan: small with a heavy lane is refused", result, 1, "a lane is heavy");
expect("plan: small with a scaffold is refused", result, 1, "scaffold package");
expect("plan: small across two areas is refused", result, 1, "span");

plan = smallPlan();
plan.integration = ["server/src/app.js: app.use(tasksRouter)"];
setPlan(plan);
expect("plan: a small plan with integration wiring passes", checkPlan(), 0, "plan ok: small run");

plan = smallPlan();
plan.migrations = true;
setPlan(plan);
expect("plan: small with migrations is refused", checkPlan(), 1, "has migrations");

plan = smallPlan();
delete plan.migrations;
setPlan(plan);
expect("plan: small that doesn't say migrations is refused", checkPlan(), 1, "has migrations");

plan = standardPlan();
plan.packages[1].owns.push("server/src/permissions.js");
setPlan(plan);
expect("plan: a hot file outside the scaffold is refused", checkPlan(), 1, "hot file");

plan = standardPlan();
plan.packages[1].owns.push("server/src/app.js");
setPlan(plan);
expect("plan: an integration file in a package is refused", checkPlan(), 1, "import wiring");

plan = standardPlan();
plan.packages[1].owns.push("README.md");
setPlan(plan);
expect("plan: a docs file in a package is refused", checkPlan(), 1, "docs task");

plan = standardPlan();
plan.lanes[1].tier = "light";
setPlan(plan);
expect("plan: a light lane in an area with no tests is refused", checkPlan(), 1, "no tests");

plan = standardPlan();
plan.packages[1].closes = [];
plan.packages[2].closes = [];
setPlan(plan);
expect("plan: an item ruled to build that nothing closes is refused", checkPlan(), 1, "P1 is ruled to build now");

plan = standardPlan();
plan.packages[2].owns.push("server/src/lists/");
setPlan(plan);
expect("plan: two parallel packages owning one path are refused", checkPlan(), 1, "can run at the same time");

plan = standardPlan();
plan.packages[1].kind = "backend";
setPlan(plan);
expect("plan: a kind that isn't an area is refused", checkPlan(), 1, "kind must be scaffold or an area id");

plan = standardPlan();
plan.verify.testLabels = [];
plan.packages[1].testLabels = [];
setPlan(plan);
expect("plan: no test labels for a tested area is refused", checkPlan(), 1, "verify.testLabels is empty");

plan = standardPlan();
setPlan(plan);
fs.rmSync(path.join(runDir, "plan", "lists-web.md"));
expect("plan: a missing plan/<pkg>.md is refused", checkPlan(), 1, "plan/lists-web.md is missing");

plan = standardPlan();
plan.packages[1].deps = ["scaffold", "lists-web"];
plan.packages[2].deps = ["scaffold", "lists-api"];
setPlan(plan);
expect("plan: a dependency cycle is refused", checkPlan(), 1, "cycle");

plan = standardPlan();
plan.lanes.push({ id: "more", tier: "light", packages: [] });
setPlan(plan);
expect("plan: an empty lane is refused", checkPlan(), 1, "has no packages");

// check-task.js
setPlan(standardPlan());
expect("task: usage error", checkTask("scope"), 1, "usage");
expect("task: unknown kind passes", checkTask("nothing:x"), 0, "nothing to check");
expect("task: missing scope is refused", checkTask("scope:all"), 2, "scope.json doesn't exist");
write(".orchestra/runs/t1/scope.json", { items: [{ id: "P1" }] });
expect("task: scope passes", checkTask("scope:all"), 0, "ok:");
expect("task: the target name works in place of the run dir", checkTask("scope:all", "t1"), 0, "ok:");
expect("task: a missing explore file is refused", checkTask("explore:lists"), 2, "explore/lists.md");
expect("task: plan passes through check-plan", (write(".orchestra/runs/t1/plan-brief.md", "x"), checkTask("plan:all")), 0, "ok:");

write("server/src/lists/share.js", "module.exports = 1;\n");
write(".orchestra/runs/t1/reports/lists-api.md", "# lists-api\nStatus: in progress\n\n## Files changed\n- server/src/lists/share.js\n");
expect("task: impl not done is refused", checkTask("impl:lists-api"), 2, "Status: done");
write(".orchestra/runs/t1/reports/lists-api.md", "# lists-api\nStatus: done\n\n## Files changed\n- server/src/lists/share.js\n");
expect("task: impl passes", checkTask("impl:lists-api"), 0, "ok:");
write(".orchestra/runs/t1/reports/lists-api.md", "# lists-api\nStatus: done\n\n## Files changed\n- server/src/lists/share.js\n- server/src/app.js\n");
expect("task: impl outside owns is refused", checkTask("impl:lists-api"), 2, "outside lists-api's owns");
plan = standardPlan();
plan.packages[1].owns.push("server/migrations/");
write(".orchestra/runs/t1/plan.json", plan);
write(".orchestra/runs/t1/reports/lists-api.md", "# lists-api\nStatus: done\n\n## Files changed\n- server/migrations/0002.sql\n");
expect("task: impl with a migration is refused", checkTask("impl:lists-api"), 2, "don't write migrations");
setPlan(standardPlan());
write("server/src/lists/broken.js", "function (\n");
write(".orchestra/runs/t1/reports/lists-api.md", "# lists-api\nStatus: done\n\n## Files changed\n- server/src/lists/broken.js\n");
expect("task: impl that doesn't compile is refused", checkTask("impl:lists-api"), 2, "compile command fails");
fs.rmSync(path.join(project, "server/src/lists/broken.js"));
write("server/src/permissions.js", "function (\n");
write(".orchestra/runs/t1/reports/scaffold.md", "# scaffold\nStatus: done\n\n## Files changed\n- server/src/permissions.js\n");
expect("task: a scaffold's files compile with their own area's command", checkTask("impl:scaffold"), 2, "api compile command fails");
write("server/src/permissions.js", "module.exports = [];\n");
expect("task: a scaffold that compiles passes", checkTask("impl:scaffold"), 0, "ok:");
write("web/src/lists/List.jsx", "export const List = 1;\n");
write(".orchestra/runs/t1/reports/lists-web.md", "# lists-web\nStatus: done\n\n## Files changed\n- web/src/lists/List.jsx\n");
expect("task: impl in an area with no compile command passes with a note", checkTask("impl:lists-web"), 0, "no compile command for web");

write(".orchestra/runs/t1/reports/integrator.md", "Status: done\n");
expect("task: integrate passes", checkTask("integrate:all"), 0, "ok:");
write("server/migrations/0002_share.sql", "create table shares ();\n");
expect("task: integrate with a migration in a no-migrations plan is refused", checkTask("integrate:all"), 2, "migrations\": false");
fs.rmSync(path.join(project, "server/migrations"), { recursive: true });

write(".orchestra/project.json", { ...profile, commands: { ...profile.commands, migrationsCheck: "exit 1" } });
expect("task: integrate with a failing migrationsCheck is refused", checkTask("integrate:all"), 2, "migrationsCheck");

expect("task: verify without results is refused", checkTask("verify:all"), 2, "results.md");
write(".orchestra/runs/t1/verify/results.md", "x");
expect("task: verify passes", checkTask("verify:all"), 0, "ok:");
write(".orchestra/project.json", { ...profile, commands: { ...profile.commands, migrate: "true", migrateCheck: "echo pending; exit 1" } });
expect("task: click-through with the dev database behind is refused", checkTask("click-through:all"), 2, "unapplied migrations");
write(".orchestra/project.json", { ...profile, commands: { ...profile.commands, migrate: "true", migrateCheck: "true" } });
expect("task: click-through passes", checkTask("click-through:all"), 0, "ok:");

expect("task: docs without the run files is refused", checkTask("docs:all"), 2, "run-notes.md");
for (const name of ["run-notes.md", "build-result.md", "source-edits.md"]) write(`.orchestra/runs/t1/${name}`, "x");
write(".orchestra/project.json", { ...profile, commands: { ...profile.commands, docsCheck: "echo stale doc; exit 1" } });
expect("task: docs with a failing docsCheck is refused", checkTask("docs:all"), 2, "stale doc");
write(".orchestra/project.json", profile);
expect("task: docs passes", checkTask("docs:all"), 0, "ok:");

expect("hook: another subject passes untouched", hook("[other-kit step-3] impl:menu"), 0);
expect("hook: an orchestra subject is checked", hook("[orchestra t1] explore:nothing"), 2, "explore/nothing.md");
expect("hook: an orchestra subject that holds up passes", hook("[orchestra t1] docs:all"), 0);

// A run started before the rename keeps the old file names.
const oldNames = path.join(project, ".orchestra", "runs", "renamed");
fs.mkdirSync(path.join(oldNames, "verify"), { recursive: true });
for (const name of ["report.md", "build-summary.md", "source-edits.md", "verify/summary.md"]) fs.writeFileSync(path.join(oldNames, name), "x");
expect("task: old file names still pass verify", checkTask("verify:all", oldNames), 0, "ok:");
expect("task: old file names still pass docs", checkTask("docs:all", oldNames), 0, "ok:");

// A project set up before the move keeps its files in .claude/orchestra/.
const legacyRun = path.join(project, ".claude", "orchestra", "runs", "old");
fs.mkdirSync(path.join(legacyRun, "verify"), { recursive: true });
fs.writeFileSync(path.join(legacyRun, "verify", "results.md"), "x");
fs.writeFileSync(path.join(project, ".claude", "orchestra", "project.json"), JSON.stringify(profile));
expect("task: the old .claude/orchestra layout still works by name", checkTask("verify:all", "old"), 0, "ok:");
expect("task: the old layout reads its own profile", checkTask("verify:all", legacyRun), 0, "ok:");
fs.rmSync(path.join(project, ".claude"), { recursive: true });

fs.rmSync(path.join(project, ".orchestra/project.json"));
expect("task: no project.json passes with a note", checkTask("verify:all"), 0, "note: no .orchestra/project.json");
expect("plan: no project.json warns and still checks", checkPlan(), 0, "warning: no .orchestra/project.json");

fs.rmSync(project, { recursive: true, force: true });
console.log(failures === 0 ? "\nall cases pass" : `\n${failures} case(s) failed`);
process.exit(failures === 0 ? 0 : 1);
