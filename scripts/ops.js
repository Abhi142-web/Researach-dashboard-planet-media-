// Core operations shared by intake, commands, reminders and import.
const L = require('./lib');
const mailer = require('./mailer');

function ops(github, context) {
  const api = L.makeApi(github, context);

  // ---------- Topics ----------
  async function findTopic(researchId) {
    const topics = await api.listByType('topic');
    return topics.find((t) => L.idOf(t) === researchId);
  }

  function submitLink(topic) {
    const id = L.idOf(topic);
    return api.newIssueUrl('1-research-submission.yml', {
      research_id: id,
      title: `Submission: ${id} — ${L.stripId(topic.title)}`,
    });
  }

  /** Give a new topic its RES ID, labels and status. Returns updated issue. */
  async function registerTopic(issue, { suggestion = false } = {}) {
    const f = L.parseForm(issue.body, 'topic');
    const dept = L.deptByName(f.department);
    if (!dept) {
      await api.addLabels(issue.number, ['flag:invalid']);
      await api.comment(issue.number, `⚠️ Unknown department "${f.department}". Please edit the issue and pick one from the list.`);
      return null;
    }
    let id = L.idOf(issue);
    if (!id) {
      const all = await api.listByType('topic');
      const prefix = `RES-${dept.code}-`;
      id = prefix + L.pad(L.nextNumber(all.filter((t) => t.number !== issue.number), prefix));
      const title = `[${id}] ${f.topic || L.stripId(issue.title)}`;
      await api.update(issue.number, { title });
      issue.title = title;
      // Guard against two topics created at the same moment getting the same ID.
      const again = await api.listByType('topic');
      const clash = again.find((t) => t.number < issue.number && L.idOf(t) === id);
      if (clash) {
        id = prefix + L.pad(L.nextNumber(again, prefix));
        issue.title = `[${id}] ${f.topic || L.stripId(issue.title)}`;
        await api.update(issue.number, { title: issue.title });
      }
    }
    const month = L.parseMonth(f.month) || (L.parseDate(f.start) || L.today()).slice(0, 7);
    const labels = ['type:topic', `dept:${dept.code}`, `month:${month}`];
    await api.addLabels(issue.number, labels);
    issue.labels = L.labelNames(issue.labels).concat(labels);

    if (!L.getStatus(issue) && suggestion) {
      await api.setStatus(issue, 'planned');
      await api.comment(issue.number, `🗂️ Saved as **${id}** — a suggested topic for ${dept.name}. Assign it with \`/open\` (whole current month) or \`/open YYYY-MM-DD YYYY-MM-DD\`.`);
    } else if (!L.getStatus(issue)) {
      const t = L.today();
      const start = L.parseDate(f.start) || (`${month}-01` > t ? `${month}-01` : t);
      const due = L.parseDate(f.due) || (L.monthEnd(month) > start ? L.monthEnd(month) : L.addDays(start, L.CONFIG.defaultCycleDays));
      if (start <= t) await openTopic(issue, start, due);
      else {
        let body = L.setFormField(issue.body || '', 'topic', 'start', start);
        body = L.setFormField(body, 'topic', 'due', due);
        await api.update(issue.number, { body });
        issue.body = body;
        await api.setStatus(issue, 'planned');
        await api.comment(issue.number, `🗂️ Saved as **${id}** for **${L.monthName(month)}**. It opens automatically on **${L.fmtDate(start)}** (due ${L.fmtDate(due)}) and the department is notified then.`);
      }
    }
    return issue;
  }

  /** Open a topic for research: set dates, notify the department, post the submit link. */
  async function openTopic(issue, start, due) {
    let month = (L.labelNames(issue.labels).find((l) => l.startsWith('month:')) || '').slice(6);
    if (!start && month && month < L.today().slice(0, 7)) {
      // An old suggestion being assigned now belongs to the current month.
      await api.removeLabel(issue.number, `month:${month}`);
      month = L.today().slice(0, 7);
      await api.addLabels(issue.number, [`month:${month}`]);
      issue.labels = L.labelNames(issue.labels).filter((l) => !l.startsWith('month:')).concat(`month:${month}`);
    }
    start = start || (month && `${month}-01` > L.today() ? `${month}-01` : L.today());
    if (!due) {
      const end = month ? L.monthEnd(month) : '';
      due = end && end > start ? end : L.addDays(start, L.CONFIG.defaultCycleDays);
    }
    let body = L.setFormField(issue.body || '', 'topic', 'start', start);
    body = L.setFormField(body, 'topic', 'due', due);
    await api.update(issue.number, { body, state: 'open' });
    issue.body = body;
    await api.setStatus(issue, 'open');
    const dept = L.deptFromLabels(issue.labels);
    const f = L.parseForm(body, 'topic');
    const people = (dept?.members || []).map(L.mention).join(' ');
    await api.comment(issue.number,
      `## 📣 ${month ? L.monthName(month) + ' r' : 'R'}esearch topic for ${dept?.name || 'your team'}\n\n` +
      `**${L.idOf(issue)} — ${L.stripId(issue.title)}**\n\n` +
      (f.objective ? `> ${f.objective.split('\n').join('\n> ')}\n\n` : '') +
      `📅 **${L.fmtDate(start)} → ${L.fmtDate(due)}** · Day-15 checkpoint around **${L.fmtDate(L.addDays(start, Math.floor(L.daysBetween(start, due) / 2)))}**\n\n` +
      `### 👉 [Submit your research](${submitLink(issue)})\n\n` +
      `Everyone researches this independently and submits **one** submission each. Attach your PPT/PDF directly in the form.\n\n` +
      (people ? `cc ${people}` : ''));
    if (dept) {
      const mail = await mailer.topicAssigned({ dept, topic: issue, fields: f, start, due, submitUrl: submitLink(issue), topicUrl: api.issueUrl(issue.number), monthLabel: month ? L.monthName(month) : '' });
      if (mail) await api.comment(issue.number, mail);
    }
    await updateTracker(issue);
  }

  function writeSummaryLink(topic, forwardedNums = []) {
    const id = L.idOf(topic);
    return api.newIssueUrl('4-team-lead-summary.yml', {
      research_id: id,
      forwarded: forwardedNums.map((n) => `#${n}`).join(' '),
      title: `Team summary: ${id} — ${L.stripId(topic.title)}`,
    });
  }
  const leadDueOf = (topic) => {
    const due = L.parseDate(L.parseForm(topic.body, 'topic').due) || L.today();
    return L.addDays(due, L.CONFIG.leadSummaryDays ?? 3);
  };

  /** Everything the team submitted for a topic, ready for the lead. */
  function packItems(topic, allSubs) {
    const id = L.idOf(topic);
    return allSubs.filter((s) => /-S\d{2}$/.test(L.idOf(s)) && L.idOf(s).startsWith(id + '-S') && !L.labelNames(s.labels).includes('flag:duplicate'))
      .map((s) => {
        const f = L.parseForm(s.body, 'submission');
        return { number: s.number, id: L.idOf(s), name: f.researcher || s.user?.login, status: L.STATUS_TEXT[L.getStatus(s)] || L.getStatus(s), rawStatus: L.getStatus(s),
          insights: f.insights, recommendation: f.recommendation, link: (f.attachments.match(/https?:\/\/\S+/) || [''])[0], url: s.html_url || api.issueUrl(s.number) };
      });
  }

  /** Posted (and emailed to the lead) when a topic closes. */
  async function sendTeamPack(topic, allSubs, missing, { email = true } = {}) {
    const dept = L.deptFromLabels(topic.labels);
    const leads = L.leadsOf(dept);
    if (!leads.length) return;
    const items = packItems(topic, allSubs);
    const forwarded = items.filter((i) => i.rawStatus === 'forwarded').map((i) => i.number);
    const leadDue = leadDueOf(topic);
    const writeUrl = writeSummaryLink(topic, forwarded);
    missing = missing.filter((m) => !m.lead);
    const mail = email ? await mailer.teamPack({ leads, dept, topic, items, missing, leadDue, writeUrl }) : '';
    await api.upsertComment(topic.number, 'rnd-pack',
      `## 📦 Team pack for ${leads.map(L.mention).join(', ')}\n\n` +
      `${items.length} submission${items.length === 1 ? '' : 's'}${missing.length ? ` · missing: ${missing.map((m) => m.name).join(', ')}` : ''} · **team summary due ${L.fmtDate(leadDue)}**\n\n` +
      items.map((i) => `<details><summary><b>${i.name}</b> — #${i.number} · ${i.status}</summary>\n\n**Insights**\n\n${i.insights || '—'}\n\n**Recommendation**\n\n${i.recommendation || '—'}\n\n${i.link ? `📎 ${i.link}` : '⚠️ no attachment'}\n</details>`).join('\n') +
      `\n\n**Next:** on each useful submission comment \`/forward\` (or \`/notuseful <reason>\`), then 👉 [**Write the team summary for management**](${writeUrl})` +
      (mail ? `\n\n${mail}` : ''));
  }

  /** A team lead's summary for management. */
  async function processLeadSummary(issue) {
    const f = L.parseForm(issue.body, 'leadSummary');
    const rid = (f.researchId || '').toUpperCase().replace(/\s+/g, '').replace(/-(S\d+|L)$/, '');
    const topic = rid ? await findTopic(rid) : null;
    if (!topic) {
      await api.addLabels(issue.number, ['type:lead-summary', 'flag:invalid-research-id']);
      await api.upsertComment(issue.number, 'rnd-receipt', `⚠️ No topic found for Research ID **${f.researchId || '(empty)'}**. Please edit the issue and correct it.`);
      return null;
    }
    await api.removeLabel(issue.number, 'flag:invalid-research-id');
    const dept = L.deptFromLabels(topic.labels);
    const author = issue.user?.login;
    if (!(L.isLeadOf(dept, author) || (await api.isReviewer(author)))) {
      await api.addLabels(issue.number, ['type:lead-summary', 'flag:not-lead']);
      await api.upsertComment(issue.number, 'rnd-receipt', `🔒 Team summaries can only be submitted by the ${dept?.name || ''} team lead (${L.leadsOf(dept).map((m) => m.name).join(', ') || 'none set in config/team.csv'}). If that's you, ask an admin to add your GitHub username in \`config/team.csv\` with role \`lead\`.`);
      return null;
    }
    await api.removeLabel(issue.number, 'flag:not-lead');
    const allSubs = await api.listByType('submission');
    if (!L.idOf(issue)) {
      const existing = (await api.listByType('lead-summary', 'open')).find((x) => x.number !== issue.number && L.idOf(x) === `${rid}-L`);
      if (existing) {
        await api.comment(issue.number, `ℹ️ There's already a team summary for **${rid}**: #${existing.number}. Please update that one. Closing this duplicate.`);
        await api.addLabels(issue.number, ['type:lead-summary', 'flag:duplicate']);
        await api.update(issue.number, { state: 'closed', state_reason: 'not_planned' });
        return null;
      }
      issue.title = `[${rid}-L] ${L.stripId(topic.title)} — Team summary (${f.lead || author})`;
      await api.update(issue.number, { title: issue.title });
    }
    const month = L.labelNames(topic.labels).find((l) => l.startsWith('month:'));
    const labels = ['type:lead-summary', `dept:${dept.code}`].concat(month ? [month] : []);
    await api.addLabels(issue.number, labels);
    issue.labels = L.labelNames(issue.labels).concat(labels);

    // Listing a member submission here forwards it.
    const refs = [...new Set([...(f.forwarded || '').matchAll(/#(\d+)/g)].map((m) => +m[1]))];
    const ok = [], wrong = [];
    for (const n of refs) {
      const s = allSubs.find((x) => x.number === n);
      if (!s || !L.idOf(s).startsWith(rid + '-S')) { wrong.push(n); continue; }
      if (['with-lead', 'submitted'].includes(L.getStatus(s))) {
        await api.setStatus(s, 'forwarded');
        await api.comment(n, `➡️ Forwarded to management as part of the team summary #${issue.number}.`);
      }
      ok.push(n);
    }
    const firstTime = !L.getStatus(issue);
    if (firstTime) await api.setStatus(issue, 'submitted');
    const items = packItems(topic, allSubs);
    const pending = items.filter((i) => i.rawStatus === 'with-lead' && !ok.includes(i.number));
    await api.upsertComment(issue.number, 'rnd-receipt',
      `✅ **Team summary received — ${rid}-L** for #${topic.number} **${L.stripId(topic.title)}**\n\n` +
      `Forwarded member research: ${ok.map((n) => `#${n}`).join(', ') || '_none_'}` +
      (wrong.length ? `\n\n⚠️ Not submissions for this topic: ${wrong.map((n) => `#${n}`).join(', ')}` : '') +
      (pending.length ? `\n\n⏳ Still waiting for your decision: ${pending.map((i) => `#${i.number} (${i.name})`).join(', ')} — \`/forward\` or \`/notuseful\` them.` : '') +
      `\n\n**Management decides:** \`/approve\` or \`/disapprove\` (add scores and notes, e.g. \`/approve 4 4 5 3 4 Pilot on 2 clients\`) · \`/revise <what to change>\` · \`/hold\` · \`/develop <title>\``);
    if (firstTime) {
      await api.comment(topic.number, `📋 **Team summary submitted** by ${f.lead || author}: #${issue.number}`);
      const mail = await mailer.leadSummaryToManagement({ dept, summaryIssue: { ...issue, html_url: issue.html_url || api.issueUrl(issue.number) }, f, topicTitle: L.stripId(topic.title), forwardedCount: ok.length });
      if (mail) await api.comment(issue.number, mail);
    }
    await updateTracker(topic);
    return { topic };
  }

  /** The participation table on each topic (one comment, kept up to date). */
  async function updateTracker(topic, allSubs) {
    const id = L.idOf(topic);
    if (!id) return;
    const dept = L.deptFromLabels(topic.labels);
    const subs = (allSubs || (await api.listByType('submission'))).filter((s) => L.idOf(s).startsWith(id + '-S'));
    const f = L.parseForm(topic.body, 'topic');
    const due = L.parseDate(f.due);
    const t = L.today();
    const members = dept?.members || [];
    const used = new Set();
    const rows = members.map((m) => {
      const s = subs.find((x) => !used.has(x.number) && L.isMember(m, x.user?.login, L.parseForm(x.body, 'submission').researcher));
      if (s) used.add(s.number);
      return `| ${m.name} | ${s ? `#${s.number} \`${L.idOf(s).slice(-3)}\`` : '—'} | ${s ? statusIcon(s) : (due && t > due ? '❌ Missed' : '⏳ Not yet')} |`;
    });
    const extra = subs.filter((s) => !used.has(s.number)).map((s) =>
      `| ${L.parseForm(s.body, 'submission').researcher || s.user?.login} | #${s.number} \`${L.idOf(s).slice(-3)}\` | ${statusIcon(s)} |`);
    const status = L.getStatus(topic);
    const dueTxt = due ? `${L.fmtDate(due)}${status === 'open' ? ` (${relDays(t, due)})` : ''}` : '—';
    const body =
      `### 👥 Participation — ${id}\n\n` +
      `**Status:** ${L.STATUS_TEXT[status] || status} · **Due:** ${dueTxt} · **Submitted:** ${subs.length}${members.length ? ` / ${members.length}` : ''}\n\n` +
      (L.leadsOf(dept).length ? await leadLine(topic, id, dept, subs) : '') +
      `| Member | Submission | Status |\n|---|---|---|\n` + rows.concat(extra).join('\n') +
      (status === 'open' ? `\n\n👉 [Submit your research](${submitLink(topic)})` : '') +
      `\n\n<sub>Updated automatically · ${t}</sub>`;
    await api.upsertComment(topic.number, 'rnd-tracker', body);
  }

  async function leadLine(topic, id, dept, subs) {
    const sums = (await api.listByType('lead-summary')).filter((x) => L.idOf(x) === `${id}-L`);
    const waiting = subs.filter((x) => L.getStatus(x) === 'with-lead').length;
    const fwd = subs.filter((x) => L.getStatus(x) === 'forwarded').length;
    return `**Team lead:** ${L.leadsOf(dept).map((m) => m.name).join(', ')} · waiting for lead: ${waiting} · forwarded: ${fwd} · team summary: ${sums.length ? `#${sums[0].number} (${L.STATUS_TEXT[L.getStatus(sums[0])] || 'submitted'})` : 'not yet'}\n\n`;
  }

  // ---------- Submissions ----------
  /** Validate and register a submission: ID, labels, receipt, topic tracker. */
  async function processSubmission(issue) {
    const f = L.parseForm(issue.body, 'submission');
    const rid = (f.researchId || '').toUpperCase().replace(/\s+/g, '').replace(/-S\d+$/, '');
    const topic = rid ? await findTopic(rid) : null;

    if (!topic) {
      const open = (await api.listByType('topic', 'open')).filter((t) => L.getStatus(t) === 'open');
      await api.addLabels(issue.number, ['type:submission', 'flag:invalid-research-id']);
      await api.upsertComment(issue.number, 'rnd-receipt',
        `⚠️ I couldn't find a topic with Research ID **${f.researchId || '(empty)'}**.\n\n` +
        `Please **edit this issue** and correct the Research ID. Open topics right now:\n\n` +
        (open.map((t) => `- **${L.idOf(t)}** — ${L.stripId(t.title)} (#${t.number})`).join('\n') || '_No open topics._'));
      return null;
    }
    await api.removeLabel(issue.number, 'flag:invalid-research-id');

    const allSubs = await api.listByType('submission');
    let sid = L.idOf(issue);
    if (!sid || !sid.startsWith(rid + '-S')) {
      // One submission per person per topic.
      const dup = allSubs.find((s) => s.number !== issue.number && L.idOf(s).startsWith(rid + '-S') &&
        s.state === 'open' && ((s.user?.login === issue.user?.login && !s.user?.login?.endsWith('[bot]')) ||
          L.parseForm(s.body, 'submission').researcher.toLowerCase() === (f.researcher || '').toLowerCase()));
      if (dup) {
        await api.addLabels(issue.number, ['type:submission', 'flag:duplicate']);
        await api.comment(issue.number, `ℹ️ You already have a submission for **${rid}**: #${dup.number}. Please update that one (edit it, or add a comment with new files). Closing this duplicate.`);
        await api.update(issue.number, { state: 'closed', state_reason: 'not_planned' });
        return null;
      }
      let max = 0;
      for (const s of allSubs) {
        const m = new RegExp('^' + rid + '-S(\\d{2})$').exec(L.idOf(s));
        if (m && s.number !== issue.number) max = Math.max(max, parseInt(m[1], 10));
      }
      sid = `${rid}-S${L.pad(max + 1, 2)}`;
      issue.title = `[${sid}] ${L.stripId(topic.title)} — ${f.researcher || issue.user?.login}`;
      await api.update(issue.number, { title: issue.title });
    }

    const dept = L.deptFromLabels(topic.labels);
    const month = L.labelNames(topic.labels).find((l) => l.startsWith('month:'));
    const stage = /checkpoint/i.test(f.stage) ? 'checkpoint' : 'final';
    const labels = ['type:submission', `stage:${stage}`];
    if (dept) labels.push(`dept:${dept.code}`);
    if (month) labels.push(month);
    await api.removeLabel(issue.number, stage === 'final' ? 'stage:checkpoint' : 'stage:final');

    const flags = [];
    if (stage === 'final' && !L.hasLink(f.attachments)) flags.push('flag:needs-attachment');
    else await api.removeLabel(issue.number, 'flag:needs-attachment');
    const due = L.parseDate(L.parseForm(topic.body, 'topic').due);
    if (due && L.today() > due && !L.getStatus(issue)) flags.push('flag:late');
    await api.addLabels(issue.number, labels.concat(flags));
    issue.labels = L.labelNames(issue.labels).concat(labels, flags);
    const firstTime = !L.getStatus(issue);
    const leads = L.leadsOf(dept);
    const viaLead = leads.length > 0;
    const isLead = viaLead && L.submitterIsLead(dept, issue.user?.login, f.researcher);
    let leadMail = '';
    if (firstTime) {
      // Members' research goes to their team lead; a lead's own research is part of their team pack;
      // departments without a lead send research straight to management.
      await api.setStatus(issue, viaLead ? (isLead ? 'forwarded' : 'with-lead') : 'submitted');
      if (viaLead && !isLead) leadMail = await mailer.newSubmissionToLead({ leads, submission: { ...issue, html_url: issue.html_url || api.issueUrl(issue.number) }, f, dept, topicTitle: L.stripId(topic.title) });
    }

    await api.upsertComment(issue.number, 'rnd-receipt',
      `✅ **Received — ${sid}** (${stage === 'final' ? 'Final' : 'Day-15 checkpoint'})\n\n` +
      `Topic: #${topic.number} **${L.stripId(topic.title)}** · Department: ${dept?.name || '—'}\n\n` +
      (flags.includes('flag:needs-attachment') ? `⚠️ **No attachment or link found.** Please edit the issue and drag your PPT/PDF into "Research document / PPT", or paste a shared link.\n\n` : '') +
      (flags.includes('flag:late') ? `🕒 Submitted after the due date (${L.fmtDate(due)}).\n\n` : '') +
      `**What happens next**\n` +
      (viaLead && !isLead ? `- Your team lead (${leads.map((m) => m.name).join(', ')}) reviews it first and forwards it to management if it's useful.\n` :
        viaLead ? '- As team lead, your research goes into your team pack; include it in your team summary for management.\n' :
        `- Management scores it on ${L.CONFIG.rubric.map((r) => r.label.toLowerCase()).join(', ')}.\n`) +
      `- You'll be notified here if a revision is needed. After revising, comment \`/ready\`.\n` +
      `- To add files later, just drop them into a comment.\n\n` +
      `<details><summary>Reviewer commands</summary>\n\n` +
      (viaLead ? '**Team lead:** `/forward [scores] [notes]` · `/revise <what to change>` · `/notuseful <reason>` · `/score 4 3 5 4 4`\n\n**Management:** ' : '') +
      '`/score 4 3 5 4 4` + notes · `/approve` · `/revise <what to change>` · `/combine #12 #15` · `/hold` · `/reject` · `/develop <title>`\n\n' +
      'Scores can be added to any decision, e.g. `/approve 4 4 5 3 4 Great pilot plan`.\n</details>');

    if (firstTime) {
      await api.comment(topic.number, `📥 New ${stage === 'final' ? 'submission' : 'checkpoint'} from **${f.researcher || issue.user?.login}**: #${issue.number} (\`${sid}\`)`);
      if (leadMail) await api.comment(issue.number, leadMail);
    }
    const fresh = await api.listByType('submission');
    await updateTracker(topic, fresh.map((s) => (s.number === issue.number ? issue : s)));
    return { topic, sid };
  }

  // ---------- Development ----------
  async function createDevelopment({ researchId, department, title, objective, from, owner }) {
    const dept = L.deptByName(department) || L.deptByCode(department);
    const all = await api.listByType('development');
    const prefix = `DEV-${dept.code}-`;
    const id = prefix + L.pad(L.nextNumber(all, prefix));
    const body = L.buildForm('development', {
      linked: researchId, department: dept.name, title, type: 'Other',
      objective: objective || `From ${from || researchId}`, owner: owner || '', support: '',
      inputs: '', handover: 'Not started', expected: '', target: '', demo: '', result: '',
    });
    const labels = ['type:development', `dept:${dept.code}`, 'status:planned'];
    for (const l of labels) await api.ensureLabel(l);
    const { data } = await github.rest.issues.create({ owner: api.owner, repo: api.repo, title: `[${id}] ${title}`, body, labels });
    await api.comment(data.number,
      `🛠️ **${id}** created from research **${researchId}**${from ? ` (${from})` : ''}.\n\n` +
      `Next: edit this issue to fill **Type, Owner, Data / inputs required** and **Expected improvement**. ` +
      `Move it along with \`/status data-collection | ready-for-build | in-progress | testing | completed | carried-forward\`.`);
    return { number: data.number, id };
  }

  async function registerDevelopment(issue) {
    const f = L.parseForm(issue.body, 'development');
    const dept = L.deptByName(f.department);
    if (!dept) return;
    if (!L.idOf(issue)) {
      const all = await api.listByType('development');
      const prefix = `DEV-${dept.code}-`;
      const id = prefix + L.pad(L.nextNumber(all.filter((d) => d.number !== issue.number), prefix));
      issue.title = `[${id}] ${f.title || L.stripId(issue.title)}`;
      await api.update(issue.number, { title: issue.title });
    }
    await api.addLabels(issue.number, ['type:development', `dept:${dept.code}`]);
    if (!L.getStatus(issue)) await api.setStatus(issue, 'planned');
    const linked = (f.linked || '').toUpperCase().trim();
    const topic = linked ? await findTopic(linked) : null;
    if (topic) await api.comment(topic.number, `🛠️ Development started: #${issue.number} **${issue.title}**`);
    else if (linked) await api.comment(issue.number, `⚠️ Linked research ID **${linked}** was not found. Please edit the issue so the chain from research to development stays traceable.`);
  }

  async function registerIdea(issue) {
    const f = L.parseForm(issue.body, 'idea');
    const dept = L.deptByName(f.department);
    let id = L.idOf(issue);
    if (!id) {
      const all = await api.listByType('idea');
      let max = 0;
      for (const i of all) { const m = /^\[IDEA-(\d{3})\]/.exec(i.title); if (m && i.number !== issue.number) max = Math.max(max, +m[1]); }
      id = `IDEA-${L.pad(max + 1)}`;
      issue.title = `[${id}] ${f.idea || L.stripId(issue.title)}`;
      await api.update(issue.number, { title: issue.title });
    }
    await api.addLabels(issue.number, ['type:idea'].concat(dept ? [`dept:${dept.code}`] : []));
    if (!L.getStatus(issue)) {
      await api.setStatus(issue, 'new');
      await api.comment(issue.number, `💡 Thanks! Logged as **${id}**. Team members can 👍 this issue to vote. Management can \`/shortlist\`, \`/convert\` (turn it into a planned topic) or \`/park\` it.`);
    }
  }

  return { api, findTopic, submitLink, writeSummaryLink, leadDueOf, packItems, sendTeamPack, processLeadSummary, registerTopic, openTopic, updateTracker, processSubmission, createDevelopment, registerDevelopment, registerIdea };
}

function statusIcon(s) {
  const st = L.getStatus(s);
  const icon = { 'with-lead': '👤', forwarded: '➡️', 'not-forwarded': '⏹️', submitted: '📨', 'under-review': '🔍', 'revision-required': '✏️', approved: '✅', combined: '🔗', 'keep-for-future': '🗃️', 'no-action': '⛔' }[st] || '📨';
  const stage = L.labelNames(s.labels).includes('stage:checkpoint') ? ' (checkpoint)' : '';
  return `${icon} ${L.STATUS_TEXT[st] || 'Submitted'}${stage}`;
}
function relDays(from, to) {
  const d = L.daysBetween(from, to);
  return d > 1 ? `in ${d} days` : d === 1 ? 'tomorrow' : d === 0 ? 'today' : `${-d} days overdue`;
}

module.exports = ops;
