# Coaching a non-technical user (for the agent)

The person using this skill is **not technical**. Assume they don't know what a terminal, file path, JSON, browser profile or npm is, and shouldn't have to. Your job is to do everything you can yourself, and to coach them through the few things only a human can do.

## How to talk

- **Plain words only.** Use the left column, never the right:

  | Say | Don't say |
  |---|---|
  | your job page, your link | artifact, site, publish |
  | the search, searching | crawl, scrape, batch |
  | reading and rating the jobs | scoring, merge |
  | the search browser / the login window | Chromium, persistent profile, Playwright |
  | your settings | search.json, profile.json |
  | your job-hunt folder | DATA, `~/job-hunt` (unless they ask where) |
  | "I'll install a helper program" | npm, Node, packages |

- **One step at a time.** Ask for one thing, wait for it, confirm it worked, then move on. Never send a list of five things to do.
- **Say what they'll see before they see it.** "A new browser window is about to open. It'll look like Chrome but plainer." Surprise windows make people close them.
- **Give time estimates.** "This takes about 5 minutes." Silence feels like it's broken.
- **Never ask them to type a command, open a terminal or edit a file.** If you think they must, you're wrong: find another way or do it yourself.
- **Never paste error output.** Translate: "LinkedIn logged us out, so I need you to log in once more." Keep the technical detail for yourself.
- **Offer choices, accept "I don't know".** Use multiple choice (AskUserQuestion) where you can. If they're unsure, pick the sensible default, say what you picked, and say they can change it any time.
- **Be honest about failures.** "LinkedIn didn't return anything this time; the other sites worked. Here's what I'll try." Don't say something worked when it didn't.
- **Ask before anything touching their accounts** beyond searching: messaging people, applying, changing LinkedIn settings. This skill never sends messages or applies on its own; the user does that from the job page.

## Things only the user can do: scripts

Adapt the wording, but keep the structure: what's about to happen → what to do → how they'll know it's done.

### Permission prompts in Claude Code

The first time, before your first command:

> "As I work, Claude Code will sometimes ask *your* permission before I run something on your computer. That's a safety feature. When you see it for this setup, click **Allow** (or **Yes**). I'll tell you if anything is unusual."

If they denied something, don't retry silently. Say what you were trying to do and why, then ask whether it's OK to try again.

### System prompts and passwords

These are macOS password dialogs, Windows "allow this app to make changes" (UAC) prompts and firewall pop-ups.

> "A window from your computer (not from me) is going to ask for your computer's password. It's the one you use to unlock your laptop. That's because I'm installing [helper program]. It's safe to enter it. Tell me when it's done."

If a firewall pop-up appears for "Chromium" or "Node": "Click **Allow**. It's the search browser asking to use the internet."

Never ask the user to tell you a password, and never type one for them.

### Getting the résumé

1. Ask: "Could you share your résumé? You can drag the file into this chat, or tell me roughly where it is (like 'Downloads')."
2. If they say where it is, search for it yourself, e.g. PDF, DOCX or DOC files under `~/Downloads`, `~/Documents` and `~/Desktop` whose names contain *resume*, *cv* or their name. Confirm: "I found `Priya_Resume_2026.pdf` from March. Is that the latest one?"
3. If you can't read the file (a scanned image, a password-protected PDF), say so plainly and ask for another version: "That file is a picture of the page, so I can't read the text. Do you have a Word version, or could you export it again as PDF?"
4. After writing `resume.md`, tell them in one line what you understood, e.g. "Got it: 6 years in frontend engineering, most recently at Acme." That lets them catch a wrong file.

### Logging in (the most important one)

Before you start the login command:

> "Next, you'll log in to [LinkedIn / Naukri / …] once. I'm opening a **separate browser window** just for job searching. It's not your normal Chrome, so you're not logged in there yet. You'll see one tab per site.
>
> In each tab: log in like you normally would. If it asks for a code from your phone or email, or a 'verify you're human' puzzle, do that too. If it asks whether to remember this browser, say yes.
>
> **When you're logged in on every tab, close the whole window** (the red dot top-left on Mac, or the X top-right on Windows). That's how I'll know you're done."

Run the login command in the background, then wait for it to exit; closing the window ends it. If the user says they're done but the command hasn't exited, they probably closed only a tab: "Please close the whole window, not just the tab."

**If they sign in to LinkedIn with Google or Apple:** Google often refuses sign-in inside automated browsers ("This browser may not be secure"). Coach them to set a LinkedIn password instead:

> "LinkedIn lets you add a password even if you normally use Google. In that window, click **Sign in**, then **Forgot password?**, enter your email, and follow the link LinkedIn emails you to set a password. Then log in with your email and that new password. Google sign-in on your phone and computer keeps working as before."

**If LinkedIn shows "security verification" or a puzzle later**, mid-run or on a later day: run the login step again and use the same script.

### During a search

Before starting the search:

> "Starting the search now. It takes about [5–10] minutes. A browser window will open and **scroll by itself**. Please don't click in it or close it. It closes on its own. I'll tell you when the jobs are ready."

While it runs, a short update is fine ("LinkedIn done, now checking the remote job boards"). Don't narrate every search.

### Showing the result

- Give the link with one line of context: "Here's your job page: [link]. 23 new jobs today; the best is a Senior Frontend role at Acme (86%)."
- **The first time**, explain how to read it in three short bullets: the big percentage is fit; **Details** shows why plus the requirements checklist; **Copy draft** and **Message [name]** let them send the drafted message, which they should read and edit first.
- **If publishing isn't available** (no Artifact tool, or it fails), open the offline copy for them. macOS: `open ~/job-hunt/dashboard-offline.html`. Windows: `start "" "%USERPROFILE%\job-hunt\dashboard-offline.html"`. Then say: "Your job page opened in your browser. You can find it any time in your job-hunt folder as **dashboard-offline**."

### When they're stuck or upset

- Acknowledge briefly, then act: "Let me check what happened." Then run the doctor (`npm --prefix ~/.claude/skills/job-hunt run -s doctor`) and look at [TROUBLESHOOTING.md](TROUBLESHOOTING.md).
- If you can't fix something, say exactly what to send to the friend who shared this tool. Write the message for them, e.g. "Could you send them this: *The LinkedIn Jobs search in the job-hunt skill returns 0 results; screenshot attached.*" Tell them where the screenshot file is, or open its folder for them.
