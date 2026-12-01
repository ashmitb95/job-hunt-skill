# job-hunt

Finds jobs that fit your résumé. It searches LinkedIn and other job sites, rates every listing against your experience, drafts messages to the people hiring, and shows it all on a private job page.

It's a skill for **Claude Code**: Claude does the installing, searching and fixing, and you talk to it in plain English.

## Start here

| You are… | Read |
|---|---|
| **The person looking for a job** | [docs/GETTING-STARTED.md](docs/GETTING-STARTED.md), then [docs/HELP.md](docs/HELP.md) whenever you need it |
| **Claude, or another AI agent** installing it | [docs/agent/INSTALL.md](docs/agent/INSTALL.md) |
| **Claude, or another AI agent** using it | [SKILL.md](SKILL.md), plus [docs/agent/COACHING.md](docs/agent/COACHING.md) before talking to the user |
| Fixing or extending it | [docs/agent/MAINTENANCE.md](docs/agent/MAINTENANCE.md) and [docs/agent/TROUBLESHOOTING.md](docs/agent/TROUBLESHOOTING.md) |

The fastest way to start is to paste this into Claude Code:

> Please install the job-hunt skill from https://github.com/ashmitb95/job-hunt-skill. Follow the instructions in its `docs/agent/INSTALL.md`, then set it up for me. I'm not technical, so please do everything you can yourself and walk me through anything you need from me, one step at a time.

## What's in here

```
SKILL.md                  the agent's instructions (setup, run, routing)
docs/GETTING-STARTED.md   for the job seeker: what to expect, step by step
docs/HELP.md              for the job seeker: things to say, common situations
docs/agent/               for the agent: install, coaching, troubleshooting, maintenance
reference/scoring.md      how each job gets rated against the résumé
src/                      the search code (crawl, merge, doctor)
templates/                the job page, plus example settings
```

Your personal data (résumé, settings, saved logins, found jobs) lives in `~/job-hunt/`, outside this folder, so updating the skill never touches it.

> **LinkedIn account safety:** this searches LinkedIn while logged in as you. The defaults keep the number of searches small. Run it once a day at most.
