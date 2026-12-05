// One-time import of the old Google Sheet data (data/import/seed.json).
// Safe to re-run: items whose title already exists are skipped.
const fs = require('fs');
const path = require('path');
const L = require('./lib');
const makeOps = require('./ops');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = async ({ github, context }) => {
  const DELAY = +(process.env.IMPORT_DELAY_MS ?? 1500); // stay under GitHub's content-creation limits
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'import', 'seed.json'), 'utf8'));
  const o = makeOps(github, context);
  const { api } = o;
  const { owner, repo } = api;

  for (const s of Object.values(L.STATUSES).flat()) await api.ensureLabel(`status:${s}`);
  for (const t of ['topic', 'submission', 'idea', 'development']) await api.ensureLabel(`type:${t}`);
  for (const d of L.CONFIG.departments) await api.ensureLabel(`dept:${d.code}`);
  for (const f of ['needs-attachment', 'incomplete', 'late', 'imported']) await api.ensureLabel(`flag:${f}`);
  for (const st of ['final', 'checkpoint']) await api.ensureLabel(`stage:${st}`);

  const existing = await github.paginate(github.rest.issues.listForRepo, { owner, repo, state: 'all', per_page: 100 });
  const create = async (title, body, labels) => {
    for (const l of labels) await api.ensureLabel(l);
    const { data } = await github.rest.issues.create({ owner, repo, title, body, labels });
    existing.push(data);
    await sleep(DELAY);
    return data;
  };

  // ---- Topics ----
  const MONTHS = seed.months || { 1: '2026-10', 2: '2026-11', 3: '2026-12', 4: '2027-01' };
  const topicByKey = {};
  for (const t of seed.topics) {
    const dept = L.deptByCode(t.dept);
    const found = existing.find((i) => L.issueType(i) === 'topic' && L.stripId(i.title) === t.topic && L.labelNames(i.labels).includes(`dept:${t.dept}`));
    if (found) { topicByKey[t.key] = found; continue; }
    const prefix = `RES-${t.dept}-`;
    const id = prefix + L.pad(L.nextNumber(existing.filter((i) => L.issueType(i) === 'topic'), prefix));
    const body = L.buildForm('topic', {
      department: dept.name, month: L.monthName(MONTHS[t.cycle]), topic: t.topic, objective: t.objective || t.topic,
      questions: '', output: '', start: t.start, due: t.due, references: '',
    });
    const issue = await create(`[${id}] ${t.topic}`, body,
      ['type:topic', `dept:${t.dept}`, `month:${MONTHS[t.cycle]}`, `status:${t.status}`, 'flag:imported']);
    if (t.status !== 'planned') {
      await api.comment(issue.number, `📦 Imported from the Google Sheet (${L.monthName(MONTHS[t.cycle])} topic). Submissions below are awaiting review.`);
      await api.update(issue.number, { state: 'open' });
    }
    topicByKey[t.key] = issue;
    console.log('topic', id, t.topic);
  }

  // ---- Submissions ----
  for (const s of seed.submissions) {
    const topic = topicByKey[s.topic];
    const rid = L.idOf(topic);
    const already = existing.find((i) => L.issueType(i) === 'submission' && L.idOf(i).startsWith(rid + '-S') && i.title.endsWith(`— ${s.researcher}`));
    if (already) continue;
    let max = 0;
    for (const i of existing) { const m = new RegExp('^' + rid + '-S(\\d{2})$').exec(L.idOf(i)); if (m) max = Math.max(max, +m[1]); }
    const sid = `${rid}-S${L.pad(max + 1, 2)}`;
    const body = L.buildForm('submission', {
      researchId: rid, researcher: s.researcher, stage: 'Final', insights: s.insights, opportunities: s.opportunities,
      risks: s.risks, recommendation: s.recommendation, attachments: s.attachments, sources: '', blockers: '',
      checklist: '- [X] Imported from the R&D Google Sheet',
    });
    const dept = L.deptFromLabels(topic.labels).code;
    const month = L.labelNames(topic.labels).find((l) => l.startsWith('month:'));
    const dObj = L.deptByCode(dept);
    let status = s.status;
    if (L.leadsOf(dObj).length && ['submitted', 'under-review'].includes(status)) status = L.submitterIsLead(dObj, '', s.researcher) ? 'forwarded' : 'with-lead';
    const labels = ['type:submission', `dept:${dept}`, month, 'stage:final', `status:${status}`, 'flag:imported'].filter(Boolean);
    if (!L.hasLink(s.attachments)) labels.push('flag:needs-attachment');
    if (!s.insights || !s.recommendation) labels.push('flag:incomplete');
    const issue = await create(`[${sid}] ${L.stripId(topic.title)} — ${s.researcher}`, body, labels);
    await api.comment(issue.number,
      `📦 Imported from the Google Sheet${s.submittedOn ? ` (submitted ${s.submittedOn})` : ''}. Old IDs: \`${s.oldIds}\`.` +
      (labels.includes('flag:needs-attachment') ? `\n\n⚠️ **No working link was in the sheet.** ${s.researcher}, please edit this issue and drag your file into "Research document / PPT".` : '') +
      (labels.includes('flag:incomplete') ? '\n\n⚠️ Insights or recommendation were empty in the sheet — please complete them.' : ''));
    if (s.reviewerNotes) {
      await api.comment(issue.number, `<!-- rnd-review ${JSON.stringify({ by: 'sheet', decision: 'note', scores: null, at: new Date().toISOString() })} -->\n📝 **Reviewer notes (from sheet):** ${s.reviewerNotes}`);
    }
    if (s.status === 'revision-required') {
      await api.comment(issue.number, `<!-- rnd-review ${JSON.stringify({ by: 'sheet', decision: 'revise', scores: null, at: new Date().toISOString() })} -->\n✏️ **Revision required** (status carried over from the sheet). When updated, comment \`/ready\`.`);
    }
    console.log('submission', sid);
  }

  // ---- Ideas ----
  for (const idea of seed.ideas || []) {
    if (existing.some((i) => L.issueType(i) === 'idea' && L.stripId(i.title) === idea.idea)) continue;
    let max = 0;
    for (const i of existing) { const m = /^\[IDEA-(\d{3})\]/.exec(i.title); if (m) max = Math.max(max, +m[1]); }
    const dept = L.deptByName(idea.department);
    await create(`[IDEA-${L.pad(max + 1)}] ${idea.idea}`, L.buildForm('idea', { ...idea, attachments: '' }),
      ['type:idea', 'status:new', 'flag:imported'].concat(dept ? [`dept:${dept.code}`] : []));
  }

  // ---- Participation trackers ----
  const subs = await api.listByType('submission');
  for (const t of Object.values(topicByKey)) {
    if (L.getStatus(t) === 'planned') continue;
    await o.updateTracker(t, subs);
    const d = L.deptFromLabels(t.labels);
    if (L.leadsOf(d).length) {
      const missing = d.members.filter((m) => !subs.some((x) => L.idOf(x).startsWith(L.idOf(t) + '-S') && L.isMember(m, x.user?.login, L.parseForm(x.body, 'submission').researcher)));
      await o.sendTeamPack(t, subs, missing, { email: false }); // no emails during setup
    }
    await sleep(DELAY / 2);
  }
  await api.triggerDashboard();
};
