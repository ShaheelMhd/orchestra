// Checks one piece of /orchestra work and refuses it (exit 2, reason on stderr) when it
// doesn't hold up. Runs two ways:
//   as a command, the main path, since sessions without TaskCreate/TaskUpdate never fire
//   the hook:  node check-task.js <run dir or target> <kind>:<id>
//   as the TaskCompleted hook, reading the hook's JSON on stdin. Tasks whose subject
//   doesn't start "[orchestra <target>]" pass untouched, so the hook is harmless elsewhere.
//
// What each kind must show (commands come from .orchestra/project.json; a null
// command is skipped):
//   scope            scope.json parses and has items
//   explore:<box>    explore/<box>.md          source-check   explore/source-check.md
//   synthesize       explore/items.md, questions.md, overview.md
//   plan             check-plan.js passes; plan-brief.md exists
//   critique         review/plan.md            review:<lens>  review/<lens>.md
//   impl:<pkg>       reports/<pkg>.md says "Status: done"; every file under "## Files changed"
//                    is inside the package's owns and none under a migrationDirs folder;
//                    the area's compile command passes on them
//   integrate        reports/integrator.md says "Status: done"; migrationsCheck passes; with
//                    "migrations": false in plan.json, no migration file appeared
//   verify, full-suite   verify/results.md exists
//   click-through    verify/results.md exists, and migrateCheck passes, so a run can't end
//                    with the dev database behind the code
//   docs             docsCheck passes; run-notes.md, build-result.md and source-edits.md exist

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const commandMode = process.argv.length > 2;
let subject = "";
let runDir = "";
let projectDir = "";

function refuse(message) {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

const notes = [];
function pass() {
  if (commandMode) {
    for (const note of notes) process.stdout.write(`note: ${note}\n`);
    process.stdout.write(`ok: ${subject}\n`);
  }
  process.exit(0);
}

// The run directory is <project>/.orchestra/runs/<target>. Projects set up before the
// move keep theirs in <project>/.claude/orchestra/runs/<target> until setup moves it.
function runDirFor(target, base) {
  const current = path.join(base, ".orchestra", "runs", target);
  const legacy = path.join(base, ".claude", "orchestra", "runs", target);
  if (!fs.existsSync(current) && fs.existsSync(legacy)) return legacy;
  return current;
}

function isLegacy(dir) {
  return path.resolve(dir).includes(path.join(".claude", "orchestra", "runs"));
}

if (commandMode) {
  if (process.argv.length !== 4 || !process.argv[3].includes(":")) {
    process.stderr.write("usage: node check-task.js <run dir or target> <kind>:<id>\n");
    process.exit(1);
  }
  const where = process.argv[2];
  if (where.includes(path.sep) || where.includes("/")) {
    runDir = path.resolve(where);
  } else {
    runDir = runDirFor(where, process.env.CLAUDE_PROJECT_DIR || process.cwd());
  }
  projectDir = path.resolve(runDir, ...(isLegacy(runDir) ? ["..", "..", "..", ".."] : ["..", "..", ".."]));
  subject = `[orchestra ${path.basename(runDir)}] ${process.argv[3]}`;
} else {
  let input;
  try {
    input = JSON.parse(fs.readFileSync(0, "utf8"));
  } catch (error) {
    process.exit(0);
  }
  if (typeof input.task_subject === "string") subject = input.task_subject;
  const match = subject.match(/^\[orchestra ([^\]\s]+)\]/);
  if (!match) process.exit(0);
  projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  runDir = runDirFor(match[1], projectDir);
}

const match = subject.match(/^\[orchestra ([^\]\s]+)\]\s+([a-z-]+)(?::(\S+))?/);
if (!match) process.exit(0);
const kind = match[2];
const id = match[3] || "";

if (!fs.existsSync(runDir)) refuse(`No run directory at ${runDir} for "${subject}".`);

function relative(file) {
  return path.relative(projectDir, file);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    return null;
  }
}

const profileFile = isLegacy(runDir) ? path.join(projectDir, ".claude", "orchestra", "project.json") : path.join(projectDir, ".orchestra", "project.json");
const profile = readJson(profileFile) || {};
if (!fs.existsSync(profileFile)) notes.push(`no ${relative(profileFile)}; the project's own commands were skipped`);
const commands = profile.commands || {};
const areas = Array.isArray(profile.areas) ? profile.areas : [];
const migrationDirs = Array.isArray(profile.migrationDirs) ? profile.migrationDirs.filter((dir) => typeof dir === "string" && dir) : [];

function requireFile(name, why) {
  const file = path.join(runDir, name);
  if (!fs.existsSync(file)) refuse(`${relative(file)} doesn't exist. ${why}`);
  return file;
}

// Some file names are refused to subagents by a Write guard (report- and summary-like
// names), so the run files avoid them. Runs started before the rename still have the old
// names, so each check accepts either.
function requireAny(names, why) {
  for (const name of names) {
    if (fs.existsSync(path.join(runDir, name))) return path.join(runDir, name);
  }
  refuse(`${relative(path.join(runDir, names[0]))} doesn't exist. ${why}`);
}

function readReport(file) {
  if (!fs.existsSync(file)) refuse(`${relative(file)} doesn't exist. Write your report before reporting the work done.`);
  return fs.readFileSync(file, "utf8");
}

function requireDone(report, file) {
  if (!/^Status:\s*done\b/im.test(report)) {
    refuse(`${relative(file)} doesn't say "Status: done". Finish the work, or set Status to blocked and tell the architect instead of reporting it done.`);
  }
}

// The bullet list under "## Files changed", as repo-relative paths.
function filesChanged(report) {
  const lines = report.split("\n");
  const start = lines.findIndex((line) => /^##\s+Files changed/i.test(line));
  if (start === -1) return null;
  const files = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^#{1,6}\s/.test(line)) break;
    const item = line.match(/^\s*[-*]\s+`?([^`\s]+)`?/);
    if (item) files.push(item[1].replace(/^\.\//, ""));
  }
  return files;
}

function inside(file, owned) {
  if (file === owned) return true;
  return owned.endsWith("/") && file.startsWith(owned);
}

// The area a file belongs to: the one with the longest root it sits under, or the
// package's own area when no root matches (a root of "./" or "" matches everything).
function areaOf(file, kind) {
  let best = null;
  for (const area of areas) {
    const root = typeof area.root === "string" ? area.root.replace(/^\.\//, "") : "";
    if (root !== "" && !file.startsWith(root)) continue;
    if (best === null || root.length > best.rootLength) best = { area, rootLength: root.length };
  }
  if (best) return best.area;
  return areas.find((entry) => entry.id === kind) || null;
}

function inMigrationDir(file) {
  return migrationDirs.some((dir) => file.startsWith(dir) || file.includes(`/${dir}`));
}

function quote(file) {
  return `'${file.replace(/'/g, "'\\''")}'`;
}

// Project commands are strings, so they run through the shell, from the repo root.
function runCommand(name, command) {
  const result = spawnSync(command, { cwd: projectDir, shell: true, encoding: "utf8", timeout: 240000 });
  const output = `${result.stdout || ""}${result.stderr || ""}`.trim();
  return { ok: result.status === 0, output, name };
}

function tail(text) {
  return text.split("\n").slice(-25).join("\n");
}

function command(name) {
  const value = commands[name];
  if (typeof value === "string" && value.trim() !== "") return value;
  return null;
}

// Every file git sees as changed or new, as repo-relative paths.
function changedFiles() {
  const result = spawnSync("git", ["status", "--porcelain", "-uall"], { cwd: projectDir, encoding: "utf8" });
  if (result.status !== 0) return null;
  const files = [];
  for (const line of result.stdout.split("\n")) {
    if (line.length < 4) continue;
    let file = line.slice(3);
    if (file.includes(" -> ")) file = file.split(" -> ")[1];
    files.push(file.replace(/^"|"$/g, ""));
  }
  return files;
}

if (kind === "scope") {
  const file = requireFile("scope.json", "Write it before reporting the scope done.");
  const scope = readJson(file);
  if (!scope) refuse(`${relative(file)} is not valid JSON.`);
  if (!Array.isArray(scope.items) || scope.items.length === 0) refuse(`${relative(file)} has no items.`);
  pass();
}

if (kind === "explore") {
  requireFile(path.join("explore", `${id}.md`), "Write your explore file before reporting it done.");
  pass();
}

if (kind === "source-check") {
  requireFile(path.join("explore", "source-check.md"), "Write it before reporting the source check done.");
  pass();
}

if (kind === "synthesize") {
  const why = "The synthesis writes explore/items.md, questions.md and overview.md.";
  requireFile(path.join("explore", "items.md"), why);
  requireFile(path.join("explore", "questions.md"), why);
  requireAny([path.join("explore", "overview.md"), path.join("explore", "summary.md")], why);
  pass();
}

if (kind === "plan") {
  const checker = path.join(__dirname, "check-plan.js");
  const checked = spawnSync(process.execPath, [checker, runDir], { encoding: "utf8" });
  if (checked.status !== 0) refuse(`check-plan.js refuses the plan:\n${tail(`${checked.stdout || ""}${checked.stderr || ""}`)}`);
  requireAny(["plan-brief.md", "plan-summary.md"], "Write the brief the user approves before reporting the plan ready.");
  pass();
}

if (kind === "critique") {
  requireFile(path.join("review", "plan.md"), "Write the critique before reporting it done.");
  pass();
}

if (kind === "review") {
  requireFile(path.join("review", `${id}.md`), "Write your review before reporting it done.");
  pass();
}

if (kind === "impl") {
  const plan = readJson(path.join(runDir, "plan.json"));
  if (!plan) refuse(`No readable plan.json in ${relative(runDir)}.`);
  const pkg = (plan.packages || []).find((entry) => entry.id === id);
  if (!pkg) refuse(`plan.json has no package "${id}".`);
  const owns = Array.isArray(pkg.owns) ? pkg.owns : [];

  const reportFile = path.join(runDir, "reports", `${id}.md`);
  const report = readReport(reportFile);
  requireDone(report, reportFile);

  const files = filesChanged(report);
  if (files === null) refuse(`${relative(reportFile)} has no "## Files changed" section listing every file you created, edited or deleted.`);

  const outside = files.filter((file) => !owns.some((owned) => inside(file, owned)));
  if (outside.length > 0) {
    refuse(`These files are outside ${id}'s owns (${owns.join(", ")}):\n${outside.map((file) => `  ${file}`).join("\n")}\nRevert them and send the edit to the file's owner, or to the integrator, as a NEEDS.`);
  }

  const migrations = files.filter(inMigrationDir);
  if (migrations.length > 0) {
    refuse(`Implementers don't write migrations; the integrator writes them at integration. Remove:\n${migrations.map((file) => `  ${file}`).join("\n")}`);
  }

  // Each file compiles with the command of the area it sits in, so a scaffold package,
  // which belongs to no one area, still gets its files compiled.
  const existing = files.filter((file) => fs.existsSync(path.join(projectDir, file)));
  const byArea = new Map();
  for (const file of existing) {
    const area = areaOf(file, pkg.kind);
    if (!area) continue;
    if (!byArea.has(area)) byArea.set(area, []);
    byArea.get(area).push(file);
  }
  for (const [area, areaFiles] of byArea) {
    const compile = typeof area.compile === "string" && area.compile.trim() !== "" ? area.compile : null;
    if (!compile) {
      notes.push(`no compile command for ${area.id}; ${areaFiles.length} file(s) not compiled`);
      continue;
    }
    const filled = compile.includes("{files}") ? compile.replace("{files}", areaFiles.map(quote).join(" ")) : compile;
    const compiled = runCommand("compile", filled);
    if (!compiled.ok) refuse(`The ${area.id} compile command fails:\n${tail(compiled.output)}`);
  }
  if (existing.length > 0 && byArea.size === 0) notes.push(`no area for ${pkg.id}'s files; nothing compiled`);
  pass();
}

if (kind === "integrate") {
  const reportFile = path.join(runDir, "reports", "integrator.md");
  const report = readReport(reportFile);
  requireDone(report, reportFile);

  const check = command("migrationsCheck");
  if (check) {
    const result = runCommand("migrationsCheck", check);
    if (!result.ok) refuse(`migrationsCheck finds a schema change with no migration:\n${tail(result.output)}`);
  }

  const plan = readJson(path.join(runDir, "plan.json")) || {};
  if (plan.migrations === false && migrationDirs.length > 0) {
    const state = readJson(path.join(runDir, "state.json")) || {};
    const baseline = new Set(Array.isArray(state.baseline) ? state.baseline : []);
    const changed = changedFiles();
    if (changed === null) {
      notes.push("git status failed, so new migration files weren't looked for");
    } else {
      const added = changed.filter((file) => inMigrationDir(file) && !baseline.has(file));
      if (added.length > 0) {
        refuse(`plan.json says "migrations": false, but these migration files changed:\n${added.map((file) => `  ${file}`).join("\n")}\nTell the architect: the plan needs "migrations": true, and a small run becomes standard.`);
      }
    }
  }
  pass();
}

if (kind === "verify" || kind === "full-suite" || kind === "click-through") {
  requireAny([path.join("verify", "results.md"), path.join("verify", "summary.md")], `Write it before reporting "${subject}" done.`);

  // Tests run on their own database, so only migrate brings the dev database up to date.
  if (kind === "click-through" && command("migrate")) {
    const check = command("migrateCheck");
    if (check) {
      const result = runCommand("migrateCheck", check);
      if (!result.ok) refuse(`The dev database has unapplied migrations. Run migrate and the postMigrate commands, then report the work done:\n${tail(result.output)}`);
    } else {
      notes.push("no migrateCheck command; the dev database wasn't checked");
    }
  }
  pass();
}

if (kind === "docs") {
  const docsCheck = command("docsCheck");
  if (docsCheck) {
    const result = runCommand("docsCheck", docsCheck);
    if (!result.ok) refuse(`docsCheck fails:\n${tail(result.output)}`);
  }
  const why = "The docs task writes run-notes.md, build-result.md and source-edits.md before it is done.";
  requireAny(["run-notes.md", "report.md"], why);
  requireAny(["build-result.md", "build-summary.md"], why);
  requireFile("source-edits.md", why);
  pass();
}

if (commandMode) process.stdout.write(`nothing to check for ${kind}\n`);
process.exit(0);
