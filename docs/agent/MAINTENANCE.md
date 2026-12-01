# How it works, and how to fix or extend it (for the agent)

## Pipeline

```
crawl ──► DATA/raw/<runId>/batch-NNN.json ──► you score (reference/scoring.md) ──► scored-NNN.json
                                                                                        │
job page ◄── publish DATA/site/{index.html, jobs.json} ◄── merge ◄──────────────────────┘
                                              └──► DATA/dashboard-offline.html (no-publish fallback)
```

| File | Role |
|---|---|
| `src/crawl.ts` | Builds searches from `search.json` and runs the browser sources in one persistent Chromium (`DATA/browser-profile`). Fetches the HTTP sources. Pre-filters junk, drops listings already in `seen.json`, writes batches of 25 grouped by score mode. On 0 results it saves a screenshot and the page HTML to `raw/<runId>/debug/`. |
| `src/lib/browser.ts` | In-page extractors (ES5 strings) and URL builders for LinkedIn posts, LinkedIn Jobs, Naukri and Hirist. |
| `src/lib/api-sources.ts` | Fetchers for Himalayas, Remote.com, YC, Greenhouse, Lever and Workday. |
| `src/merge.ts` | Upserts scored jobs into `jobs.json` (dedupe; keeps the higher score; keeps the first `foundAt`) and marks batch items as seen. Writes `site/` and the offline page. |
| `src/doctor.ts` | Read-only health check. |
| `reference/scoring.md` | The scoring rubric and output schema. |
| `templates/dashboard.html` | The job page. It loads `./jobs.json`, or `window.__JOBS__` in the offline copy. |
| `templates/*.example.json` | Shapes for `profile.json` and `search.json`. |

### Data formats

- **Batch**: `{ runId, batch, scoreMode: "post"|"listing"|"board"|"api", items: [{ key, source, keyword, block: { jobUrl? | profileUrl?, cardText, links[] } }] }`
- **Scored**: a JSON array of job objects; see the table in `reference/scoring.md`. `blockKey` links each one back to its item.
- **jobs.json**: `{ updatedAt, jobs: [ {id, source, keyword, foundAt, …scored fields} ] }`. The `id` is a hash of the dedupe key: the job URL for listings, or company|title|poster for posts.
- **seen.json**: `{ <item key>: <ISO date> }`. Delete it to rescore everything.

### Keys and dedupe

- **Item key** (crawl): a LinkedIn job ID, else the job URL. For posts, the poster URL plus the first 200 characters of text, with digits stripped so "2h ago" doesn't change it.
- **Job id** (merge): one listing seen through several keywords or sources collapses into one job.

## Fixing a broken source

The usual sign is `0 blocks` on a page that, in the screenshot, clearly shows results.

1. Open `raw/<runId>/debug/NN-<source>.png` and `.html`.
2. Find the extractor in `src/lib/browser.ts`:

   | Source | Function | Anchors on |
   |---|---|---|
   | linkedin_posts | `buildContentExtractJs` | `h2/h3` with text "Feed post"; falls back to `a[href*="/in/"]` walking up to the card |
   | linkedin_jobs | `buildJobsExtractJs` | `li[data-occludable-job-id]` (virtualized: each one scrolled into view); falls back to `a[href*="/jobs/view/"]` |
   | naukri | `buildNaukriExtractJs` | `.srp-jobtuple-wrapper` and similar; falls back to `a[href*="/job-listings-"]` |
   | hirist | `buildHiristExtractJs` | `.job-card` and similar; falls back to `a[href*="/j/"]` |

3. Search the saved HTML for what now marks a result card. Prefer **stable hooks**: URL patterns in `href`, `data-*` attributes, ARIA labels and visible heading text. **Avoid** hashed class names like `_a1b2c3`, which change on every deploy. Keep the extractor ES5 (`var`, no arrow functions), because it's evaluated as a string inside the page.
4. Test one search: `npm --prefix SKILL run -s crawl -- --only <source> --keyword "<simple keyword>"`. You want a non-zero block count, and the `cardText` in the batch should hold the title, company and location.
5. Tell the user in one line, and suggest they share the fix with whoever maintains the repo.

HTTP sources: the fetchers in `src/lib/api-sources.ts` document the response shape they expect. `curl` the URL the fetcher builds, compare it with the parsing code, and adjust.

## Adding a source

- **A browser site:**
  1. Add an extractor returning `JSON.stringify({ blocks, scrolls, total })` and a URL builder in `browser.ts`.
  2. Register it in `buildSearchTasks()` and `SCORE_MODE` in `crawl.ts` (`"listing"` or `"board"` for job cards).
  3. Add its login page to `LOGIN_URLS` if it needs one, and to `SOURCE_BASE` in `store.ts` if its links are relative.
  4. Add a config block (with an `about` line) to `templates/search.example.json` and the user's `search.json`.
  5. Add it to `loginSources` in `doctor.ts` if it needs a login.
- **An HTTP site:** add a fetcher returning `ApiJob[]` in `api-sources.ts`, register it in `buildApiTasks()` and `SCORE_MODE` (`"api"`), and add a config block.

## Changing the job page

Edit `templates/dashboard.html`, then run `npm --prefix SKILL run -s site` and republish to the URL in `DATA/artifact.json`. Rules that matter:

- Every scraped value goes in through `textContent` (the `h()` helper).
- Links pass through `safeUrl()`, which allows `https:` only.
- Colors come from the CSS tokens, which are defined for both light and dark.

## Updating the skill

`cd SKILL && git pull && npm install` (or replace the folder from a new ZIP). User data in `DATA` is never touched. If `templates/search.example.json` gained new sources, offer to add them to the user's `search.json`.
