/**
 * api-sources.ts — Job sources fetched over plain HTTP (no browser, no login).
 *
 *   himalayas  — remote-first board; `country` (ISO-2, e.g. IN) keeps only roles open to that country
 *   remotecom  — Remote.com's job board (EOR provider); `country` (ISO-3, e.g. IND) filter
 *   yc         — Y Combinator job board (ycombinator.com/jobs)
 *   careers    — company ATS boards (Greenhouse, Lever, Workday) for a watchlist
 *
 * Each fetcher returns normalized ApiJob records; crawl.ts turns them into
 * scoring blocks. Endpoint shapes were verified live on 2026-09-14 — if one
 * starts failing, the site changed its response; fix the parsing here.
 */

export type ApiSource = "himalayas" | "remotecom" | "yc" | "careers";

export interface ApiJob {
  source: ApiSource;
  url: string; // canonical listing URL — also the dedup key
  title: string;
  company: string;
  location: string; // human-readable, includes eligibility (e.g. "Remote — India")
  workMode?: "remote" | "hybrid" | "onsite";
  postedAt?: string;
  salary?: string;
  description?: string;
}

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getText(url: string, init: RequestInit = {}): Promise<string> {
  const res = await fetch(url, { ...init, headers: { "User-Agent": UA, ...(init.headers || {}) } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${url}`);
  return res.text();
}

async function getJson<T = any>(url: string, init: RequestInit = {}): Promise<T> {
  return JSON.parse(await getText(url, { ...init, headers: { Accept: "application/json", ...(init.headers || {}) } }));
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

export function htmlToText(html: string, max = 1500): string {
  return decodeEntities(
    html
      .replace(/<(br|\/p|\/li|\/h\d)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim()
    .slice(0, max);
}

// ───── Himalayas ─────
// Terms: link back to the Himalayas listing and name Himalayas as the source —
// we store applicationLink (a himalayas.app URL) and label the source.

export async function fetchHimalayas(keyword: string, pages: number, country?: string): Promise<ApiJob[]> {
  const out: ApiJob[] = [];
  for (let page = 1; page <= pages; page++) {
    const countryParam = country ? `&country=${encodeURIComponent(country)}` : "";
    const url = `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(keyword)}${countryParam}&sort=recent&page=${page}`;
    const data = await getJson<{ jobs?: any[] }>(url);
    const jobs = data.jobs || [];
    for (const j of jobs) {
      const restrictions: string[] = Array.isArray(j.locationRestrictions) ? j.locationRestrictions : [];
      const salary = j.minSalary && j.maxSalary ? `${j.currency || ""} ${j.minSalary}-${j.maxSalary} ${j.salaryPeriod || ""}`.trim() : undefined;
      out.push({
        source: "himalayas",
        url: j.applicationLink || j.guid,
        title: j.title,
        company: j.companyName,
        location: `Remote — ${restrictions.length ? restrictions.join(", ") : "Worldwide"}`,
        workMode: "remote",
        postedAt: j.pubDate ? new Date(j.pubDate * 1000).toISOString().slice(0, 10) : undefined,
        salary,
        description: htmlToText(j.description || j.excerpt || ""),
      });
    }
    if (jobs.length < 20) break; // last page
    await delay(1500); // Himalayas rate-limits (429) aggressive clients
  }
  return out;
}

// ───── Remote.com job board ─────
// No JSON API: listings live in the Next.js RSC payload (self.__next_f.push
// chunks). Each job is a JSON object starting {"status":"published","title":…}.

function extractJsonObjects(s: string, marker: string): any[] {
  const out: any[] = [];
  let from = 0;
  while (true) {
    const start = s.indexOf(marker, from);
    if (start === -1) break;
    let depth = 0;
    let inStr = false;
    let end = -1;
    for (let i = start; i < s.length; i++) {
      const c = s[i];
      if (inStr) {
        if (c === "\\") i++;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) {
        end = i;
        break;
      }
    }
    if (end === -1) break;
    try {
      out.push(JSON.parse(s.slice(start, end + 1)));
    } catch {
      // Not a complete object — skip it
    }
    from = end + 1;
  }
  return out;
}

export async function fetchRemoteCom(keyword: string, country?: string): Promise<ApiJob[]> {
  const countryParam = country ? `&country=${encodeURIComponent(country)}` : "";
  const url = `https://remote.com/jobs/all?query=${encodeURIComponent(keyword)}${countryParam}`;
  const html = await getText(url, { headers: { Accept: "text/html" } });
  const chunks = [...html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)];
  const payload = chunks.map((m) => JSON.parse(`"${m[1]}"`)).join("");

  const seen = new Set<string>();
  const out: ApiJob[] = [];
  for (const j of extractJsonObjects(payload, '{"status":"published","title":')) {
    if (!j.slug || seen.has(j.slug)) continue;
    seen.add(j.slug);
    const hl = j.hiringLocation || {};
    const eligible = hl.type === "location"
      ? (hl.includedLocations || []).map((l: any) => l?.value?.name).filter(Boolean).join(", ")
      : hl.type === "global" ? "Worldwide" : String(hl.type || "unspecified");
    const place = j.workplaceLocation?.type || "remote";
    out.push({
      source: "remotecom",
      url: j.applyUrl || `https://remote.com/jobs/${j.slug}`,
      title: j.title,
      company: j.companyProfile?.name || "",
      location: `${place === "remote" ? "Remote" : place} — hiring in: ${eligible}`,
      workMode: place === "remote" ? "remote" : place === "hybrid" ? "hybrid" : "onsite",
      postedAt: j.publishedAt?.slice(0, 10),
      description: [
        j.seniority?.length ? `Seniority: ${j.seniority.join(", ")}` : "",
        j.employmentType ? `Type: ${j.employmentType}` : "",
        j.department ? `Department: ${j.department}` : "",
      ].filter(Boolean).join(" · "),
    });
  }
  return out;
}

// ───── Y Combinator jobs ─────
// Role pages embed their listings as Inertia JSON in a data-page attribute.
// path examples: "operations/remote", "science", "marketing/remote"

export async function fetchYcJobs(path: string): Promise<ApiJob[]> {
  const html = await getText(`https://www.ycombinator.com/jobs/role/${path}`, { headers: { Accept: "text/html" } });
  const m = html.match(/data-page="([^"]+)"/);
  if (!m) throw new Error(`YC: no data-page payload on /jobs/role/${path}`);
  const postings: any[] = JSON.parse(decodeEntities(m[1]))?.props?.jobPostings || [];
  return postings.map((j) => ({
    source: "yc" as const,
    url: `https://www.ycombinator.com${j.url}`,
    title: j.title,
    company: `${j.companyName}${j.companyBatchName ? ` (YC ${j.companyBatchName})` : ""}`,
    location: j.location || "",
    workMode: /remote/i.test(j.location || "") ? ("remote" as const) : undefined,
    postedAt: j.createdAt ? `${j.createdAt} ago` : undefined, // relative text, e.g. "24 days"
    salary: j.salaryRange || undefined,
    description: [
      j.companyOneLiner,
      j.prettyRole ? `Role: ${j.prettyRole}` : "",
      j.minExperience ? `Experience: ${j.minExperience}` : "",
      j.type,
    ].filter(Boolean).join(" · "),
  }));
}

// ───── Company career boards (public ATS APIs) ─────

export async function fetchGreenhouse(token: string): Promise<ApiJob[]> {
  const data = await getJson<{ jobs?: any[] }>(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`);
  return (data.jobs || []).map((j) => {
    const offices = (j.offices || []).map((o: any) => o.location || o.name).filter(Boolean);
    const remote = (j.metadata || []).some((m: any) => /remote/i.test(m?.name || "") && m?.value === true);
    const location = [j.location?.name, ...offices].filter(Boolean).join(" / ");
    return {
      source: "careers" as const,
      url: j.absolute_url,
      title: j.title,
      company: j.company_name || token,
      location,
      workMode: remote || /remote/i.test(location) ? ("remote" as const) : undefined,
      postedAt: (j.first_published || j.updated_at || "").slice(0, 10) || undefined,
      // content is HTML-escaped twice
      description: htmlToText(decodeEntities(j.content || "")),
    };
  });
}

export async function fetchLever(token: string, company: string): Promise<ApiJob[]> {
  const data = await getJson<any[]>(`https://api.lever.co/v0/postings/${token}?mode=json`);
  return data.map((j) => {
    const locations: string[] = j.categories?.allLocations || [j.categories?.location].filter(Boolean);
    return {
      source: "careers" as const,
      url: j.hostedUrl,
      title: j.text,
      company,
      location: [locations.join(" / "), j.country].filter(Boolean).join(" · "),
      workMode: j.workplaceType === "remote" ? ("remote" as const) : j.workplaceType === "hybrid" ? ("hybrid" as const) : undefined,
      postedAt: j.createdAt ? new Date(j.createdAt).toISOString().slice(0, 10) : undefined,
      description: (j.descriptionPlain || "").slice(0, 1500),
    };
  });
}

export interface WorkdayBoard {
  name: string;
  host: string; // e.g. iqvia.wd1.myworkdayjobs.com
  tenant: string; // e.g. iqvia
  site: string; // e.g. IQVIA
}

// Workday's careers sites call this JSON endpoint themselves; it isn't a
// documented public API, so keep request volume low.
export async function fetchWorkday(board: WorkdayBoard, searchText: string, maxResults = 40): Promise<ApiJob[]> {
  const out: ApiJob[] = [];
  for (let offset = 0; offset < maxResults; offset += 20) {
    const data = await getJson<{ total?: number; jobPostings?: any[] }>(
      `https://${board.host}/wday/cxs/${board.tenant}/${board.site}/jobs`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appliedFacets: {}, limit: 20, offset, searchText }),
      }
    );
    const postings = data.jobPostings || [];
    for (const j of postings) {
      out.push({
        source: "careers",
        url: `https://${board.host}/${board.site}${j.externalPath}`,
        title: j.title,
        company: board.name,
        location: j.locationsText || "",
        workMode: /remote/i.test(j.locationsText || "") ? "remote" : undefined,
        postedAt: j.postedOn, // relative text, e.g. "Posted 3 Days Ago"
      });
    }
    if (postings.length < 20 || offset + 20 >= (data.total ?? 0)) break;
    await delay(1000);
  }
  return out;
}

/**
 * Search results only say "3 Locations" for multi-site roles; the detail call
 * gives the real locations (needed for the India/remote filter) and the JD.
 */
export async function enrichWorkday(board: WorkdayBoard, job: ApiJob): Promise<ApiJob> {
  const externalPath = job.url.slice(`https://${board.host}/${board.site}`.length);
  const data = await getJson<{ jobPostingInfo?: any }>(
    `https://${board.host}/wday/cxs/${board.tenant}/${board.site}${externalPath}`
  );
  const info = data.jobPostingInfo || {};
  const locations = [info.location, ...(info.additionalLocations || [])].filter(Boolean);
  return {
    ...job,
    location: locations.length ? locations.join(" / ") : job.location,
    workMode: /remote/i.test(locations.join(" ")) ? "remote" : job.workMode,
    postedAt: info.startDate || job.postedAt,
    description: htmlToText(info.jobDescription || ""),
  };
}

// ───── Normalization for scoring ─────

/** Render an ApiJob as a scoring block, same shape the browser extractors emit. */
export function toBlock(j: ApiJob): { jobUrl: string; cardText: string; links: never[] } {
  const lines = [
    j.title,
    j.company,
    `Location / eligibility: ${j.location || "not stated"}`,
    j.workMode ? `Work mode: ${j.workMode}` : "",
    j.postedAt ? `Posted: ${j.postedAt}` : "",
    j.salary ? `Salary: ${j.salary}` : "",
    j.description ? `\n${j.description}` : "",
  ];
  return { jobUrl: j.url, cardText: lines.filter(Boolean).join("\n").slice(0, 2000), links: [] };
}
