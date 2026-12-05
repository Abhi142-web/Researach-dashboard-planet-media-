// Slash commands typed in issue comments.
const L = require('./lib');
const makeOps = require('./ops');
const mailer = require('./mailer');

const DECISIONS = {
  approve: { status: 'approved', close: 'completed', icon: '✅', text: 'Approved' },
  combine: { status: 'combined', close: 'completed', icon: '🔗', text: 'Combined with other findings' },
  hold: { status: 'keep-for-future', close: 'not_planned', icon: '🗃️', text: 'Kept for future' },
  reject: { status: 'no-action', close: 'not_planned', icon: '⛔', text: 'No action' },
  disapprove: { status: 'disapproved', close: 'not_planned', icon: '❌', text: 'Disapproved' },
  revise: { status: 'revision-required', close: null, icon: '✏️', text: 'Revision required' },
};

/** "/approve 4 4 5 3 4 Great work" -> { cmd, args, scores, notes } */
function parse(body) {
  const lines = (body || '').trim().split('\n');
  const m = /^\/([a-z-]+)\b(.*)$/i.exec(lines[0].trim());
  if (!m) return null;
  const cmd = m[1].toLowerCase();
  let rest = m[2].trim();
  let scores = null;
  const sm = /^((?:[1-5]\s+){4}[1-5])\b\s*/.exec(rest);
  if (sm) { scores = sm[1].split(/\s+/).map(Number); rest = rest.slice(sm[0].length); }
  const refs = [...rest.matchAll(/#(\d+)/g)].map((x) => +x[1]);
  const notes = [rest, ...lines.slice(1)].join('\n').trim();
  return { cmd, rest, scores, refs, notes };
}

function scoreCard(scores) {
  if (!scores) return '';
  const total = scores.reduce((a, b) => a + b, 0);
  return '\n\n| Criterion | Score |\n|---|---|\n' +
    L.CONFIG.rubric.map((r, i) => `| ${r.label} | ${'★'.repeat(scores[i])}${'☆'.repeat(5 - scores[i])} ${scores[i]}/5 |`).join('\n') +
    `\n| **Total** | **${total}/25** (${(total / 5).toFixed(1)} avg) |`;
}

module.exports = async ({ github, context }) => {
  const { issue, comment } = context.payload;
  if (issue.pull_request) return;
  const p = parse(comment.body);
  if (!p) return;
  const o = makeOps(github, context);
  const { api } = o;
  const actor = comment.user.login;
  const reviewer = await api.isReviewer(actor);
  const type = L.issueType(issue);
  const deny = () => api.comment(issue.number, `🔒 @${actor} \`/${p.cmd}\` is for reviewers (people with write access to this repo, or listed in \`config/rnd.config.json\`).`);
  const react = (content) => github.rest.reactions.createForIssueComment({ owner: api.owner, repo: api.repo, comment_id: comment.id, content }).catch(() => {});
  const review = (decision) => `<!-- rnd-review ${JSON.stringify({ by: actor, decision, scores: p.scores, at: comment.created_at })} -->`;

  // ----- Submissions & team summaries -----
  if (type === 'submission' || type === 'lead-summary') {
    const dept = L.deptFromLabels(issue.labels);
    const lead = type === 'submission' && L.isLeadOf(dept, actor);
    const member = () => {
      const researcher = L.parseForm(issue.body, 'submission').researcher;
      return (dept?.members || []).find((m) => L.isMember(m, issue.user.login, researcher));
    };
    if (['forward', 'notuseful'].includes(p.cmd)) {
      if (type !== 'submission') return;
      if (!(lead || reviewer)) return api.comment(issue.number, `🔒 @${actor} only the ${dept?.name || ''} team lead can \`/${p.cmd}\` research.`);
      const fwd = p.cmd === 'forward';
      if (!fwd && !p.notes) return api.comment(issue.number, 'Please add a short reason so the member can learn from it: `/notuseful Already covered by #12; no cost data`');
      await api.setStatus(issue, fwd ? 'forwarded' : 'not-forwarded');
      await api.removeLabel(issue.number, 'flag:lead-revision');
      const mail = await mailer.leadDecisionToMember({ member: member(), submission: issue, forwarded: fwd, notes: p.notes, lead: actor });
      await api.comment(issue.number, `${review(fwd ? 'forward' : 'notuseful')}\n${fwd ? '➡️ **Forwarded to management**' : '⏹️ **Not forwarded**'} by team lead @${actor}${scoreCard(p.scores)}${p.notes ? `\n\n**Notes:** ${p.notes}` : ''}${mail ? `\n\n${mail}` : ''}`);
      if (!fwd) await api.update(issue.number, { state: 'closed', state_reason: 'not_planned' });
    } else if (p.cmd === 'ready') {
      if (!(reviewer || lead || actor === issue.user.login)) return deny();
      const back = L.labelNames(issue.labels).includes('flag:lead-revision') ? 'with-lead' : 'under-review';
      await api.setStatus(issue, back);
      await api.removeLabel(issue.number, 'flag:lead-revision');
      if (issue.state === 'closed') await api.update(issue.number, { state: 'open' });
      await api.comment(issue.number, `🔁 Resubmitted by @${actor} — back with ${back === 'with-lead' ? 'the team lead' : 'management'} for review.`);
    } else if (p.cmd === 'score') {
      if (!(reviewer || lead)) return deny();
      if (!p.scores) return api.comment(issue.number, `Usage: \`/score R F E I C\` — five numbers 1-5 for ${L.CONFIG.rubric.map((r) => r.label).join(', ')}.`);
      if (L.getStatus(issue) === 'submitted' && reviewer) await api.setStatus(issue, 'under-review');
      await api.comment(issue.number, `${review('score')}\n🧮 **Review by @${actor}**${scoreCard(p.scores)}${p.notes ? `\n\n**Notes:** ${p.notes}` : ''}`);
    } else if (DECISIONS[p.cmd]) {
      const leadRevise = p.cmd === 'revise' && lead && !reviewer;
      if (!(reviewer || leadRevise)) return lead ? api.comment(issue.number, `🔒 @${actor} as team lead you can \`/forward\`, \`/revise\` or \`/notuseful\` — approvals are made by management.`) : deny();
      if (type === 'lead-summary' && p.cmd === 'combine') return;
      const d = DECISIONS[type === 'lead-summary' && p.cmd === 'reject' ? 'disapprove' : p.cmd];
      if (p.cmd === 'revise' && !p.notes) return api.comment(issue.number, 'Please say what needs to change: `/revise Add a cost comparison and sources`');
      await api.setStatus(issue, d.status);
      if (leadRevise) await api.addLabels(issue.number, ['flag:lead-revision']);
      let mail = '';
      if (p.cmd === 'revise') {
        const target = type === 'lead-summary'
          ? (L.leadsOf(dept).find((m) => m.github && m.github.toLowerCase() === issue.user.login.toLowerCase()) || L.leadsOf(dept)[0])
          : member();
        mail = await mailer.revisionRequested({ member: target, submission: issue, notes: p.notes, reviewer: actor });
      }
      const combined = p.cmd === 'combine' && p.refs.length ? `\n\nCombined with: ${p.refs.map((r) => `#${r}`).join(', ')}` : '';
      await api.comment(issue.number,
        `${review(p.cmd)}\n${d.icon} **${d.text}** by @${actor}${scoreCard(p.scores)}` +
        (p.notes ? `\n\n**Notes:** ${p.notes.replace(/#\d+/g, (x) => x)}` : '') + combined +
        (p.cmd === 'revise' ? `\n\n@${issue.user.login} please update the submission (edit the issue or add files in a comment), then comment \`/ready\`.` : '') + (mail ? `\n\n${mail}` : ''));
      for (const r of p.cmd === 'combine' ? p.refs : []) {
        const { data: other } = await github.rest.issues.get({ owner: api.owner, repo: api.repo, issue_number: r });
        if (L.issueType(other) === 'submission' && !['approved', 'combined'].includes(L.getStatus(other))) {
          await api.setStatus(other, 'combined');
          await api.comment(r, `${review('combine')}\n🔗 **Combined** with #${issue.number} by @${actor}.`);
          await api.update(r, { state: 'closed', state_reason: 'completed' });
        }
      }
      if (d.close) await api.update(issue.number, { state: 'closed', state_reason: d.close });
    } else if (p.cmd === 'develop') {
      if (!reviewer) return deny();
      const rid = L.idOf(issue).replace(/-(S\d{2}|L)$/, '');
      const dev = await o.createDevelopment({ researchId: rid, department: dept.code, title: p.notes || L.stripId(issue.title).replace(/ — .*$/, ''), from: `#${issue.number}` });
      await api.comment(issue.number, `🛠️ Development **${dev.id}** created: #${dev.number}`);
    } else return;
    const rid = L.idOf(issue).replace(/-(S\d{2}|L)$/, '');
    const topic = rid && (await o.findTopic(rid));
    if (topic) await o.updateTracker(topic);
  }

  // ----- Topics -----
  else if (type === 'topic') {
    if (!reviewer) return ['open', 'close', 'extend', 'decide', 'develop'].includes(p.cmd) ? deny() : undefined;
    const dates = (p.rest.match(/\d{4}-\d{2}-\d{2}/g) || []);
    if (p.cmd === 'open') {
      await o.openTopic(issue, dates[0], dates[1]);
    } else if (p.cmd === 'extend') {
      if (!dates[0]) return api.comment(issue.number, 'Usage: `/extend 2026-12-20`');
      const body = L.setFormField(issue.body, 'topic', 'due', dates[0]);
      await api.update(issue.number, { body, state: 'open' });
      issue.body = body;
      await api.setStatus(issue, 'open');
      await api.removeLabel(issue.number, 'flag:due-soon-reminded');
      await api.comment(issue.number, `📅 Due date extended to **${L.fmtDate(dates[0])}** by @${actor}.`);
      await o.updateTracker(issue);
    } else if (p.cmd === 'close') {
      await api.setStatus(issue, 'under-review');
      await api.comment(issue.number, `🔒 Submissions closed by @${actor}. Now under review.`);
      await o.updateTracker(issue);
    } else if (p.cmd === 'decide') {
      await api.setStatus(issue, 'decided');
      await api.comment(issue.number, `${review('decide')}\n🏁 **Topic decision** by @${actor}${p.notes ? `\n\n${p.notes}` : ''}`);
      await o.updateTracker(issue);
      await api.update(issue.number, { state: 'closed', state_reason: 'completed' });
    } else if (p.cmd === 'develop') {
      const dept = L.deptFromLabels(issue.labels);
      const dev = await o.createDevelopment({ researchId: L.idOf(issue), department: dept.code, title: p.notes || L.stripId(issue.title) });
      await api.comment(issue.number, `🛠️ Development **${dev.id}** created: #${dev.number}`);
    } else return;
  }

  // ----- Developments -----
  else if (type === 'development') {
    if (p.cmd !== 'status') return;
    if (!(reviewer || actor === issue.user.login)) return deny();
    const s = p.rest.split(/\s+/)[0]?.toLowerCase();
    if (!L.STATUSES.development.includes(s)) return api.comment(issue.number, `Usage: \`/status ${L.STATUSES.development.join(' | ')}\``);
    await api.setStatus(issue, s);
    await api.comment(issue.number, `📌 Status → **${L.STATUS_TEXT[s]}** (@${actor})${p.notes.replace(s, '').trim() ? `\n\n${p.notes.replace(s, '').trim()}` : ''}`);
    if (s === 'completed') {
      const f = L.parseForm(issue.body, 'development');
      if (!f.result) await api.comment(issue.number, '📏 Please edit the issue and fill **Measurement / result** — what actually improved?');
      await api.update(issue.number, { state: 'closed', state_reason: 'completed' });
    }
  }

  // ----- Ideas -----
  else if (type === 'idea') {
    if (!['shortlist', 'convert', 'park'].includes(p.cmd)) return;
    if (!reviewer) return deny();
    if (p.cmd === 'shortlist') await api.setStatus(issue, 'shortlisted');
    if (p.cmd === 'park') { await api.setStatus(issue, 'parked'); await api.update(issue.number, { state: 'closed', state_reason: 'not_planned' }); }
    if (p.cmd === 'convert') {
      const f = L.parseForm(issue.body, 'idea');
      const dept = L.deptByName(f.department);
      const month = L.parseMonth((p.rest.match(/\d{4}-\d{1,2}|[A-Za-z]{3,9}\s+\d{4}/) || [''])[0]);
      const body = L.buildForm('topic', { department: dept.name, month: month ? L.monthName(month) : '', topic: f.idea, objective: f.why, questions: '', output: f.output, start: '', due: '', references: `From idea #${issue.number} by ${f.name}\n\n${f.attachments}` });
      const { data } = await github.rest.issues.create({ owner: api.owner, repo: api.repo, title: `Topic: ${f.idea}`, body, labels: ['type:topic'] });
      await o.registerTopic({ ...data, labels: ['type:topic'] }, { suggestion: true });
      await api.setStatus(issue, 'converted');
      await api.comment(issue.number, `🎯 Converted into topic #${data.number}. Thanks for the idea!`);
      await api.update(issue.number, { state: 'closed', state_reason: 'completed' });
    }
    if (p.cmd !== 'convert') await api.comment(issue.number, `${p.cmd === 'shortlist' ? '⭐ Shortlisted' : '🅿️ Parked'} by @${actor}.`);
  } else return;

  await react('+1');
  await api.triggerDashboard();
};

module.exports.parse = parse;
