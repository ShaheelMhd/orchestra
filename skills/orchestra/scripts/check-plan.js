// Validates an /orchestra plan before any implementer is spawned.
// Usage: node check-plan.js <run dir>
//
// Reads <run dir>/plan.json (format in agents/architect.md), <run dir>/rulings.json
// (format in skills/orchestra/SKILL.md, section 7) and the project's
// .orchestra/project.json, and refuses a plan that would let two teammates clash,
// that leaves a package without a lane or without its plan/<pkg>.md, that leaves an item
// the user ruled "build it" unbuilt, or that calls itself small when it isn't.
// Exit 1 on any error, 2 on unreadable input.

const fs = require("fs");
const path = require("path");

const runDir = process.argv[2];
if (!runDir) {
  console.error("usage: node check-plan.js <run dir>");
  process.exit(2);
}

function readJson(file, required) {
  if (!fs.existsSync(file)) {
    if (!required) return null;
    console.error(`${file} not found`);
    process.exit(2);
  }
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    console.error(`${file} is not valid JSON: ${error.message}`);
    process.exit(2);
  }
}

function list(value) {
  if (Array.isArray(value)) return value.filter((entry) => typeof entry === "string" && entry !== "");
  return [];
}

const plan = readJson(path.join(runDir, "plan.json"), true);
const rulings = readJson(path.join(runDir, "rulings.json"), true);

// The run directory is <project>/.orchestra/runs/<target>, or the older
// <project>/.claude/orchestra/runs/<target>, whose profile sits beside it.
const absoluteRunDir = path.resolve(runDir);
const legacy = absoluteRunDir.includes(path.join(".claude", "orchestra", "runs"));
const projectDir = path.resolve(absoluteRunDir, ...(legacy ? ["..", "..", "..", ".."] : ["..", "..", ".."]));
const profileFile = legacy ? path.join(projectDir, ".claude", "orchestra", "project.json") : path.join(projectDir, ".orchestra", "project.json");
const profile = readJson(profileFile, false) || {};

const errors = [];
const warnings = [];
if (!fs.existsSync(profileFile)) {
  warnings.push(`no ${path.relative(projectDir, profileFile)} under ${projectDir}; checking without the project's areas and files`);
}

const areas = Array.isArray(profile.areas) ? profile.areas : [];
const areaById = new Map(areas.map((area) => [area.id, area]));
const commands = profile.commands || {};

// Data registries every package wants to touch. Only a scaffold package may own them.
const hotFiles = [...list(profile.hotFiles), ...list(plan.hotFiles)];
// Import wiring, which the integrator adds at integration once the modules exist.
const integrationFiles = list(profile.integrationFiles);
// Only the integrator's docs task edits these, and nobody edits orchestra's own files.
const docsFiles = ["CLAUDE.md", ".claude/", ".orchestra/", ...list(profile.docsFiles)];
if (typeof profile.issuesFile === "string" && profile.issuesFile) docsFiles.push(profile.issuesFile);

const TIERS = ["heavy", "standard", "light"];
const MAX_LANES = 5;

// What each tier runs on, by preset (reference.md, section 12).
const PRESETS = {
  standard: { heavy: "lead's model · xhigh", standard: "lead's model · high", light: "sonnet · high" },
  "best-quality": { heavy: "lead's model · xhigh", standard: "lead's model · high", light: "sonnet · high" },
};
const models = profile.models || {};
// Older profiles' preset names, read as today's.
const OLD_PRESETS = { balanced: "standard", inherit: "standard", "fable-architect": "best-quality", quality: "best-quality" };
const named = OLD_PRESETS[models.preset] || models.preset;
const preset = named in PRESETS ? named : "standard";
if (named && !(named in PRESETS)) warnings.push(`project.json models.preset ${JSON.stringify(models.preset)} is unknown; using standard`);
const roleOverrides = models.roles || {};

// A path is a file, or a directory when it ends in "/".
function overlaps(a, b) {
  if (a === b) return true;
  if (a.endsWith("/") && b.startsWith(a)) return true;
  if (b.endsWith("/") && a.startsWith(b)) return true;
  return false;
}

// Packages
const packages = Array.isArray(plan.packages) ? plan.packages : [];
if (packages.length === 0) errors.push("plan.json has no packages");

const byId = new Map();
for (const pkg of packages) {
  if (typeof pkg.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(pkg.id)) {
    errors.push(`package id ${JSON.stringify(pkg.id)} must be lowercase letters, digits and hyphens`);
    continue;
  }
  if (byId.has(pkg.id)) errors.push(`package ${pkg.id} appears twice`);
  byId.set(pkg.id, pkg);

  if (pkg.kind !== "scaffold" && !areaById.has(pkg.kind)) {
    if (areas.length > 0) {
      errors.push(`${pkg.id}: kind must be scaffold or an area id from project.json (${[...areaById.keys()].join(", ")}), not ${JSON.stringify(pkg.kind)}`);
    } else if (typeof pkg.kind !== "string" || pkg.kind === "") {
      errors.push(`${pkg.id}: has no kind`);
    }
  }
  pkg.deps = list(pkg.deps);
  pkg.closes = list(pkg.closes);
  pkg.testLabels = list(pkg.testLabels);
  if (!Array.isArray(pkg.owns) || pkg.owns.length === 0) {
    errors.push(`${pkg.id}: owns nothing`);
    pkg.owns = [];
  }
  for (const owned of pkg.owns) {
    if (typeof owned !== "string" || owned.startsWith("/") || owned.includes("..") || owned.trim() !== owned || owned === "") {
      errors.push(`${pkg.id}: owns ${JSON.stringify(owned)}, which isn't a clean repo-relative path`);
    }
  }
  pkg.owns = list(pkg.owns);

  const area = areaById.get(pkg.kind);
  if (area && typeof area.root === "string" && area.root !== "" && area.root !== "./") {
    for (const owned of pkg.owns) {
      if (!owned.startsWith(area.root)) warnings.push(`${pkg.id} is in area ${area.id} (${area.root}) but owns ${owned}`);
    }
  }
}

// The plan is split so each teammate reads only its own part: plan.md for what cuts
// across packages, and plan/<pkg>.md for each package's contract.
if (!fs.existsSync(path.join(runDir, "plan.md"))) errors.push("plan.md is missing");
for (const id of byId.keys()) {
  if (!fs.existsSync(path.join(runDir, "plan", `${id}.md`))) {
    errors.push(`plan/${id}.md is missing; every package needs its own plan file, with its Interface first`);
  }
}

// Dependencies exist and form no cycle
for (const pkg of byId.values()) {
  for (const dep of pkg.deps) {
    if (dep === pkg.id) errors.push(`${pkg.id} depends on itself`);
    else if (!byId.has(dep)) errors.push(`${pkg.id} depends on ${dep}, which isn't a package`);
  }
}

const ancestors = new Map();
const visiting = new Set();
let hasCycle = false;
function ancestorsOf(id) {
  if (ancestors.has(id)) return ancestors.get(id);
  if (visiting.has(id)) {
    if (!hasCycle) errors.push(`dependency cycle through ${id}`);
    hasCycle = true;
    return new Set();
  }
  visiting.add(id);
  const result = new Set();
  for (const dep of byId.get(id).deps) {
    if (!byId.has(dep) || dep === id) continue;
    result.add(dep);
    for (const upstream of ancestorsOf(dep)) result.add(upstream);
  }
  visiting.delete(id);
  ancestors.set(id, result);
  return result;
}
for (const id of byId.keys()) ancestorsOf(id);

// A package that reads the registries waits for the scaffold that changes them.
const scaffolds = [...byId.values()].filter((pkg) => pkg.kind === "scaffold").map((pkg) => pkg.id);
for (const pkg of byId.values()) {
  if (pkg.kind === "scaffold") continue;
  const waits = scaffolds.some((scaffold) => ancestorsOf(pkg.id).has(scaffold));
  if (scaffolds.length > 0 && !waits) {
    warnings.push(`${pkg.id} doesn't wait on a scaffold package; if it reads a registry the scaffold changes, add the dependency`);
  }
}

// Lanes: every package sits in exactly one, and a lane's tier is one the lead can spawn.
const lanes = Array.isArray(plan.lanes) ? plan.lanes : [];
if (lanes.length === 0) errors.push("plan.json has no lanes; group the packages into lanes, one implementer each");
if (lanes.length > MAX_LANES) errors.push(`plan.json has ${lanes.length} lanes; merge the smallest down to ${MAX_LANES}`);

const laneIds = new Set();
const laneOf = new Map();
for (const lane of lanes) {
  if (typeof lane.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(lane.id)) {
    errors.push(`lane id ${JSON.stringify(lane.id)} must be lowercase letters, digits and hyphens`);
    continue;
  }
  if (laneIds.has(lane.id)) errors.push(`lane ${lane.id} appears twice`);
  laneIds.add(lane.id);

  if (!TIERS.includes(lane.tier)) errors.push(`lane ${lane.id}: tier must be heavy, standard or light, not ${JSON.stringify(lane.tier)}`);
  lane.packages = list(lane.packages);
  if (lane.packages.length === 0) errors.push(`lane ${lane.id} has no packages`);
  for (const id of lane.packages) {
    if (!byId.has(id)) {
      errors.push(`lane ${lane.id} lists ${id}, which isn't a package`);
      continue;
    }
    if (laneOf.has(id)) errors.push(`${id} is in two lanes, ${laneOf.get(id)} and ${lane.id}`);
    laneOf.set(id, lane.id);
    // Nothing but review and the click-through would catch a slip in an area with no tests.
    const area = areaById.get(byId.get(id).kind);
    if (area && area.hasTests === false && lane.tier === "light") {
      errors.push(`lane ${lane.id} is light but holds ${id}, in area ${area.id}, which has no tests; such a lane is standard or heavy`);
    }
  }
}
for (const id of byId.keys()) {
  if (!laneOf.has(id)) errors.push(`${id} is in no lane`);
}

// A package and the one it waits on are best built by the same implementer, who has the context.
for (const pkg of byId.values()) {
  for (const dep of pkg.deps) {
    if (!byId.has(dep) || byId.get(dep).kind === "scaffold") continue;
    if (byId.get(dep).kind !== pkg.kind) continue;
    const sharesPaths = pkg.owns.some((owned) => byId.get(dep).owns.some((other) => overlaps(owned, other)));
    if (sharesPaths && laneOf.has(pkg.id) && laneOf.has(dep) && laneOf.get(pkg.id) !== laneOf.get(dep)) {
      warnings.push(`${pkg.id} (lane ${laneOf.get(pkg.id)}) continues ${dep} (lane ${laneOf.get(dep)}) in the same files; one lane would keep the context`);
    }
  }
}

// Hot files, integration files and docs
for (const pkg of byId.values()) {
  for (const owned of pkg.owns) {
    for (const hot of hotFiles) {
      if (overlaps(owned, hot) && pkg.kind !== "scaffold") {
        errors.push(`${pkg.id} owns ${owned}, which covers the hot file ${hot}; only a scaffold package may own it`);
      }
    }
    for (const wiring of integrationFiles) {
      if (overlaps(owned, wiring)) {
        errors.push(`${pkg.id} owns ${owned}, which covers ${wiring}; import wiring is the integrator's at integration (send a NEEDS)`);
      }
    }
    for (const doc of docsFiles) {
      if (overlaps(owned, doc)) errors.push(`${pkg.id} owns ${owned}; ${doc} belongs to the integrator's docs task`);
    }
  }
}

// Two packages that can run at the same time must not share an owned path.
// Sharing is allowed only along a dependency chain, so one finishes before the other starts.
const ids = [...byId.keys()];
for (let i = 0; i < ids.length; i++) {
  for (let j = i + 1; j < ids.length; j++) {
    const a = byId.get(ids[i]);
    const b = byId.get(ids[j]);
    const chained = ancestorsOf(a.id).has(b.id) || ancestorsOf(b.id).has(a.id);
    if (chained) continue;
    for (const pathA of a.owns) {
      for (const pathB of b.owns) {
        if (overlaps(pathA, pathB)) {
          errors.push(`${a.id} and ${b.id} can run at the same time and both own ${pathA === pathB ? pathA : `${pathA} / ${pathB}`}; chain them or split the paths`);
        }
      }
    }
  }
}

// Every item ruled "build it" is closed by some package
const items = Array.isArray(rulings.items) ? rulings.items : [];
if (!Array.isArray(rulings.items)) errors.push("rulings.json has no items list");
const knownItems = new Set(items.map((item) => item.id));
const closed = new Set();
for (const pkg of byId.values()) {
  for (const id of pkg.closes) {
    closed.add(id);
    if (!knownItems.has(id)) warnings.push(`${pkg.id} closes ${id}, which rulings.json doesn't list`);
  }
}
for (const item of items) {
  if (item.fixNow && !closed.has(item.id)) errors.push(`${item.id} is ruled to build now, but no package closes it`);
}

// Test labels
const verify = plan.verify || {};
const verifyLabels = new Set(list(verify.testLabels));
const hasTestCommand = typeof commands.test === "string" && commands.test !== "";
const testedPackages = [...byId.values()].filter((pkg) => {
  const area = areaById.get(pkg.kind);
  return area && area.hasTests !== false;
});
if (hasTestCommand && testedPackages.length > 0 && verifyLabels.size === 0) {
  errors.push(`verify.testLabels is empty, but ${testedPackages.map((pkg) => pkg.id).join(", ")} change an area with tests`);
}
if (!hasTestCommand && verifyLabels.size > 0) {
  warnings.push("verify.testLabels is set, but project.json has no test command; propose one under the plan's profile changes");
}
for (const pkg of byId.values()) {
  for (const label of pkg.testLabels) {
    if (!verifyLabels.has(label)) warnings.push(`${pkg.id} lists test label ${label}, which verify.testLabels doesn't have`);
  }
}
const untestedPackages = [...byId.values()].filter((pkg) => {
  const area = areaById.get(pkg.kind);
  return area && area.hasTests === false;
});
if (untestedPackages.length > 0 && list(verify.clickThrough).length === 0) {
  warnings.push(`${untestedPackages.map((pkg) => pkg.id).join(", ")} change an area with no tests, but verify.clickThrough is empty`);
}

// Run size. A small run skips the plan critique, so the rules are fixed, not judged.
const size = plan.size === undefined ? "standard" : plan.size;
if (size !== "small" && size !== "standard") errors.push(`size must be small or standard, not ${JSON.stringify(plan.size)}`);
if (typeof plan.migrations !== "boolean") warnings.push("plan.json doesn't say whether it has migrations (\"migrations\": true or false); taken as true");
const migrations = plan.migrations !== false;

if (size === "small") {
  const reasons = [];
  if (lanes.length !== 1) reasons.push(`it has ${lanes.length} lanes, not one`);
  if (byId.size > 2) reasons.push(`it has ${byId.size} packages, more than two`);
  if (lanes.some((lane) => lane.tier === "heavy")) reasons.push("a lane is heavy");
  if (scaffolds.length > 0) reasons.push("it has a scaffold package");
  for (const pkg of byId.values()) {
    for (const owned of pkg.owns) {
      if (hotFiles.some((hot) => overlaps(owned, hot))) reasons.push(`${pkg.id} owns a hot file (${owned})`);
      if (integrationFiles.some((wiring) => overlaps(owned, wiring))) reasons.push(`${pkg.id} owns an integration file (${owned})`);
    }
  }
  if (migrations) reasons.push("it has migrations, or doesn't say \"migrations\": false");
  const kinds = new Set([...byId.values()].map((pkg) => pkg.kind));
  if (kinds.size > 1) reasons.push(`its packages span ${kinds.size} areas`);
  for (const reason of reasons) errors.push(`the plan is marked small, but ${reason}; make it standard`);
}

// Report
for (const warning of warnings) console.log(`warning: ${warning}`);
if (errors.length > 0) {
  for (const error of errors) console.log(`error: ${error}`);
  console.log(`${errors.length} error(s); fix plan.json and run again`);
  process.exit(1);
}

// The order packages can start in, for the lead's task list. Each level waits on the ones before it.
const levels = [];
const placed = new Set();
while (placed.size < byId.size) {
  const level = ids.filter((id) => !placed.has(id) && byId.get(id).deps.every((dep) => placed.has(dep)));
  if (level.length === 0) break;
  for (const id of level) placed.add(id);
  levels.push(level);
}
console.log(`plan ok: ${size} run, ${byId.size} packages, ${closed.size} items closed, ${migrations ? "with" : "no"} migrations`);
levels.forEach((level, index) => console.log(`  start ${index + 1}: ${level.join(", ")}`));

// The implementers to spawn, with each lane's packages in the order they can start.
const startOrder = levels.flat();
for (const lane of lanes) {
  const ordered = startOrder.filter((id) => lane.packages.includes(id));
  const runsOn = roleOverrides[lane.tier] || PRESETS[preset][lane.tier];
  console.log(`  impl-${lane.id} (${lane.tier}, ${runsOn}): ${ordered.join(", ")}`);
}
const overridden = Object.keys(roleOverrides);
console.log(`  models: ${preset} preset${overridden.length > 0 ? `, overrides for ${overridden.join(", ")}` : ""}`);
