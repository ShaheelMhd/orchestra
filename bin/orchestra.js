#!/usr/bin/env node
// Installs orchestra's two skills and seven agents into Claude Code's folder.
//
//   npx github:ShaheelMhd/orchestra                    for every project: ~/.claude
//   npx github:ShaheelMhd/orchestra --project [folder] for one project: <folder>/.claude
//                                                   (the current folder when none is given)
//   npx github:ShaheelMhd/orchestra --uninstall        removes them again (same --project rule)
//   --link                                          symlink instead of copying, from a clone,
//                                                   so the install follows the clone
//
// An earlier orchestra install in the same place is replaced. Nothing else is touched.

const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.resolve(__dirname, "..");
const SKILLS = ["orchestra", "orchestra-commit"];
const AGENTS = fs.readdirSync(path.join(root, "agents")).filter((name) => /^orchestra-.*\.md$/.test(name));

function fail(message) {
  console.error(message);
  process.exit(1);
}

const args = process.argv.slice(2);
let target = path.join(os.homedir(), ".claude");
let link = false;
let uninstall = false;

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--link") {
    link = true;
  } else if (arg === "--uninstall") {
    uninstall = true;
  } else if (arg === "--project") {
    const next = args[i + 1];
    const folder = next && !next.startsWith("--") ? args[++i] : process.cwd();
    if (!fs.existsSync(folder)) fail(`No folder ${folder}.`);
    target = path.join(path.resolve(folder), ".claude");
  } else if (arg === "-h" || arg === "--help") {
    const lines = fs.readFileSync(__filename, "utf8").split("\n").slice(1, 12);
    console.log(lines.map((line) => line.replace(/^\/\/ ?/, "")).join("\n"));
    process.exit(0);
  } else {
    fail(`Unknown option ${arg}. Run with --help for the options.`);
  }
}

const places = [
  ...SKILLS.map((name) => [path.join(root, "skills", name), path.join(target, "skills", name)]),
  ...AGENTS.map((name) => [path.join(root, "agents", name), path.join(target, "agents", name)]),
];

if (uninstall) {
  for (const [, dest] of places) fs.rmSync(dest, { recursive: true, force: true });
  console.log(`Removed orchestra from ${target}.`);
  process.exit(0);
}

// npx runs from a temporary copy, which a link would point into.
if (link && root.includes(`${path.sep}_npx${path.sep}`)) fail("--link only works from a clone of orchestra, not through npx.");

fs.mkdirSync(path.join(target, "skills"), { recursive: true });
fs.mkdirSync(path.join(target, "agents"), { recursive: true });
for (const [source, dest] of places) {
  fs.rmSync(dest, { recursive: true, force: true });
  if (link) {
    fs.symlinkSync(source, dest);
  } else {
    fs.cpSync(source, dest, { recursive: true });
  }
}

console.log(`Installed orchestra into ${target}: the /orchestra command, its commit skill and ${AGENTS.length} agents.`);
console.log("Start a new Claude Code session, then run /orchestra in your project.");
