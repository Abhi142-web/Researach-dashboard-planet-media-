// Collects all R&D issues into site/data.json and writes DASHBOARD.md.
const fs = require('fs');
const path = require('path');
const L = require('./lib');

module.exports = async ({ github, context }) => {
  const api = L.makeApi(github, context);
  const t = L.today();
  const [topicsRaw, subsRaw, devsRaw, ideasRaw, lsRaw] = await Promise.all(['topic', 'submission', 'development', 'idea', 'lead-summary'].map((x) => api.listByType(x)));

  async function reviewsOf(issue) {
    if (!issue.comments) return [];
    const comments = await github.paginate(github.rest.issues.listComments, { owner: api.owner, repo: api.repo, issue_number: issue.number, per_page: 100 });
    return comments.map((c) => {
      const m = /<!-- rnd-review (\{.*?\}) -->/.exec(c.body || '');
      if (!m) return null;
      try {
        const r = JSON.parse(m[1]);
        const n = /\*\*(?:Notes|Reviewer notes \(from sheet\)):\*\*\s*([\s\S]*?)(?:\n\n|$)/.exec(c.body);
        r.notes = n ? n[1].trim().slice(0, 1500) : '';
        return r;
      } catch { return null; }
    }).filter(Boolean);
  }
  const base = (i) => ({
    number: i.number, url: i.html_url || api.issueUrl(i.number), id: L.idOf(i), title: L.stripId(i.title),
    dept: L.deptFromLabels(i.labels)?.code || '', status: L.getStatus(i), state: i.state,
    month: (L.labelNames(i.labels).find((l) => l.startsWith('month:')) || '').slice(6) || null,
    flags: L.labelNames(i.labels).filter((l) => l.startsWith('flag:')).map((l) => l.slice(5)),
    created: (i.created_at || '').slice(0, 10), updated: (i.updated_at || '').slice(0, 10),
  });

  const submissions = [];
  for (const s of subsRaw) {
    if (L.labelNames(s.labels).some((l) => l === 'flag:duplicate' || l === 'flag:invalid-research-id')) continue;
    const f = L.parseForm(s.body, 'submission');
    const reviews = await reviewsOf(s);
    const scored = reviews.filter((r) => Array.isArray(r.scores));
    const avg = scored.length ? scored.reduce((a, r) => a + r.scores.reduce((x, y) => x + y, 0) / 5, 0) / scored.length : null;
    submissions.push({
      ...base(s), researchId: L.idOf(s).replace(/-S\d{2}$/, ''), researcher: f.researcher || s.user?.login,
      stage: L.labelNames(s.labels).includes('stage:checkpoint') ? 'checkpoint' : 'final',
      recommendation: f.recommendation, hasAttachment: L.hasLink(f.attachments),
      answers: { insights: f.insights, opportunities: f.opportunities, risks: f.risks, attachments: f.attachments, sources: f.sources, blockers: f.blockers },
      reviewList: reviews, reviews: reviews.length, score: avg && +avg.toFixed(2),
      waitingDays: ['submitted', 'under-review', 'with-lead'].includes(L.getStatus(s)) ? L.daysBetween(s.created_at.slice(0, 10), t) : null,
    });
  }
  const leadSummaries = [];
  for (const x of lsRaw) {
    if (L.labelNames(x.labels).some((l) => ['flag:duplicate', 'flag:invalid-research-id', 'flag:not-lead'].includes(l))) continue;
    const f = L.parseForm(x.body, 'leadSummary');
    const reviews = await reviewsOf(x);
    const scored = reviews.filter((r) => Array.isArray(r.scores));
    const avg = scored.length ? scored.reduce((a, r) => a + r.scores.reduce((p, q) => p + q, 0) / 5, 0) / scored.length : null;
    leadSummaries.push({ ...base(x), researchId: L.idOf(x).replace(/-L$/, ''), lead: f.lead || x.user?.login,
      forwarded: [...(f.forwarded || '').matchAll(/#(\d+)/g)].map((m) => +m[1]),
      answers: { findings: f.findings, recommendation: f.recommendation, risks: f.risks, support: f.support, attachments: f.attachments },
      reviewList: reviews, score: avg && +avg.toFixed(2),
      waitingDays: ['submitted', 'under-review'].includes(L.getStatus(x)) ? L.daysBetween(x.created_at.slice(0, 10), t) : null });
  }
  const topics = topicsRaw.map((tp) => {
    const f = L.parseForm(tp.body, 'topic');
    const b = base(tp);
    const dept = L.deptByCode(b.dept);
    const subs = submissions.filter((s) => s.researchId === b.id);
    return { ...b, objective: f.objective.slice(0, 600), start: L.parseDate(f.start), due: L.parseDate(f.due),
      assigned: b.status !== 'planned' || !!L.parseDate(f.start),
      members: dept?.members?.length || 0, submissions: subs.length,
      approved: subs.filter((s) => ['approved', 'combined'].includes(s.status)).length,
      withLead: subs.filter((s) => s.status === 'with-lead').length, forwarded: subs.filter((s) => s.status === 'forwarded').length,
      leadSummary: (leadSummaries.find((x) => x.researchId === b.id) || {}).number || null,
      leadDue: L.addDays(L.parseDate(f.due) || t, L.CONFIG.leadSummaryDays ?? 3) };
  });
  const developments = devsRaw.map((d) => {
    const f = L.parseForm(d.body, 'development');
    return { ...base(d), linked: f.linked, type: f.type, owner: f.owner, handover: f.handover, target: L.parseDate(f.target), result: f.result.slice(0, 200) };
  });
  const ideas = ideasRaw.map((i) => {
    const f = L.parseForm(i.body, 'idea');
    return { ...base(i), name: f.name, votes: i.reactions?.['+1'] || 0 };
  });

  const departments = L.CONFIG.departments.map((d) => {
    const s = submissions.filter((x) => x.dept === d.code);
    const dv = developments.filter((x) => x.dept === d.code);
    const contributors = new Set(s.map((x) => x.researcher.toLowerCase())).size;
    return {
      code: d.code, name: d.name, members: d.members.length, people: d.members.map((m) => m.name), team: d.members.map((m) => ({ name: m.name, email: !!m.email, github: m.github || '', lead: !!m.lead })), leads: d.members.filter((m) => m.lead).map((m) => m.name),
      topics: topics.filter((x) => x.dept === d.code && x.assigned).length,
      planned: topics.filter((x) => x.dept === d.code && !x.assigned).length,
      submissions: s.length, contributors,
      awaiting: s.filter((x) => ['submitted', 'under-review'].includes(x.status)).length,
      approved: s.filter((x) => ['approved', 'combined'].includes(x.status)).length,
      development: dv.filter((x) => x.status !== 'completed').length,
      completed: dv.filter((x) => x.status === 'completed').length,
    };
  });

  const data = {
    generatedAt: new Date().toISOString(), today: t, currentMonth: t.slice(0, 7), months: [...new Set(topics.filter((x) => x.assigned && x.month).map((x) => x.month))].sort(), org: L.CONFIG.organisation,
    repo: `${api.owner}/${api.repo}`, rubric: L.CONFIG.rubric, statusText: L.STATUS_TEXT,
    departments, topics, submissions, leadSummaries, developments, ideas,
  };
  const root = path.join(__dirname, '..');
  fs.mkdirSync(path.join(root, 'site'), { recursive: true });
  fs.writeFileSync(path.join(root, 'site', 'data.json'), JSON.stringify(data, null, 1));
  fs.writeFileSync(path.join(root, 'DASHBOARD.md'), renderMarkdown(data));
  console.log(`topics ${topics.length}, submissions ${submissions.length}, developments ${developments.length}, ideas ${ideas.length}`);
};

function monthTitle(ym) {
  return ym ? new Date(ym + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '—';
}
function renderMarkdown(d) {
  const link = (x) => `[#${x.number}](${x.url})`;
  const st = (s) => d.statusText[s] || s || '—';
  const awaiting = d.submissions.filter((s) => ['submitted', 'under-review'].includes(s.status)).concat((d.leadSummaries || []).filter((s) => ['submitted', 'under-review'].includes(s.status)).map((s) => ({ ...s, researcher: `${s.lead} (team summary)` }))).sort((a, b) => b.waitingDays - a.waitingDays);
  const withLead = d.submissions.filter((s) => s.status === 'with-lead').sort((a, b) => b.waitingDays - a.waitingDays);
  const open = d.topics.filter((x) => x.status === 'open').sort((a, b) => (a.due || '').localeCompare(b.due || ''));
  const scored = d.submissions.filter((s) => s.score != null);
  const kpi = [
    ['Open topics', open.length],
    ['Submissions', d.submissions.length],
    ['Awaiting review', awaiting.length],
    ['Approved / combined', d.submissions.filter((s) => ['approved', 'combined'].includes(s.status)).length],
    ['Developments active', d.developments.filter((x) => x.status !== 'completed').length],
    ['Developments completed', d.developments.filter((x) => x.status === 'completed').length],
    ['Avg review score', scored.length ? (scored.reduce((a, s) => a + s.score, 0) / scored.length).toFixed(1) + ' / 5' : '—'],
  ];
  let md = `# ${d.org} — R&D Dashboard\n\n<sub>Auto-generated ${d.generatedAt.slice(0, 16).replace('T', ' ')} UTC · do not edit by hand</sub>\n\n`;
  md += `| ${kpi.map((k) => k[0]).join(' | ')} |\n|${kpi.map(() => '---').join('|')}|\n| ${kpi.map((k) => `**${k[1]}**`).join(' | ')} |\n\n`;

  const thisMonth = d.today.slice(0, 7);
  const deptsWithPeople = d.departments.filter((x) => x.members);
  md += `## 📅 ${monthTitle(thisMonth)} topics\n\n| Department | Topic | Status |\n|---|---|---|\n`;
  md += deptsWithPeople.map((x) => {
    const tp = d.topics.find((y) => y.dept === x.code && y.month === thisMonth && y.assigned);
    return `| ${x.name} | ${tp ? `${link(tp)} ${tp.id} ${tp.title}` : '_Not assigned yet_'} | ${tp ? st(tp.status) : '⏳'} |`;
  }).join('\n') + '\n\n';
  md += `## 🎯 Open topics\n\n| ID | Topic | Dept | Due | Submitted |\n|---|---|---|---|---|\n`;
  md += open.map((x) => `| ${link(x)} ${x.id} | ${x.title} | ${x.dept} | ${x.due || '—'}${x.due && x.due < d.today ? ' ⚠️' : ''} | ${x.submissions}${x.members ? `/${x.members}` : ''} |`).join('\n') || '| | _No open topics_ | | | |';

  md += `\n\n## 👤 Waiting for team leads\n\n| Submission | Researcher | Dept | Waiting |\n|---|---|---|---|\n`;
  md += withLead.map((s) => `| ${link(s)} ${s.id} | ${s.researcher} | ${s.dept} | ${s.waitingDays}d |`).join('\n') || '| _Nothing waiting_ | | | |';
  md += `\n\n## 🔍 Management review (oldest first)\n\n| Submission | Researcher | Dept | Waiting | Status | Flags |\n|---|---|---|---|---|---|\n`;
  md += awaiting.map((s) => `| ${link(s)} ${s.id} | ${s.researcher} | ${s.dept} | ${s.waitingDays}d${s.waitingDays >= 5 ? ' 🔴' : ''} | ${st(s.status)} | ${s.flags.join(', ')} |`).join('\n') || '| _Nothing waiting_ | | | | | |';

  md += `\n\n## 🏢 Departments\n\n| Dept | Members | Topics | Submissions | Contributors | Awaiting | Approved | Dev active | Dev done |\n|---|---|---|---|---|---|---|---|---|\n`;
  md += d.departments.map((x) => `| ${x.name} | ${x.members} | ${x.topics} | ${x.submissions} | ${x.contributors}${x.members ? `/${x.members}` : ''} | ${x.awaiting} | ${x.approved} | ${x.development} | ${x.completed} |`).join('\n');

  md += `\n\n## 🛠️ Development pipeline\n\n| ID | Development | Dept | From | Status | Target |\n|---|---|---|---|---|---|\n`;
  md += d.developments.map((x) => `| ${link(x)} ${x.id} | ${x.title} | ${x.dept} | ${x.linked} | ${st(x.status)} | ${x.target || '—'} |`).join('\n') || '| | _None yet — reviewers use `/develop`_ | | | | |';

  const ideas = d.ideas.filter((x) => x.state === 'open').sort((a, b) => b.votes - a.votes).slice(0, 10);
  md += `\n\n## 💡 Top ideas (by 👍)\n\n| Idea | Dept | By | 👍 | Status |\n|---|---|---|---|---|\n`;
  md += ideas.map((x) => `| ${link(x)} ${x.title} | ${x.dept} | ${x.name} | ${x.votes} | ${st(x.status)} |`).join('\n') || '| _No open ideas_ | | | | |';

  const planned = d.topics.filter((x) => x.status === 'planned' && !x.assigned);
  md += `\n\n<details><summary>🗂️ Suggested topics (${planned.length}) — assign one with /open</summary>\n\n| ID | Topic | Dept | Suggested for |\n|---|---|---|---|\n`;
  md += planned.map((x) => `| ${link(x)} ${x.id} | ${x.title} | ${x.dept} | ${monthTitle(x.month)} |`).join('\n') + '\n\n</details>\n';
  return md;
}
module.exports.renderMarkdown = renderMarkdown;
