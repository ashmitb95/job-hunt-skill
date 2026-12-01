/**
 * store.ts — where the user's data lives, plus small JSON/key helpers.
 *
 * Everything personal stays in the data dir (default ~/job-hunt, override with
 * JOB_HUNT_DIR), never in the skill folder, so `git pull` on the skill is safe.
 *
 *   profile.json      candidate profile (generated from the résumé)
 *   resume.md         résumé as text — the scoring source of truth
 *   search.json       which sources run and with what keywords
 *   browser-profile/  saved logins for the crawl browser
 *   seen.json         listings already scored (skipped next time)
 *   jobs.json         every matched job so far
 *   raw/<runId>/      one crawl: batch-NNN.json in, scored-NNN.json out
 *   site/             index.html + jobs.json, published as the artifact
 */

import { createHash } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import os from "os";
import path from "path";

export const DATA_DIR = path.resolve(process.env.JOB_HUNT_DIR || path.join(os.homedir(), "job-hunt"));
export const SKILL_DIR = path.resolve(__dirname, "..", "..");

export const dataPath = (...parts: string[]) => path.join(DATA_DIR, ...parts);

export function readJson<T>(file: string, fallback: T): T {
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, "utf-8")) as T;
}

export function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}

export function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}

const SOURCE_BASE: Record<string, string> = {
  linkedin_posts: "https://www.linkedin.com",
  linkedin_jobs: "https://www.linkedin.com",
  naukri: "https://www.naukri.com",
  hirist: "https://www.hirist.tech",
};

/** Make a scraped href absolute for its source, so links work outside the site. */
export function absUrl(href: string, source: string): string {
  if (!href) return "";
  if (/^https?:\/\//.test(href)) return href;
  if (href.startsWith("//")) return "https:" + href;
  const base = SOURCE_BASE[source] || "";
  return base && href.startsWith("/") ? base + href : href;
}

/** Seen-listing map: key → ISO date it was scored. */
export type Seen = Record<string, string>;
export const SEEN_FILE = dataPath("seen.json");
export const JOBS_FILE = dataPath("jobs.json");
