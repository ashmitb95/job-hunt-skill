/**
 * crawl.ts — collect raw job listings from every enabled source.
 *
 * Does NOT score anything. It writes the unseen, pre-filtered listings to
 * <data>/raw/<runId>/batch-NNN.json; Claude scores those (see
 * reference/scoring.md) and merge.ts folds the results into jobs.json.
 *
 * Usage (from any folder; SKILL = this skill's folder):
 *   npm --prefix SKILL run -s login                # open each enabled site to log in; close the window when done
 *   npm --prefix SKILL run -s crawl                # full crawl
 *   npm --prefix SKILL run -s crawl -- --quick     # 1 search per source, shallow — smoke test
 *   npm --prefix SKILL run -s crawl -- --only linkedin_jobs,himalayas
 *   npm --prefix SKILL run -s crawl -- --only linkedin_posts --keyword "hiring react developer"   # test one search
 *   npm --prefix SKILL run -s crawl -- --max 2     # cap searches per source
 *
 * Sources: linkedin_posts, linkedin_jobs, naukri, hirist (browser; need login)
 *          himalayas, remotecom, yc, careers         (plain HTTP; no login)
 */

import { mkdirSync, writeFileSync } from "fs";
import path from "path";
import type { Page } from "playwright";

import {
  launchBrowser,
  isLinkedInLoggedIn,
  buildContentExtractJs,
  buildJobsExtractJs,
  buildNaukriExtractJs,
  buildHiristExtractJs,
  buildContentSearchUrl,
  buildJobsSearchUrl,
  buildNaukriSearchUrl,
  buildHiristSearchUrl,
} from "./lib/browser";
import {
  fetchHimalayas,
  fetchRemoteCom,
  fetchYcJobs,
  fetchGreenhouse,
  fetchLever,
  fetchWorkday,
  enrichWorkday,
  toBlock,
  type ApiJob,
  type WorkdayBoard,
} from "./lib/api-sources";
import { DATA_DIR, dataPath, readJson, writeJson, hashKey, absUrl, SEEN_FILE, type Seen } from "./lib/store";

const BROWSER_SOURCES = ["linkedin_posts", "linkedin_jobs", "naukri", "hirist"] as const;
const API_SOURCES = ["himalayas", "remotecom", "yc", "careers"] as const;

/** How Claude should read a batch — each kind of card needs slightly different extraction. */
const SCORE_MODE: Record<string, "post" | "listing" | "board" | "api"> = {
  linkedin_posts: "post",
  linkedin_jobs: "listing",
  naukri: "board",
  hirist: "board",
  himalayas: "api",
  remotecom: "api",
  yc: "api",
  careers: "api",
};

const LOGIN_URLS: Record<string, string> = {
  linkedin: "https://www.linkedin.com/login",
  naukri: "https://www.naukri.com/nlogin/login",
  hirist: "https://www.hirist.tech/",
};

const BATCH_SIZE = 25;

interface Block {
  jobUrl?: string;
  profileUrl?: string;
  cardText: string;
  links: { text: string; href: string }[];
}

interface Item {
  key: string;
  source: string;
  keyword: string;
  block: Block;
}

interface SearchTask {
  source: (typeof BROWSER_SOURCES)[number];
  keyword: string;
  url: string;
  extractJs: string;
}

interface ApiTask {
  source: (typeof API_SOURCES)[number];
  keyword: string;
  fetch: () => Promise<ApiJob[]>;
  enrich?: (job: ApiJob) => Promise<ApiJob>; // fill in details before the location check
  locationPattern?: RegExp; // company boards list roles worldwide
}

// ───── args + config ─────

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const quick = flag("--quick");
const maxSearches = opt("--max") ? Number(opt("--max")) : undefined;
const singleKeyword = opt("--keyword");
const only = opt("--only")?.split(",").map((s) => s.trim()).filter(Boolean);

const config = readJson<any>(dataPath("search.json"), null);
if (!config) {
  console.error(`No search config at ${dataPath("search.json")}. Run the skill's setup step first.`);
  process.exit(1);
}
const sources = config.sources || {};
const quickCfg = config.quick || { max_per_run: 1, max_scrolls: 2, search_delay_ms: 2000 };
const delayMs = quick ? quickCfg.search_delay_ms ?? 2000 : config.search_delay_ms ?? 5000;

const enabled = (name: string) => {
  if (only) return only.includes(name);
  return sources[name]?.enabled === true;
};
const perRun = (cfg: any, fallback: number) => maxSearches || (quick ? quickCfg.max_per_run ?? 1 : cfg?.max_per_run ?? fallback);
const scrolls = (cfg: any, fallback: number) => (quick ? quickCfg.max_scrolls ?? 2 : cfg?.max_scrolls ?? fallback);

// Drop clearly under-level / junk cards before Claude ever sees them.
const JUNK_PATTERN = new RegExp(
  config.prefilter_exclude || "\\b(intern(ship)?|fresher|trainee|entry[ -]?level|fresh graduate)\\b",
  "i",
);
// API listings carry full descriptions, so level checks run on the title only.
const OVER_LEVEL_PATTERN = new RegExp(config.api_title_filter?.over_level || "\\b(director|vice president|vp|head of|chief)\\b", "i");
// Whole-word match (plural allowed): "market" shouldn't match "Marketing".
const wordPattern = (kws: string[]) => new RegExp(`\\b(${kws.join("|")})s?\\b`, "i");
const titleInclude = config.api_title_filter?.include?.length ? wordPattern(config.api_title_filter.include) : null;
const titleExclude = config.api_title_filter?.exclude?.length ? wordPattern(config.api_title_filter.exclude) : null;

// ───── keys ─────

/** Stable key for a raw block, used to skip listings already scored on an earlier run. */
function blockKey(source: string, b: Block): string {
  if (b.jobUrl) {
    const li = b.jobUrl.match(/\/jobs\/view\/(\d+)/);
    return hashKey(li ? `linkedin-job:${li[1]}` : `url:${b.jobUrl}`);
  }
  // Posts have no stable URL. Strip digits/bullets so "2h •" vs "1d •" doesn't change the key.
  const text = b.cardText.replace(/[\d\s•·]+/g, " ").trim().slice(0, 200);
  return hashKey(`post:${b.profileUrl || ""}|${text}`);
}

function normalizeBlock(source: string, b: Block): Block {
  return {
    ...b,
    ...(b.jobUrl !== undefined ? { jobUrl: absUrl(b.jobUrl, source) } : {}),
    ...(b.profileUrl !== undefined ? { profileUrl: absUrl(b.profileUrl, source) } : {}),
    links: (b.links || []).map((l) => ({ text: l.text, href: absUrl(l.href, source) })),
  };
}

// ───── task building ─────

function buildSearchTasks(): SearchTask[] {
  const tasks: SearchTask[] = [];
  const kws = (cfg: any, fallback: number): string[] =>
    singleKeyword ? [singleKeyword] : (cfg?.keywords || []).slice(0, perRun(cfg, fallback));

  if (enabled("linkedin_posts")) {
    const cfg = sources.linkedin_posts;
    const js = buildContentExtractJs(scrolls(cfg, 4));
    for (const kw of kws(cfg, 4)) tasks.push({ source: "linkedin_posts", keyword: kw, url: buildContentSearchUrl(kw), extractJs: js });
  }
  if (enabled("linkedin_jobs")) {
    const cfg = sources.linkedin_jobs;
    const js = buildJobsExtractJs(scrolls(cfg, 8));
    const pages = quick ? 1 : cfg?.max_pages ?? 1;
    for (const kw of kws(cfg, 4)) {
      for (let pg = 1; pg <= pages; pg++) {
        tasks.push({ source: "linkedin_jobs", keyword: pg > 1 ? `${kw} (p${pg})` : kw, url: buildJobsSearchUrl(kw, cfg?.filters, pg), extractJs: js });
      }
    }
  }
  if (enabled("naukri")) {
    const cfg = sources.naukri;
    const js = buildNaukriExtractJs();
    const pages = quick ? 1 : cfg?.max_pages ?? 2;
    for (const kw of kws(cfg, 3)) {
      for (let pg = 1; pg <= pages; pg++) {
        tasks.push({ source: "naukri", keyword: pg > 1 ? `${kw} (p${pg})` : kw, url: buildNaukriSearchUrl(kw, cfg?.filters, pg), extractJs: js });
      }
    }
  }
  if (enabled("hirist")) {
    const cfg = sources.hirist;
    const js = buildHiristExtractJs(scrolls(cfg, 3));
    for (const kw of kws(cfg, 3)) tasks.push({ source: "hirist", keyword: kw, url: buildHiristSearchUrl(kw), extractJs: js });
  }
  return tasks;
}

function buildApiTasks(): ApiTask[] {
  const tasks: ApiTask[] = [];
  const lim = <T>(arr: T[] = []) => arr.slice(0, quick ? 1 : maxSearches || arr.length);

  if (enabled("himalayas")) {
    const cfg = sources.himalayas || {};
    for (const kw of singleKeyword ? [singleKeyword] : lim<string>(cfg.keywords)) {
      tasks.push({ source: "himalayas", keyword: kw, fetch: () => fetchHimalayas(kw, quick ? 1 : cfg.max_pages || 1, cfg.country) });
    }
  }
  if (enabled("remotecom")) {
    const cfg = sources.remotecom || {};
    for (const kw of singleKeyword ? [singleKeyword] : lim<string>(cfg.keywords)) {
      tasks.push({ source: "remotecom", keyword: kw, fetch: () => fetchRemoteCom(kw, cfg.country) });
    }
  }
  if (enabled("yc")) {
    for (const p of lim<string>(sources.yc?.paths)) tasks.push({ source: "yc", keyword: p, fetch: () => fetchYcJobs(p) });
  }
  if (enabled("careers")) {
    const cfg = sources.careers || {};
    const locationPattern = cfg.location_pattern ? new RegExp(cfg.location_pattern, "i") : undefined;
    for (const token of lim<string>(cfg.greenhouse)) {
      tasks.push({ source: "careers", keyword: token, fetch: () => fetchGreenhouse(token), locationPattern });
    }
    for (const b of lim<{ token: string; name: string }>(cfg.lever)) {
      tasks.push({ source: "careers", keyword: b.name, fetch: () => fetchLever(b.token, b.name), locationPattern });
    }
    for (const b of lim<WorkdayBoard>(cfg.workday)) {
      for (const q of lim<string>(cfg.workday_search)) {
        tasks.push({
          source: "careers",
          keyword: `${b.name}: ${q}`,
          fetch: () => fetchWorkday(b, q, quick ? 20 : 40),
          enrich: (j) => enrichWorkday(b, j),
          locationPattern,
        });
      }
    }
  }
  return tasks;
}

// ───── login mode ─────

async function login(): Promise<void> {
  const sites = new Set<string>();
  if (enabled("linkedin_posts") || enabled("linkedin_jobs")) sites.add("linkedin");
  if (enabled("naukri")) sites.add("naukri");
  if (enabled("hirist")) sites.add("hirist");
  if (sites.size === 0) {
    console.log("No browser sources are enabled — nothing to log in to.");
    return;
  }

  const { context, page } = await launchBrowser(dataPath("browser-profile"));
  const list = [...sites];
  await page.goto(LOGIN_URLS[list[0]]);
  for (const site of list.slice(1)) await (await context.newPage()).goto(LOGIN_URLS[site]);

  console.log(`Opened login pages for: ${list.join(", ")}`);
  console.log("Log in to each tab, then CLOSE THE BROWSER WINDOW. Logins are saved for future crawls.");
  await new Promise<void>((resolve) => context.on("close", () => resolve()));
  console.log("Browser closed — logins saved.");
}

// ───── crawl ─────

async function runSearch(page: Page, task: SearchTask, debugDir: string, n: number): Promise<Item[]> {
  await page.goto(task.url, { waitUntil: "domcontentloaded", timeout: 20000 });
  await page.waitForTimeout(4000);
  const parsed = JSON.parse((await page.evaluate(`(${task.extractJs})()`)) as string);
  const blocks: Block[] = parsed.blocks || [];

  if (blocks.length === 0) {
    // Most likely the site changed its markup or showed a login/captcha wall.
    mkdirSync(debugDir, { recursive: true });
    const shot = path.join(debugDir, `${String(n).padStart(2, "0")}-${task.source}.png`);
    await page.screenshot({ path: shot, fullPage: false }).catch(() => {});
    const html = await page.content().catch(() => "");
    if (html) writeFileSync(shot.replace(/\.png$/, ".html"), html);
    console.log(`    0 blocks — screenshot saved to ${shot} (page HTML beside it)`);
  }

  return blocks
    .filter((b) => !JUNK_PATTERN.test(b.cardText || ""))
    .map((b) => normalizeBlock(task.source, b))
    .map((b) => ({ key: blockKey(task.source, b), source: task.source, keyword: task.keyword, block: b }));
}

async function runApiTask(task: ApiTask): Promise<Item[]> {
  const fetched = await task.fetch();
  const relevant = fetched.filter(
    (j) =>
      j.url &&
      (!titleInclude || titleInclude.test(j.title)) &&
      !titleExclude?.test(j.title) &&
      !JUNK_PATTERN.test(j.title) &&
      !OVER_LEVEL_PATTERN.test(j.title),
  );
  const out: Item[] = [];
  for (let j of relevant) {
    const block = toBlock(j) as Block;
    const key = blockKey(task.source, block);
    if (seen[key]) continue; // skip before the (slow) Workday detail call
    if (task.enrich) {
      j = await task.enrich(j);
      await new Promise((r) => setTimeout(r, 500));
    }
    if (task.locationPattern && !task.locationPattern.test(j.location)) continue;
    out.push({ key, source: task.source, keyword: task.keyword, block: toBlock(j) as Block });
  }
  console.log(`    ${fetched.length} listings → ${relevant.length} matching title filter → ${out.length} kept`);
  return out;
}

const seen = readJson<Seen>(SEEN_FILE, {});

async function crawl(): Promise<void> {
  const runId = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const runDir = dataPath("raw", runId);
  const debugDir = path.join(runDir, "debug");

  const searchTasks = buildSearchTasks();
  const apiTasks = buildApiTasks();
  console.log(`=== Crawl ${runId} ${quick ? "[QUICK]" : ""} ===`);
  console.log(`Data dir: ${DATA_DIR}`);
  console.log(`Browser searches: ${searchTasks.length} | HTTP searches: ${apiTasks.length}`);
  if (searchTasks.length + apiTasks.length === 0) {
    console.log("Nothing enabled. Turn sources on in search.json (or pass --only).");
    return;
  }

  const items: Item[] = [];
  const errors: string[] = [];
  const perSource: Record<string, number> = {};

  if (searchTasks.length > 0) {
    const { page, close } = await launchBrowser(dataPath("browser-profile"));
    try {
      let tasks = searchTasks;
      if (tasks.some((t) => t.source.startsWith("linkedin")) && !(await isLinkedInLoggedIn(page))) {
        const msg = "LinkedIn is not logged in — skipped LinkedIn sources. Run the login step first (npm run login).";
        console.log(msg);
        errors.push(msg);
        tasks = tasks.filter((t) => !t.source.startsWith("linkedin"));
      }
      for (let i = 0; i < tasks.length; i++) {
        const t = tasks[i];
        console.log(`[${i + 1}/${tasks.length}] [${t.source}] ${t.keyword}`);
        try {
          const found = await runSearch(page, t, debugDir, i + 1);
          console.log(`    ${found.length} blocks`);
          items.push(...found);
        } catch (err) {
          const msg = `[${t.source}] "${t.keyword}" failed: ${(err as Error).message}`;
          console.log(`    ERROR: ${msg}`);
          errors.push(msg);
        }
        if (i < tasks.length - 1) await page.waitForTimeout(delayMs);
      }
    } finally {
      await close();
    }
  }

  for (let i = 0; i < apiTasks.length; i++) {
    const t = apiTasks[i];
    console.log(`[api ${i + 1}/${apiTasks.length}] [${t.source}] ${t.keyword}`);
    try {
      items.push(...(await runApiTask(t)));
    } catch (err) {
      const msg = `[${t.source}] "${t.keyword}" failed: ${(err as Error).message}`;
      console.log(`    ERROR: ${msg}`);
      errors.push(msg);
    }
  }

  // Drop listings scored on earlier runs and duplicates within this run
  // (the same listing often matches several keywords).
  const unique = new Map<string, Item>();
  for (const it of items) if (!seen[it.key] && !unique.has(it.key)) unique.set(it.key, it);
  const fresh = [...unique.values()];
  for (const it of fresh) perSource[it.source] = (perSource[it.source] || 0) + 1;

  // Batch by score mode — each mode has its own extraction rules.
  const batches: string[] = [];
  const byMode = new Map<string, Item[]>();
  for (const it of fresh) {
    const mode = SCORE_MODE[it.source];
    if (!byMode.has(mode)) byMode.set(mode, []);
    byMode.get(mode)!.push(it);
  }
  let n = 0;
  for (const [mode, list] of byMode) {
    for (let i = 0; i < list.length; i += BATCH_SIZE) {
      const id = String(++n).padStart(3, "0");
      const file = path.join(runDir, `batch-${id}.json`);
      writeJson(file, { runId, batch: id, scoreMode: mode, items: list.slice(i, i + BATCH_SIZE) });
      batches.push(file);
    }
  }

  const summary = { runId, runDir, collected: items.length, newToScore: fresh.length, perSource, batches, errors };
  writeJson(path.join(runDir, "run.json"), summary);

  console.log("\n=== Crawl complete ===");
  console.log(`Collected ${items.length} blocks, ${fresh.length} new to score in ${batches.length} batch file(s).`);
  for (const [s, c] of Object.entries(perSource)) console.log(`  ${s}: ${c}`);
  if (errors.length) {
    console.log(`Errors (${errors.length}):`);
    for (const e of errors) console.log(`  - ${e}`);
  }
  console.log(`\nRUN_DIR=${runDir}`);
}

(flag("--login") ? login() : crawl()).catch((err) => {
  console.error("Crawl failed:", err);
  process.exit(1);
});
