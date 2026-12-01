# Troubleshooting (for the agent)

Start every diagnosis with:

```bash
npm --prefix ~/.claude/skills/job-hunt run -s doctor
```

Then find the symptom below. The **Tell the user** column is plain-language wording; see [COACHING.md](COACHING.md) for the full scripts.

`SKILL` = the skill folder (normally `~/.claude/skills/job-hunt`). `DATA` = `~/job-hunt` unless `JOB_HUNT_DIR` is set.

## Install and environment

| Symptom | Cause | Fix | Tell the user |
|---|---|---|---|
| `node: command not found` right after installing via nvm | New shell doesn't have nvm loaded | Prefix commands with `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh";` | nothing |
| `Executable doesn't exist at …ms-playwright…` | Chromium not downloaded, or Playwright was updated | `cd SKILL && npx playwright install chromium` | "Downloading the search browser again, one minute." |
| `Cannot find module 'playwright'` / `tsx: not found` | `npm install` never ran (or a `git pull` added packages) | `cd SKILL && npm install` | nothing |
| Skill not offered in a new session | Folder isn't at `~/.claude/skills/job-hunt`, or `SKILL.md` isn't at its top level | Move the folder so `SKILL.md` sits directly inside `job-hunt/` | "Fixing where it's installed." |
| `No search config at …search.json` | Setup not done | SKILL.md → Setup | "We haven't finished setting up. A few quick questions." |

## Logging in

| Symptom | Cause | Fix | Tell the user |
|---|---|---|---|
| Crawl prints `LinkedIn is not logged in — skipped LinkedIn sources` | Never logged in, or LinkedIn expired the session | Run the login step (COACHING.md → *Logging in*), then `crawl -- --only linkedin_posts,linkedin_jobs` | "LinkedIn logged us out. Can you log in once more?" |
| The login window opens and closes instantly, or "profile in use" / `ProcessSingleton` errors | Another crawl or login window is still running on the same browser profile | Wait for it, or end it: macOS/Linux `pkill -f "job-hunt/browser-profile"`; Windows: end the Chromium processes in Task Manager (do it yourself with `taskkill` if you can identify them). Then retry | "A search window was still open in the background; I closed it." |
| "This browser or app may not be secure" on Google sign-in | Google blocks automated browsers | Coach them to set a LinkedIn password (COACHING.md) | Use that script |
| Login command never exits | User closed a tab, not the window | Ask them to close the whole window | "Please close the whole window, not just the tab." |

## Searching

| Symptom | Cause | Fix | Tell the user |
|---|---|---|---|
| `0 blocks — screenshot saved to …/debug/NN-source.png` | Login wall, captcha, or the site changed its layout | **Open the screenshot and look.** A login or verification page means redo the login step. A normal results page with listings means the extractor broke: see MAINTENANCE.md → *Fixing a broken source*. A "no results" page means the keyword is too narrow, so change it | Login: login script. Broken: "LinkedIn changed its page layout, so that search came back empty. I'm adjusting the search code." No results: say so and suggest broader keywords |
| LinkedIn page says "unusual activity", "temporarily restricted", or a commercial-use limit | Too many searches | **Stop LinkedIn sources** (`enabled: false`) for 3–7 days and lower `max_per_run`. Never try to get around it | "LinkedIn is asking us to slow down. I've paused LinkedIn for a few days to keep your account safe; the other sites still run." |
| `429` from Himalayas | Rate limit | Fewer keywords or `max_pages: 1`; retry later | nothing unless it repeats |
| `[remotecom] … failed` / `[yc] … no data-page payload` / Greenhouse or Lever `404` | Endpoint changed, or a wrong company token | Check the token on the company's careers page. If the fetcher itself is broken, see MAINTENANCE.md | "One of the job sites changed how it works; I'm skipping it for now." |
| Bash tool timeout during a crawl | Ran in the foreground (crawls take minutes) | Always run `crawl` and `login` with `run_in_background` | nothing |
| Crawl says `0 new to score` | Everything found was already scored on earlier runs | Normal. Run merge with `site` only if the page needs refreshing | "No new jobs since last time. Your page is up to date." |

## Results quality

| Symptom | Fix |
|---|---|
| Too few jobs | Broaden keywords (fewer words each), turn on more sources, set LinkedIn Jobs `date_posted` to `past_week`, raise `max_pages`, or lower `min_fit_score` to 0.25 |
| Many irrelevant jobs | Make keywords more specific, add `api_title_filter.exclude` words, tighten `target_roles`, raise `min_fit_score` to 0.4 |
| Wrong level (too junior / too senior) | Fix `seniority_range` and `target_roles` in the profile; for LinkedIn Jobs, `filters.experience_level` (`associate` / `senior`) |
| Wrong locations getting through | Rewrite `location.notes` as one explicit rule ("Only India, or remote open to India"), then rescore: delete `DATA/seen.json` and `DATA/jobs.json`, run again |
| User updated their résumé | Rewrite `resume.md` and update the profile, then rescore as above |

## Scoring, merging, publishing

| Symptom | Fix |
|---|---|
| merge says `scored-NNN.json is not valid JSON` | Re-score that batch, or repair the JSON, then run merge again (it's safe to repeat) |
| merge lists batches under `Not merged` | Their scored files are missing; score them and run merge again |
| Publish refused: a path outside the working directory | Copy `DATA/site/` into your scratchpad directory and publish from there |
| No Artifact tool in this session, or publishing fails | Open `DATA/dashboard-offline.html` for the user (COACHING.md → *Showing the result*) |
| Published page says "Couldn't load jobs.json" | The publish didn't include the data file. Republish with `files: {"jobs.json": …}` |
| `artifact.json` URL no longer works (deleted) | Remove `DATA/artifact.json` and publish as new |
