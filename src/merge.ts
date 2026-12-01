/**
 * merge.ts — fold Claude's scored batches into jobs.json and rebuild the site.
 *
 * For every raw/<runId>/batch-NNN.json that has a matching scored-NNN.json:
 *   - upsert each scored job into jobs.json (deduped, keeps the better score)
 *   - mark every listing in the batch as seen, so the next crawl skips it
 * Batches without a scored file are left unseen and retried next time.
 *
 * Then writes <data>/site/index.html + <data>/site/jobs.json for publishing.
 *
 * Usage:
 *   npm --prefix SKILL run -s merge -- <runDir>   # merge one crawl, rebuild site
 *   npm --prefix SKILL run -s site                # just rebuild the site from jobs.json
 */

import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from "fs";
import path from "path";
import { dataPath, readJson, writeJson, hashKey, SEEN_FILE, JOBS_FILE, SKILL_DIR, type Seen } from "./lib/store";

interface Job {
  id: string;
  source: string;
  keyword: string;
  foundAt: string;
  title: string;
  company: string;
  location: string;
  workMode: string;
  salaryRange: string | null;
  jobUrl: string;
  applyUrl: string;
  jobDescription: string;
  recruiterName: string;
  recruiterEmail: string;
  recruiterUrl: string;
  posterName: string;
  posterHeadline: string;
  posterUrl: string;
  postContent: string;
  postUrl: string;
  fitScore: number;
  stackMatch: number;
  seniorityMatch: string;
  urgency: string;
  reasoning: string;
  draftMessage: string;
  domain: string;
  domainMatch: number;
  domainFit?: number;
  roleFit?: number;
  seniorityFit?: number;
  locationFit?: number;
  mustHaves?: { requirement: string; met: boolean }[];
  gaps?: string[];
}

const num = (v: unknown, d = 0) => (typeof v === "number" && !Number.isNaN(v) ? Math.max(0, Math.min(1, v)) : d);
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Listings have a stable URL; posts are keyed by what's being hired for. */
function dedupKey(j: Job): string {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  if (j.source !== "linkedin_posts" && j.jobUrl) return `url:${j.jobUrl}`;
  return `${norm(j.company)}|${norm(j.title)}|${j.source === "linkedin_posts" ? j.posterUrl : ""}`;
}

function normalize(raw: any, source: string, keyword: string, foundAt: string): Job {
  const j: Job = {
    id: "",
    source,
    keyword,
    foundAt,
    title: str(raw.title) || "Untitled role",
    company: str(raw.company),
    location: str(raw.location) || "Not specified",
    workMode: ["remote", "hybrid", "onsite"].includes(raw.workMode) ? raw.workMode : "unknown",
    salaryRange: str(raw.salaryRange) || null,
    jobUrl: str(raw.jobUrl),
    applyUrl: str(raw.applyUrl),
    jobDescription: str(raw.jobDescription),
    recruiterName: str(raw.recruiterName),
    recruiterEmail: str(raw.recruiterEmail),
    recruiterUrl: str(raw.recruiterUrl),
    posterName: str(raw.posterName),
    posterHeadline: str(raw.posterHeadline),
    posterUrl: str(raw.posterUrl),
    postContent: str(raw.postContent),
    postUrl: str(raw.postUrl),
    fitScore: num(raw.fitScore),
    stackMatch: num(raw.stackMatch),
    seniorityMatch: ["exact", "close", "mismatch"].includes(raw.seniorityMatch) ? raw.seniorityMatch : "close",
    urgency: ["high", "medium", "low"].includes(raw.urgency) ? raw.urgency : "medium",
    reasoning: str(raw.reasoning),
    draftMessage: str(raw.draftMessage),
    domain: str(raw.domain),
    domainMatch: num(raw.domainMatch),
    domainFit: num(raw.domainFit, num(raw.domainMatch)),
    roleFit: num(raw.roleFit),
    seniorityFit: num(raw.seniorityFit),
    locationFit: num(raw.locationFit, 1),
    mustHaves: Array.isArray(raw.mustHaves) ? raw.mustHaves.filter((m: any) => m && typeof m.requirement === "string").map((m: any) => ({ requirement: m.requirement, met: m.met === true })) : [],
    gaps: Array.isArray(raw.gaps) ? raw.gaps.filter((g: any) => typeof g === "string") : [],
  };
  j.id = hashKey(dedupKey(j));
  return j;
}

function mergeRun(runDir: string): void {
  const config = readJson<any>(dataPath("search.json"), {});
  const minFit = typeof config.min_fit_score === "number" ? config.min_fit_score : 0.3;
  const seen = readJson<Seen>(SEEN_FILE, {});
  const store = readJson<{ jobs: Job[] }>(JOBS_FILE, { jobs: [] });
  const byId = new Map(store.jobs.map((j) => [j.id, j]));
  const now = new Date().toISOString();

  const batchFiles = readdirSync(runDir).filter((f) => /^batch-\d+\.json$/.test(f)).sort();
  let added = 0, updated = 0, belowCut = 0;
  const unscored: string[] = [];

  for (const bf of batchFiles) {
    const id = bf.match(/\d+/)![0];
    const scoredFile = path.join(runDir, `scored-${id}.json`);
    if (!existsSync(scoredFile)) {
      unscored.push(bf);
      continue;
    }
    const batch = readJson<any>(path.join(runDir, bf), { items: [] });
    const itemByKey = new Map<string, any>(batch.items.map((it: any) => [it.key, it]));
    let scored: any[];
    try {
      const parsed = JSON.parse(readFileSync(scoredFile, "utf-8"));
      scored = Array.isArray(parsed) ? parsed : parsed.jobs || [];
    } catch (err) {
      console.log(`  ${path.basename(scoredFile)} is not valid JSON (${(err as Error).message}) — skipped; fix or re-score it.`);
      unscored.push(bf);
      continue;
    }

    for (const raw of scored) {
      const item = itemByKey.get(raw.blockKey) || batch.items[0];
      const job = normalize(raw, item?.source || "unknown", item?.keyword || "", now);
      if (job.fitScore < minFit) {
        belowCut++;
        continue;
      }
      const prev = byId.get(job.id);
      if (!prev) {
        byId.set(job.id, job);
        added++;
      } else if (job.fitScore >= prev.fitScore) {
        byId.set(job.id, { ...job, foundAt: prev.foundAt });
        updated++;
      }
    }
    for (const it of batch.items) seen[it.key] = now;
  }

  const jobs = [...byId.values()];
  writeJson(JOBS_FILE, { updatedAt: now, jobs });
  writeJson(SEEN_FILE, seen);

  console.log(`Merged ${batchFiles.length - unscored.length}/${batchFiles.length} batches: ${added} new jobs, ${updated} updated, ${belowCut} below the ${minFit} fit cut-off.`);
  console.log(`jobs.json now holds ${jobs.length} jobs.`);
  if (unscored.length) console.log(`Not merged (no valid scored file): ${unscored.join(", ")}`);
}

function buildSite(): void {
  const profile = readJson<any>(dataPath("profile.json"), {});
  const store = readJson<{ updatedAt?: string; jobs: Job[] }>(JOBS_FILE, { jobs: [] });
  const name = String(profile.name || "").trim();
  const siteDir = dataPath("site");
  mkdirSync(siteDir, { recursive: true });

  const template = readFileSync(path.join(SKILL_DIR, "templates", "dashboard.html"), "utf-8");
  const title = (name ? `${name}'s Job Leads` : "Job Leads").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  writeFileSync(path.join(siteDir, "index.html"), template.replaceAll("__PAGE_TITLE__", title));

  const jobs = [...store.jobs].sort((a, b) => b.foundAt.localeCompare(a.foundAt) || b.fitScore - a.fitScore);
  const data = {
    name,
    updatedAt: store.updatedAt || new Date().toISOString(),
    domains: Array.isArray(profile.domain) ? profile.domain : [],
    jobs,
  };
  writeJson(path.join(siteDir, "jobs.json"), data);

  // Self-contained copy that opens straight from disk (no publishing needed).
  const inline = `<meta charset="utf-8">\n<script>window.__JOBS__ = ${JSON.stringify(data).replace(/</g, "\\u003c")};</script>\n`;
  const offlineFile = dataPath("dashboard-offline.html");
  writeFileSync(offlineFile, inline + template.replaceAll("__PAGE_TITLE__", title));

  console.log(`Site written to ${siteDir} (${jobs.length} jobs).`);
  console.log(`SITE_DIR=${siteDir}`);
  console.log(`OFFLINE_DASHBOARD=${offlineFile}`);
}

const arg = process.argv[2];
if (!arg) {
  console.error("Usage: npm run merge -- <runDir>   |   npm run site");
  process.exit(1);
}
if (arg !== "--site-only") mergeRun(path.resolve(arg));
buildSite();
