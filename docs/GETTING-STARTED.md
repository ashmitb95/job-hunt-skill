# Getting started

This finds jobs that fit your résumé. It searches LinkedIn and other job sites, reads every listing, rates how well each one matches you, and puts the best ones on a private web page. Hiring posts come with a message you can send to the person who posted.

**You don't need to be technical.** Claude does the work. You give it your résumé, answer a few questions and log in to LinkedIn once.

## What you need

- A Mac or Windows computer.
- **Claude Code**: Claude's app for working on your computer. If you don't have it yet, ask the friend who sent you this to help with this one step.
- Your résumé as a file (PDF or Word).
- Your LinkedIn email and password.

## Step 1: send Claude this message

Open Claude Code and paste this, exactly as it is:

> Please install the job-hunt skill from https://github.com/ashmitb95/job-hunt-skill. Follow the instructions in its `docs/agent/INSTALL.md`, then set it up for me. I'm not technical, so please do everything you can yourself and walk me through anything you need from me, one step at a time.

## Step 2: what Claude will ask you for

Claude will do the installing. Along the way it will ask you to:

1. **Click "Allow"** when Claude asks permission to do something on your computer. That's normal; it's Claude asking before it acts.
2. **Possibly type your computer's password**, if it needs to install a helper program. It will tell you when and why.
3. **Share your résumé.** Drag the file into the chat, or tell Claude roughly where it is ("it's in Downloads"). Claude finds it.
4. **Answer a few questions**: what kind of roles you want, which cities you'd work in, whether remote is OK. "I'm not sure" is a fine answer.
5. **Choose which job sites to search.** Claude explains each one.
6. **Log in.** A separate browser window opens with LinkedIn (and any other sites you picked). Log in normally. Then **close that whole window**. You only do this once.

## Step 3: your first search

Claude runs a short test search first. A browser window opens and **moves by itself**, scrolling through search results. **Don't click anything in it or close it.** It closes on its own when it's done.

Claude then reads each job, rates it, and gives you a **link to your job page**.

## After that

Whenever you want new jobs, open Claude Code and say:

> **Run my job hunt**

The page at the same link updates with the new jobs.

## Reading your job page

- **The big percentage** on each job is how well it fits you. Green (70%+) is worth applying to. Yellow is possible. Red is a stretch.
- **Details** opens the full picture:
  - **Why it fits**: the main strength and the main gap, in plain words.
  - **Match breakdown**: the job's key requirements, with a ✓ or ✗ for each against your résumé.
  - **Draft message** (LinkedIn hiring posts only): click **Copy draft**, then **Message [name]** to open their LinkedIn and paste it. Read it and change anything that doesn't sound like you before sending.
  - **Apply** / **Open job**: goes to the original listing.
- Use the filters at the top to narrow by city, remote, source or industry, or type in the search box.

## Good to know

- **Your LinkedIn account:** this searches LinkedIn as you, like you scrolling yourself, just faster. To keep your account safe, it does a small number of searches each time. **Run it once a day at most.**
- **Your data stays on your computer**, in a folder called `job-hunt` in your home folder. The job page is private to you unless you choose to share it.
- **Stuck or confused?** Just tell Claude what's happening in your own words, for example "the browser window says something weird" or "I didn't get any jobs". See [HELP.md](HELP.md) for more things you can ask.
