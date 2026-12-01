# Install (for the agent)

The user is **not technical**. You do every step yourself. Where only a human can act (a password, a system dialog, a permission prompt), coach them using [COACHING.md](COACHING.md). Read COACHING.md before you start, then come back here.

Tell the user up front, in one or two sentences, what's about to happen. For example: "I'll install a few things this needs. It takes about 5 minutes, and I may ask you to click Allow a few times."

## 1. Check what's already there

Detect the OS (`uname -s`, or check whether you're on Windows) and run:

```bash
node --version
git --version
```

**Node 18+ missing (or older):**

| OS | Do this | Coach for |
|---|---|---|
| macOS / Linux | Install nvm, then Node LTS. Needs no admin password: `curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh \| bash`, then `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm install --lts`. In every later shell command, source nvm first (same two statements) unless `node` is already on PATH. | nothing |
| macOS with Homebrew (`brew --version` works) | `brew install node` is fine too | nothing |
| Windows | `winget install OpenJS.NodeJS.LTS` | A Windows "allow this app to make changes" prompt: COACHING.md → *System prompts*. Then open a new shell, or use the full path `"C:\Program Files\nodejs\node.exe"` |

**git missing:**

| OS | Do this | Coach for |
|---|---|---|
| macOS | Skip git; download the ZIP instead (below). Don't run `xcode-select --install`: it opens a large installer dialog. | nothing |
| Windows | `winget install Git.Git`, or the ZIP route | A system prompt if one appears |

## 2. Put the skill where Claude Code finds it

The skill must live in the user's skills folder:

- macOS / Linux: `~/.claude/skills/job-hunt`
- Windows: `%USERPROFILE%\.claude\skills\job-hunt`

With git:

```bash
mkdir -p ~/.claude/skills && git clone https://github.com/ashmitb95/job-hunt-skill ~/.claude/skills/job-hunt
```

Without git, if the repo is public:

```bash
mkdir -p ~/.claude/skills && cd ~/.claude/skills \
  && curl -L -o job-hunt.zip https://github.com/ashmitb95/job-hunt-skill/archive/refs/heads/main.zip \
  && unzip -q job-hunt.zip && mv job-hunt-skill-main job-hunt && rm job-hunt.zip
```

(Check the folder name that `unzip` created; it is `<repo-name>-main`.)

**If the clone asks for credentials, or the download returns 404**, the repo is private and this user has no access. Don't try to work around it. Tell the user plainly: "I can't reach the download. It's private. Could you ask [the person who sent you this] to give you access, or to send the folder as a ZIP?" If they give you a ZIP, unzip it into the skills folder path above.

**If the folder already exists**, this is an update: run `git pull` inside it, or replace the files from a fresh ZIP. Never touch `~/job-hunt/`, which holds the user's data.

## 3. Install the pieces it needs

From the skill folder:

```bash
npm install
npx playwright install chromium
```

The second command downloads a private copy of Chromium (about 150 MB) used only for searching. It takes a minute or two, so tell the user it's downloading.

## 4. Check everything

```bash
npm --prefix ~/.claude/skills/job-hunt run -s doctor
```

Every install line should say `OK`. Setup items say `TODO` at this point; that's expected. The last line, `NEXT_STEP=…`, tells you what to do next.

## 5. Optional: fewer permission prompts

A full run uses many shell commands. A non-technical user clicking Allow 20 times will get tired and anxious. **Ask first**, in plain words: "This tool runs the same few commands every time. Can I set Claude to run just those without asking you each time? Everything else will still ask." If they say yes, add this one rule to the `permissions.allow` list in `~/.claude/settings.json`. Merge it with what's there and keep existing entries:

```json
"Bash(npm --prefix ~/.claude/skills/job-hunt run:*)"
```

It covers only this skill's own scripts (doctor, login, crawl, merge, site), and only when you run them in exactly that form. So **always invoke them as `npm --prefix ~/.claude/skills/job-hunt run -s <script>`**, not via `cd … &&`. On Windows, use the real path in both the rule and the commands.

If they say no, or hesitate, skip this step.

## 6. Continue to setup

The skill is now installed. Claude Code discovers it automatically **in new sessions**. In this session, read `~/.claude/skills/job-hunt/SKILL.md` and continue with its **Setup** section right away; the user shouldn't have to restart anything.

Tell the user something like: "All installed. Now I need your résumé. You can drag the file into this chat, or tell me roughly where it is."
