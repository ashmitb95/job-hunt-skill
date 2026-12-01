/**
 * doctor.ts — one-shot health check for the agent.
 *
 *   npm --prefix <skill folder> run -s doctor
 *
 * Prints one line per check: OK / TODO / WARN, each with the exact fix.
 * The last line is NEXT_STEP=<what the agent should do next>.
 * It never changes anything.
 */

import { existsSync, readdirSync, statSync } from "fs";
import path from "path";
import { DATA_DIR, SKILL_DIR, dataPath, readJson } from "./lib/store";

type Level = "OK" | "TODO" | "WARN";
const lines: string[] = [];
let nextStep = "";
const report = (level: Level, what: string, fix = "") => {
  lines.push(`${level.padEnd(4)}  ${what}${fix ? `\n      → ${fix}` : ""}`);
  if (level === "TODO" && !nextStep) nextStep = fix;
};

// 1. Runtime + install
const major = Number(process.versions.node.split(".")[0]);
if (major >= 18) report("OK", `Node ${process.versions.node}`);
else report("TODO", `Node ${process.versions.node} is too old (need 18+)`, "Install a current Node LTS — see docs/agent/INSTALL.md step 1");

const hasDeps = existsSync(path.join(SKILL_DIR, "node_modules", "playwright")) && existsSync(path.join(SKILL_DIR, "node_modules", "tsx"));
if (hasDeps) report("OK", "npm packages installed");
else report("TODO", "npm packages missing", `Run \`cd ${SKILL_DIR} && npm install\``);

let browserOk = false;
if (hasDeps) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { chromium } = require(path.join(SKILL_DIR, "node_modules", "playwright"));
    browserOk = existsSync(chromium.executablePath());
  } catch {
    browserOk = false;
  }
  if (browserOk) report("OK", "Crawl browser (Chromium) installed");
  else report("TODO", "Crawl browser (Chromium) not installed", `Run \`cd ${SKILL_DIR} && npx playwright install chromium\` (downloads ~150 MB)`);
}

// 2. Data folder + setup
report("OK", `Data folder: ${DATA_DIR}${existsSync(DATA_DIR) ? "" : " (will be created during setup)"}`);

const resumeFile = dataPath("resume.md");
if (existsSync(resumeFile) && statSync(resumeFile).size > 200) report("OK", "Résumé saved (resume.md)");
else report("TODO", "No résumé yet", "Do SKILL.md → Setup, step 1 (ask the user for their résumé)");

let profile: any = null;
try {
  profile = readJson<any>(dataPath("profile.json"), null);
} catch (e) {
  report("TODO", `profile.json is not valid JSON: ${(e as Error).message}`, "Fix the JSON or regenerate it (SKILL.md → Setup, step 2)");
}
if (profile) {
  const missing = ["name", "target_roles", "location"].filter((k) => !profile[k]);
  if (missing.length) report("TODO", `profile.json is missing: ${missing.join(", ")}`, "Complete SKILL.md → Setup, steps 2–4");
  else if (!profile.location?.notes) report("WARN", "profile.json has no location.notes — scoring has no plain eligibility rule", "Ask the location questions again (Setup, step 3)");
  else report("OK", `Profile for ${profile.name}: ${profile.target_roles.slice(0, 3).join(", ")}${profile.target_roles.length > 3 ? "…" : ""}`);
} else if (!lines.some((l) => l.includes("profile.json"))) {
  report("TODO", "No profile yet", "Do SKILL.md → Setup, steps 2–4");
}

let search: any = null;
try {
  search = readJson<any>(dataPath("search.json"), null);
} catch (e) {
  report("TODO", `search.json is not valid JSON: ${(e as Error).message}`, "Fix the JSON or regenerate it (SKILL.md → Setup, step 6)");
}
const loginSources = ["linkedin_posts", "linkedin_jobs", "naukri", "hirist"];
let needsLogin: string[] = [];
if (search?.sources) {
  const on = Object.keys(search.sources).filter((k) => search.sources[k]?.enabled === true);
  needsLogin = on.filter((s) => loginSources.includes(s));
  if (on.length === 0) report("TODO", "No sources are turned on in search.json", "Do SKILL.md → Setup, step 5–6");
  else report("OK", `Sources on: ${on.join(", ")}`);
} else if (!search && !lines.some((l) => l.includes("search.json"))) {
  report("TODO", "No search settings yet", "Do SKILL.md → Setup, steps 5–6");
}

if (needsLogin.length) {
  if (existsSync(dataPath("browser-profile"))) {
    report("OK", "Crawl browser has been opened before (logins saved there)");
  } else {
    report("TODO", `Never logged in, but these need it: ${needsLogin.join(", ")}`, "Do SKILL.md → Setup, step 7 (login window)");
  }
}

// 3. Runs + dashboard
const rawDir = dataPath("raw");
const runs = existsSync(rawDir) ? readdirSync(rawDir).filter((d) => /^\d{4}-/.test(d)).sort() : [];
if (runs.length === 0) {
  report("WARN", "No crawl has run yet");
} else {
  const last = runs[runs.length - 1];
  const files = readdirSync(path.join(rawDir, last));
  const batches = files.filter((f) => /^batch-\d+\.json$/.test(f));
  const unscored = batches.filter((b) => !files.includes(b.replace("batch", "scored")));
  if (unscored.length) report("TODO", `Last run (${last}) has ${unscored.length} unscored batch(es)`, `Score them (SKILL.md → Run, step 2), then run \`npm --prefix ${SKILL_DIR} run -s merge -- ${path.join(rawDir, last)}\``);
  else report("OK", `Last run: ${last} (${batches.length} batch(es), all scored)`);
  const run = readJson<any>(path.join(rawDir, last, "run.json"), null);
  if (run?.errors?.length) report("WARN", `Last run had ${run.errors.length} source error(s) — see docs/agent/TROUBLESHOOTING.md`, run.errors.slice(0, 3).join(" | "));
}

const jobs = readJson<any>(dataPath("jobs.json"), null);
if (jobs?.jobs) report("OK", `${jobs.jobs.length} jobs saved`);

const artifact = readJson<any>(dataPath("artifact.json"), null);
if (artifact?.url) report("OK", `Dashboard link: ${artifact.url}`);
else if (jobs?.jobs) report("WARN", "Dashboard not published yet", "SKILL.md → Run, step 4");

console.log(lines.join("\n"));
console.log(`\nNEXT_STEP=${nextStep || (runs.length ? "Ready. Run the job hunt (SKILL.md → Run)." : "Ready for the first run (SKILL.md → Run, with --quick).")}`);
