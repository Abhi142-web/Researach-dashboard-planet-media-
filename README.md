# Planet Media — R&D System on GitHub

Replaces the **Planet_Media_RD_Dashboard** Google Sheet with a GitHub repo where:

- **One topic per department per month.** The dashboard shows which departments have this month's topic and which still need one, with an **Assign topic** button that pre-fills the topic from your Topic Library. Each topic gets an ID (`RES-SEO-005`), the department is notified, and a one-click **"Submit your research"** link is posted.
- **The team types their research into a form and drags in attachments** (PPT, PDF, DOCX, up to 25 MB) — no more broken links or `file:///C:/…` paths.
- **Two-level review.** Member research goes to their **team lead** first (the lead is emailed a summary of each one). The lead `/forward`s what's useful, `/revise`s or marks `/notuseful`. When the month's topic closes, the lead gets a **team pack** (everything the team submitted, by email and on the topic) and writes **one team summary** for management — the dashboard pre-drafts it from the forwarded research.
- **Management only reviews team summaries** and decides `/approve` or `/disapprove` (with a 5-point rubric score and notes).
- **Approved research becomes a development** with `/develop`, tracked through to a measured result.
- **Everything rolls up to a dashboard** (`DASHBOARD.md` in the repo, plus an optional web dashboard).
- **Everyone is tagged to a department** in `config/team.csv` and **gets an email** when their department's topic is assigned (and a reminder if they haven't submitted near the due date).
- **Reminders run themselves**: topics open on their start date (default: the 1st), a checkpoint nudge mid-month (~15th), a due-soon nudge naming who hasn't submitted, and auto-close on the due date (default: last day of the month).

No servers, no database — it's all GitHub Issues + GitHub Actions.

---

## How the sheet maps to GitHub

| Old sheet tab | Now |
|---|---|
| Research Topics | Issues labelled `type:topic` (form: 🎯 Research topic) |
| Research Submissions | Issues labelled `type:submission` (form: 📝 Research submission) |
| Research Review | Review comments on each submission (`/score`, `/approve`, …) |
| Development | Issues labelled `type:development` (`/develop` or form: 🛠️) |
| Team Input | Issues labelled `type:idea` (form: 💡 Idea) — team votes with 👍 |
| Topic Library | Imported as **suggested** topics for December and January |
| R&D Dashboard | `DASHBOARD.md` + `site/` web dashboard, rebuilt automatically |

IDs follow the same scheme as before — `RES-<DEPT>-001`, `RES-<DEPT>-001-S01`, `DEV-<DEPT>-001`, `IDEA-001` — but are **assigned automatically**, so they can't clash. (In the sheet, almost every submission was `RES-WOR-001-S01`.)

---

## Setup (about 15 minutes)

1. **Create a private repository** (e.g. `planet-media/rnd`) and upload the contents of this folder (keep the `.github` folder — it's hidden on Mac/Linux).
2. *(Nothing to edit — the files work in any repo name.)*
3. **Fill in the team list — `config/team.csv`** (open it in Excel/Sheets, save as CSV). One row per person:

   | name | department | email | github |
   |---|---|---|---|
   | Kukku Paul | SEO | kukku@yourcompany.com | kukkupaul |

   - **department** must match a department name (SEO, Social Media, Paid Ads, Website Development, Creative / Content, UI/UX, Business Solutions, Cloud & DevOps, Project Management, HR, Operations, Business Development, Software Testing / QA, Shopify Development). Someone in two departments: `SEO; Paid Ads`.
   - **email** — they get an email when their department's topic is assigned (plus reminders). Leave blank and they won't be emailed; the dashboard's *Team* panel shows who's missing one.
   - **github** — optional, for @-mentions and reliable matching of who submitted.
   - **After setup, you don't need to edit the file by hand:** on the dashboard's **Team by department** panel use **+ Add person**, or click a name to **edit** (department, email, role, GitHub) or **Remove from team**. This opens a pre-filled **👥 Team change** form on GitHub; on Create, the system updates `config/team.csv` itself within a minute and closes the form.
   - Management can change anyone; a team lead can add/edit/remove people in their own department (but only management can make someone a team lead). Removing someone keeps their past research in the history.

   Then in `config/rnd.config.json`, put management's GitHub usernames in `"reviewers"` (anyone with *Write* access is also a reviewer) and, if you like, management emails in `"email" → "ccOnTopicAssigned"`.
4. **Add people to the repo:** team members → **Read** (enough to open issues and upload files); reviewers/management → **Write**.
5. **Settings → Actions → General:** allow GitHub Actions. If your organisation sets *Workflow permissions* to read-only, change it to **Read and write** (the dashboard workflow commits `DASHBOARD.md`).
6. **Actions tab → "R&D setup (run once)" → Run workflow** with *Import sheet data* ticked. It creates the labels and imports from `data/import/seed.json`:
   - the October and November topics with their 27 submissions (sample rows and duplicates removed)
   - 26 suggested topics from the Topic Library for December and January (not assigned until you assign them)
   - 7 ideas from Team Input
   - Takes ~5 minutes (it paces itself to respect GitHub limits). Safe to re-run — it skips anything already imported.
   - Run this **before** anyone uses the forms: GitHub only applies a form's `type:` label if the label already exists, and the automation keys off that label.
7. **Actions → "R&D dashboard" → Run workflow** to build the first `DASHBOARD.md`.
8. **Turn on email** — Settings → Secrets and variables → Actions → **New repository secret**, add:

   | Secret | Google Workspace example | Microsoft 365 example |
   |---|---|---|
   | `SMTP_HOST` | `smtp.gmail.com` | `smtp.office365.com` |
   | `SMTP_PORT` | `465` | `587` |
   | `SMTP_USER` | `rnd@yourcompany.com` | `rnd@yourcompany.com` |
   | `SMTP_PASS` | an **App password** for that account (Google Account → Security → 2-Step Verification → App passwords) | the account password or app password (SMTP AUTH must be enabled for the mailbox) |
   | `MAIL_FROM` | `Planet Media R&D <rnd@yourcompany.com>` | same |

   A shared mailbox like `rnd@…` is best. Any SMTP service works (Brevo, SendGrid, Mailgun…). Until these are set, everything else works and the topic shows "not emailed (SMTP secrets not set)".

   **Emails sent:** topic assigned → every member of that department · due in 2 days → members who haven't submitted · `/revise` → the person who submitted. Each can be switched off in `config/rnd.config.json → "email"`. After sending, the bot notes on the topic who was emailed and who has no email on file.
9. *(Optional)* **Web dashboard:** Settings → Pages → Source: *GitHub Actions*, then Settings → Secrets and variables → Actions → **Variables** → add `PUBLISH_PAGES` = `true`.
   ⚠️ On GitHub Free/Team plans a Pages site is **public** even from a private repo. Only enable this if that's acceptable, or if you're on Enterprise Cloud (private Pages). `DASHBOARD.md` inside the repo is always private.
10. *(Optional)* Pin `DASHBOARD.md` and the "Open topics" search in your team chat.

---

## Day-to-day

### Management — assigning the month's topics
1. On the dashboard's **December 2026 topics** panel, click **Assign topic** for each department (or comment `/open` on a suggested topic issue). Dates default to the whole month; set a future start date and it opens itself that morning.
2. The department gets an announcement with the submit link and a live **participation table** (who's submitted, who hasn't).
3. The bot posts a mid-month checkpoint nudge, a due-soon nudge naming who's missing, and closes submissions on the due date with a review queue.

### Team — submitting
1. Click **"Submit your research"** on your topic (Research ID is pre-filled).
2. Fill in insights / opportunities / risks / recommendation and **drag your PPT/PDF into the attachment box**.
3. Use stage **Day-15 checkpoint** for progress, then edit the issue and switch to **Final**.
4. Add more files anytime by dropping them into a comment. Asked to revise? Update it, then comment `/ready`.

### Team leads
1. You're emailed each new submission from your team. Open it and comment `/forward` (useful for management), `/revise <what to change>`, or `/notuseful <reason>`. Add scores if you like: `/forward 4 4 5 3 4 Good cost data`.
2. When the topic closes you get the **team pack** (email + on the topic + **Team pack** button on the dashboard).
3. Click **Write team summary** (dashboard or pack email). It's pre-filled with the forwarded research — edit it into 3-5 findings and one recommendation. Due 3 days after the topic closes (`leadSummaryDays`).
4. Team leads need their **GitHub username** in `config/team.csv` for the commands to work.

### Management
Review the **Management review** list on the dashboard (team summaries). On the summary comment `/approve` or `/disapprove`, with optional scores and notes, e.g. `/approve 4 4 5 3 4 Pilot on 2 clients`. `/revise <what to change>` sends it back to the lead; `/develop <title>` starts the implementation.
Departments with no team lead set (currently **Cloud & DevOps**) send research straight to management.

### All commands (type in a comment)

| Command | On | What it does |
|---|---|---|
| `/forward [scores] [notes]` · `/notuseful <reason>` | submission (team lead) | Send to management · stop here (member is emailed either way) |
| `/approve` · `/disapprove` + notes | team summary (management) | The management decision |
| `/score 4 3 5 4 4` + notes | submission | Records a rubric score (Relevance, Feasibility, Evidence, Impact, Clarity — each 1-5) |
| `/approve [scores] [notes]` | submission | Approves and closes |
| `/revise <what to change>` | submission | Sends back to the author (they reply `/ready`) |
| `/combine #12 #15 [notes]` | submission | Marks this and the listed submissions as combined |
| `/hold [notes]` · `/reject [notes]` | submission | Keep for future · No action |
| `/develop <title>` | submission or topic | Creates a linked `DEV-…` development issue |
| `/open [start] [due]` · `/extend <due>` · `/close` · `/decide <notes>` | topic | Run the topic lifecycle |
| `/status data-collection \| ready-for-build \| in-progress \| testing \| completed \| carried-forward` | development | Moves it through the pipeline (owner can use this too) |
| `/shortlist` · `/convert [cycle N]` · `/park` | idea | `/convert` turns the idea into a planned topic |

Scores can be added to any decision: `/approve 5 4 5 4 4 Start with 2 clients`.
Full rubric and review tips: [`docs/REVIEW-GUIDE.md`](docs/REVIEW-GUIDE.md).

---

## What the import found in the old sheets (flagged automatically)

- **Attachments recovered:** most "missing" links were Google **smart chips** or hyperlinked text in each person's own R&D sheet (Source Links tab). Copying into the master sheet dropped them. 11 of 12 are recovered; only **Aparna's** (a `file:///C:/…` path on her laptop) still needs uploading.
- **3 submissions never reached the master sheet** and are now included: Adithya (Nov), Claire (Nov), Cinderella (Nov — her summary fields are empty, the research is in her linked doc → `flag:incomplete`).
- **Two people left the sample name "Akhil"** in their sheet: the ThemeForest research is **Prabhakaran J**'s and the October SEO research is **Safrin Basheer**'s. Safrin's recommended direction is still the sample text — worth a `/revise`.
- **Ragapriya's "Custom Plugin Development"** has empty insights/recommendation → `flag:incomplete`.
- **Not submitted yet** (personal sheet still only has the sample rows): Lino, Cynthia, Aleena, Aravind, Arya, Athul, Binnu, Joyel, Kenneth, Reshma, Vishnudas, Vyshnavi. Meenakshi's and Sona's sheets only contain a copy of Anjana's row.
- **The sheet's headline numbers were inflated:** "40 submissions" included sample/duplicate rows. The real number is 27.
- **Website Development members researched different topics in October** (and two in November), not one shared topic. The import keeps them as separate topics; from December, one topic per department per month.
- Nothing had been reviewed yet, so all imported research starts with the team leads.

## Repo layout

```
.github/ISSUE_TEMPLATE/   forms: submission, topic, idea, development
.github/workflows/        intake, commands, reminders (daily 09:00 IST), dashboard, setup
config/team.csv           people → department, email, GitHub username
config/rnd.config.json    departments, reviewers, rubric, email switches, timings
scripts/                  the automation (plain Node, run by actions/github-script)
site/                     web dashboard (index.html + generated data.json)
data/import/seed.json     cleaned data from the Google Sheet
docs/                     team & reviewer guides
tests/                    end-to-end test against a fake GitHub API  →  npm test
```

Settings you might tweak in `config/rnd.config.json`: `defaultCycleDays` (30, used only when a topic has no month), `dueSoonDays` (2), `reviewSlaDays` (5 — submissions waiting longer get `flag:review-overdue`), `timezone`, and the `rubric` labels.

## Notes & limits
- Attachments: GitHub accepts PDF, DOCX, PPTX, XLSX, ZIP, images etc. up to **25 MB** per file. Bigger files → share a Drive link.
- Issue forms can't show a live dropdown of topics, which is why the submit link pre-fills the Research ID. If someone types a wrong ID, the bot replies with the list of open topics.
- Actions usage is tiny (each run ~20 s); well inside the free minutes for private repos.
- Want a board view? Create a GitHub **Project**, add the repo's issues, and group by the `status:` label.
