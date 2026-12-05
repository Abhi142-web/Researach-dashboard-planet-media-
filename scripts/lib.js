// Shared helpers for the Planet Media R&D system.
// Every script receives an Octokit-style `github` client and the Actions `context`.
const fs = require('fs');
const path = require('path');

const CONFIG = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'config', 'rnd.config.json'), 'utf8')
);

// ---------- Team: config/team.csv tags every person to a department ----------
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
const TEAM_WARNINGS = [];
(function loadTeam() {
  const file = path.join(__dirname, '..', 'config', 'team.csv');
  for (const d of CONFIG.departments) d.members = d.members || [];
  if (!fs.existsSync(file)) return;
  const [head, ...rows] = parseCsv(fs.readFileSync(file, 'utf8'));
  const col = (n) => head.findIndex((h) => h.trim().toLowerCase() === n);
  const [ci, cd, ce, cg, cr] = ['name', 'department', 'email', 'github', 'role'].map(col);
  for (const d of CONFIG.departments) d.members = [];
  for (const r of rows) {
    const name = (r[ci] || '').trim();
    if (!name) continue;
    const depts = (r[cd] || '').split(/[;|]/).map((x) => x.trim()).filter(Boolean); // "SEO; Paid Ads" = member of both
    for (const dn of depts) {
      const n = dn.toLowerCase();
      const d = CONFIG.departments.find((x) => x.name.toLowerCase() === n || x.code.toLowerCase() === n);
      if (!d) { TEAM_WARNINGS.push(`team.csv: unknown department "${dn}" for ${name}`); continue; }
      d.members.push({ name, email: (r[ce] || '').trim(), github: (r[cg] || '').trim().replace(/^@/, ''), lead: /lead/i.test(cr >= 0 ? r[cr] || '' : '') });
    }
  }
})();

// ---------- Form field labels (must match .github/ISSUE_TEMPLATE/*.yml) ----------
const FORMS = {
  submission: {
    researchId: 'Research ID',
    researcher: 'Your name',
    stage: 'Submission stage',
    insights: 'Top 3-5 insights',
    opportunities: 'Major opportunities',
    risks: 'Major risks',
    recommendation: 'Recommended direction',
    attachments: 'Research document / PPT',
    sources: 'Sources & references',
    blockers: 'Blockers / help needed',
    checklist: 'Checklist',
  },
  topic: {
    department: 'Department',
    month: 'Month',
    topic: 'Research topic',
    objective: 'Research objective',
    questions: 'Key questions to answer',
    output: 'Expected output',
    start: 'Start date',
    due: 'Due date',
    references: 'Reference material',
  },
  leadSummary: {
    researchId: 'Research ID',
    lead: 'Team lead',
    forwarded: 'Member research forwarded',
    findings: 'Key findings across the team',
    recommendation: 'Team recommendation to management',
    risks: 'Risks, costs & effort',
    support: 'Decision / support needed from management',
    attachments: 'Team summary document / PPT',
  },
  teamChange: {
    action: 'Change',
    name: 'Full name',
    department: 'Department(s)',
    email: 'Email',
    github: 'GitHub username',
    role: 'Role',
    reason: 'Note',
  },
  idea: {
    department: 'Department',
    name: 'Your name',
    idea: 'Suggested research / improvement',
    why: 'Why it matters',
    benefit: 'Expected benefit',
    output: 'Suggested output',
    attachments: 'Attachments',
  },
  development: {
    linked: 'Linked research ID',
    department: 'Department',
    title: 'Development / implementation',
    type: 'Type',
    objective: 'Problem it solves',
    owner: 'Owner',
    support: 'Build support',
    inputs: 'Data / inputs required',
    handover: 'Data handover status',
    expected: 'Expected improvement',
    target: 'Target completion date',
    demo: 'Output / demo link',
    result: 'Measurement / result',
  },
};

const STATUSES = {
  topic: ['planned', 'open', 'under-review', 'decided'],
  submission: ['with-lead', 'forwarded', 'not-forwarded', 'submitted', 'under-review', 'revision-required', 'approved', 'combined', 'keep-for-future', 'no-action'],
  'lead-summary': ['submitted', 'under-review', 'revision-required', 'approved', 'disapproved', 'keep-for-future'],
  development: ['planned', 'data-collection', 'ready-for-build', 'in-progress', 'testing', 'completed', 'carried-forward'],
  idea: ['new', 'shortlisted', 'converted', 'parked'],
};

const STATUS_TEXT = {
  planned: 'Planned', open: 'Open for research', 'under-review': 'Under review', decided: 'Decided',
  submitted: 'Submitted – awaiting review', 'with-lead': 'With team lead', forwarded: 'Forwarded to management', 'not-forwarded': 'Not forwarded', 'revision-required': 'Revision required', approved: 'Approved',
  combined: 'Combined', 'keep-for-future': 'Keep for future', 'no-action': 'No action', disapproved: 'Disapproved',
  'data-collection': 'Data collection', 'ready-for-build': 'Ready for build', 'in-progress': 'In progress',
  testing: 'Testing', completed: 'Completed', 'carried-forward': 'Carried forward',
  new: 'New', shortlisted: 'Shortlisted', converted: 'Converted to topic', parked: 'Parked',
};

const LABEL_COLORS = {
  type: '1d76db', dept: 'c5def5', month: 'bfd4f2', stage: 'd4c5f9', flag: 'e99695',
  status: {
    planned: 'ededed', open: '0e8a16', 'under-review': 'fbca04', decided: '5319e7',
    submitted: '0075ca', 'with-lead': 'c5def5', forwarded: '1d76db', 'not-forwarded': 'ededed', 'revision-required': 'd93f0b', approved: '0e8a16', combined: '1d76db',
    'keep-for-future': 'c2e0c6', 'no-action': 'b60205', disapproved: 'b60205', 'data-collection': 'fef2c0',
    'ready-for-build': 'bfdadc', 'in-progress': 'fbca04', testing: 'f9d0c4', completed: '0e8a16',
    'carried-forward': 'ededed', new: 'ededed', shortlisted: 'c2e0c6', converted: '0e8a16', parked: 'ededed',
  },
};

// ---------- Parsing ----------
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Parse an issue-form body. Only splits on the known labels, so "###" typed by users is safe. */
function parseForm(body, formName) {
  const labels = Object.values(FORMS[formName]);
  const out = {};
  if (!body) return out;
  const hits = [];
  for (const l of labels) {
    const m = new RegExp('^###\\s+' + escapeRe(l) + '\\s*$', 'm').exec(body);
    if (m) hits.push({ l, start: m.index, end: m.index + m[0].length });
  }
  hits.sort((a, b) => a.start - b.start);
  hits.forEach((h, i) => {
    let v = body.slice(h.end, i + 1 < hits.length ? hits[i + 1].start : body.length).trim();
    if (v === '_No response_' || v === 'None') v = '';
    out[h.l] = v;
  });
  const keyed = {};
  for (const [k, l] of Object.entries(FORMS[formName])) keyed[k] = out[l] || '';
  return keyed;
}

/** Replace (or append) one field's value in an issue-form body. */
function setFormField(body, formName, key, value) {
  const label = FORMS[formName][key];
  const re = new RegExp('(^###\\s+' + escapeRe(label) + '\\s*$)([\\s\\S]*?)(?=^###\\s|(?![\\s\\S]))', 'm');
  if (re.test(body)) return body.replace(re, `$1\n\n${value}\n\n`);
  return `${body.trimEnd()}\n\n### ${label}\n\n${value}\n`;
}

function buildForm(formName, values) {
  return Object.entries(FORMS[formName])
    .map(([k, l]) => `### ${l}\n\n${(values[k] ?? '').toString().trim() || '_No response_'}`)
    .join('\n\n') + '\n';
}

// ---------- Dates (in the configured timezone) ----------
function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: CONFIG.timezone }).format(new Date()); // YYYY-MM-DD
}
function parseDate(s) {
  if (!s) return '';
  s = s.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  let m = /^(\d{1,2})[-\/ ]([A-Za-z]{3})[A-Za-z]*[-\/ ](\d{2,4})$/.exec(s);
  if (m && months[m[2].toLowerCase()]) {
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${y}-${String(months[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})$/.exec(s); // DD-MM-YYYY
  if (m) {
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return '';
}
/** "2026-12", "Dec 2026", "December 2026", "12/2026" -> "2026-12" */
function parseMonth(s) {
  if (!s) return '';
  s = String(s).trim();
  let m = /^(\d{4})-(\d{1,2})$/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}`;
  m = /^(\d{1,2})[\/-](\d{4})$/.exec(s);
  if (m) return `${m[2]}-${m[1].padStart(2, '0')}`;
  const names = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  m = /^([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{4})$/.exec(s);
  if (m && names.includes(m[1].toLowerCase())) return `${m[2]}-${String(names.indexOf(m[1].toLowerCase()) + 1).padStart(2, '0')}`;
  return '';
}
function monthName(ym) {
  if (!ym) return '';
  return new Date(ym + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
function monthEnd(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function daysBetween(a, b) {
  return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
}
function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

// ---------- Departments & people ----------
function deptByName(name) {
  const n = (name || '').trim().toLowerCase();
  return CONFIG.departments.find((d) => d.name.toLowerCase() === n || d.code.toLowerCase() === n);
}
function deptByCode(code) {
  return CONFIG.departments.find((d) => d.code === code);
}
function deptFromLabels(labels) {
  const l = labelNames(labels).find((x) => x.startsWith('dept:'));
  return l ? deptByCode(l.slice(5)) : undefined;
}
function normName(s) {
  return (s || '').toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean);
}
/** Does a submission (author login + typed name) belong to this member? */
function isMember(member, login, typedName) {
  if (member.github && login && member.github.toLowerCase() === login.toLowerCase()) return true;
  const a = normName(member.name), b = normName(typedName);
  if (!a.length || !b.length) return false;
  return a[0] === b[0] || b.includes(a[0]) || a.includes(b[0]);
}
function leadsOf(dept) {
  return (dept?.members || []).filter((m) => m.lead);
}
/** Permission check: only by GitHub username listed in team.csv (names can be typed by anyone). */
function isLeadOf(dept, login) {
  if (!login) return false;
  return leadsOf(dept).some((m) => m.github && m.github.toLowerCase() === login.toLowerCase());
}
/** Routing check: is the person who submitted one of the department's leads? */
function submitterIsLead(dept, login, typedName) {
  return leadsOf(dept).some((m) => isMember(m, login, typedName));
}
function mention(member) {
  return member.github ? `@${member.github}` : member.name;
}

// ---------- Labels ----------
function labelNames(labels) {
  return (labels || []).map((l) => (typeof l === 'string' ? l : l.name));
}
function getStatus(issue) {
  const l = labelNames(issue.labels).find((x) => x.startsWith('status:'));
  return l ? l.slice(7) : '';
}
function issueType(issue) {
  const l = labelNames(issue.labels).find((x) => x.startsWith('type:'));
  return l ? l.slice(5) : '';
}
function labelColor(name) {
  const [ns, v] = name.split(':');
  if (ns === 'status') return LABEL_COLORS.status[v] || 'ededed';
  return LABEL_COLORS[ns] || 'ededed';
}

function makeApi(github, context) {
  const { owner, repo } = context.repo;
  const ensured = new Set();

  async function ensureLabel(name) {
    if (ensured.has(name)) return;
    try {
      await github.rest.issues.getLabel({ owner, repo, name });
    } catch (e) {
      if (e.status !== 404) throw e;
      try {
        await github.rest.issues.createLabel({ owner, repo, name, color: labelColor(name) });
      } catch (e2) {
        if (e2.status !== 422) throw e2; // already exists (race)
      }
    }
    ensured.add(name);
  }

  async function addLabels(issue_number, labels) {
    for (const l of labels) await ensureLabel(l);
    await github.rest.issues.addLabels({ owner, repo, issue_number, labels });
  }

  async function removeLabel(issue_number, name) {
    try {
      await github.rest.issues.removeLabel({ owner, repo, issue_number, name });
    } catch (e) {
      if (e.status !== 404) throw e;
    }
  }

  async function setStatus(issue, status) {
    for (const l of labelNames(issue.labels)) {
      if (l.startsWith('status:') && l !== `status:${status}`) await removeLabel(issue.number, l);
      if (l === 'flag:review-overdue' && !['submitted', 'with-lead'].includes(status)) await removeLabel(issue.number, l);
    }
    await addLabels(issue.number, [`status:${status}`]);
    issue.labels = labelNames(issue.labels).filter((l) => !l.startsWith('status:')).concat(`status:${status}`);
  }

  async function listByType(type, state = 'all') {
    return github.paginate(github.rest.issues.listForRepo, {
      owner, repo, labels: `type:${type}`, state, per_page: 100,
    });
  }

  async function comment(issue_number, body) {
    return github.rest.issues.createComment({ owner, repo, issue_number, body });
  }

  /** Create or update a bot comment identified by a hidden marker. */
  async function upsertComment(issue_number, marker, body) {
    const comments = await github.paginate(github.rest.issues.listComments, { owner, repo, issue_number, per_page: 100 });
    const tag = `<!-- ${marker} -->`;
    const existing = comments.find((c) => (c.body || '').includes(tag));
    const full = `${tag}\n${body}`;
    if (existing) {
      if (existing.body !== full) await github.rest.issues.updateComment({ owner, repo, comment_id: existing.id, body: full });
      return existing;
    }
    return (await github.rest.issues.createComment({ owner, repo, issue_number, body: full })).data;
  }

  async function update(issue_number, fields) {
    return github.rest.issues.update({ owner, repo, issue_number, ...fields });
  }

  async function isReviewer(login) {
    if (!login) return false;
    if ((CONFIG.reviewers || []).map((r) => r.toLowerCase()).includes(login.toLowerCase())) return true;
    try {
      const { data } = await github.rest.repos.getCollaboratorPermissionLevel({ owner, repo, username: login });
      return ['admin', 'maintain', 'write'].includes(data.permission) || ['admin', 'maintain', 'write'].includes(data.role_name);
    } catch {
      return false;
    }
  }

  async function triggerDashboard() {
    try {
      await github.rest.actions.createWorkflowDispatch({ owner, repo, workflow_id: 'dashboard.yml', ref: context.ref?.replace('refs/heads/', '') || 'main' });
    } catch (e) {
      console.log('Dashboard refresh not triggered:', e.message);
    }
  }

  const issueUrl = (n) => `https://github.com/${owner}/${repo}/issues/${n}`;
  const newIssueUrl = (template, params) =>
    `https://github.com/${owner}/${repo}/issues/new?template=${template}&` +
    Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

  return { owner, repo, ensureLabel, addLabels, removeLabel, setStatus, listByType, comment, upsertComment, update, isReviewer, triggerDashboard, issueUrl, newIssueUrl };
}

// ---------- IDs ----------
const ID_RE = /^\[((?:[A-Z]+-[A-Z]+|IDEA)-\d{3}(?:-S\d{2}|-L)?)\]/;
function idOf(issue) {
  const m = ID_RE.exec(issue.title || '');
  return m ? m[1] : '';
}
function stripId(title) {
  return (title || '').replace(ID_RE, '').replace(/^\s*(Topic|Submission|Idea|Development):\s*/i, '').trim();
}
function nextNumber(issues, prefix) {
  let max = 0;
  for (const i of issues) {
    const id = idOf(i);
    if (id.startsWith(prefix)) {
      const n = parseInt(id.slice(prefix.length).slice(0, 3), 10);
      if (n > max) max = n;
    }
  }
  return max + 1;
}
const pad = (n, w = 3) => String(n).padStart(w, '0');

function hasLink(text) {
  return /https?:\/\/\S+/.test(text || '');
}

// ---------- Team changes (pure, so it can be tested) ----------
const csvCell = (v) => (/[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));
/** Apply one add/update/remove to team.csv text. Returns { csv, message } or throws an Error with a friendly message. */
function applyTeamChange(csvText, ch) {
  const [head, ...rows] = parseCsv(csvText);
  const cols = ['name', 'department', 'email', 'github', 'role'];
  const idx = cols.map((c) => head.findIndex((h) => h.trim().toLowerCase() === c));
  if (idx.some((i) => i < 0)) throw new Error('config/team.csv is missing one of the columns: ' + cols.join(', '));
  const people = rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, (r[idx[i]] || '').trim()])));
  const norm = (x) => (x || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const name = (ch.name || '').trim().replace(/\s+/g, ' ');
  if (!name) throw new Error('Please give the person\'s full name.');
  let i = people.findIndex((p) => norm(p.name) === norm(name));
  if (i < 0 && ch.action !== 'add') {
    const firsts = people.map((p, k) => [k, norm(p.name).split(' ')[0]]).filter(([, f]) => f === norm(name).split(' ')[0]);
    if (firsts.length === 1) i = firsts[0][0];
  }
  const depts = (ch.department || '').split(/[;|,]/).map((x) => x.trim()).filter(Boolean);
  for (const d of depts) if (!deptByName(d)) throw new Error(`Unknown department "${d}". Use one of: ${CONFIG.departments.map((x) => x.name).join(', ')}.`);
  const deptText = depts.map((d) => deptByName(d).name).join('; ');
  const email = (ch.email || '').trim();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error(`"${email}" doesn't look like an email address.`);
  const github = (ch.github || '').trim().replace(/^@/, '');
  const role = /lead/i.test(ch.role || '') ? 'lead' : /member/i.test(ch.role || '') ? '' : null;
  let message;
  if (ch.action === 'add') {
    if (i >= 0) throw new Error(`${people[i].name} is already in the team list (${people[i].department}). Use "Update person" instead.`);
    if (!deptText) throw new Error('Please choose a department for the new person.');
    people.push({ name, department: deptText, email, github, role: role || '' });
    message = `Added **${name}** to ${deptText}${role === 'lead' ? ' as team lead' : ''}${email ? ` (${email})` : ' — no email yet, so they won\'t get emails'}.`;
  } else if (ch.action === 'remove') {
    if (i < 0) throw new Error(`Couldn't find "${name}" in the team list.`);
    message = `Removed **${people[i].name}** (${people[i].department}). Their past submissions stay in the history.`;
    people.splice(i, 1);
  } else if (ch.action === 'update') {
    if (i < 0) throw new Error(`Couldn't find "${name}" in the team list. Use "Add person" for someone new.`);
    const p = people[i], was = { ...p };
    if (deptText) p.department = deptText;
    if (email) p.email = email;
    if (github) p.github = github;
    if (role !== null) p.role = role;
    const diff = cols.filter((c) => was[c] !== p[c]).map((c) => `${c}: ${was[c] || '—'} → ${p[c] || '—'}`);
    if (!diff.length) throw new Error(`Nothing to change for ${p.name} — fill in the fields that should change.`);
    message = `Updated **${p.name}**: ${diff.join('; ')}.`;
  } else throw new Error('Choose Add person, Update person or Remove person.');
  const csv = [head.join(',')].concat(people.map((p) => head.map((h) => csvCell(p[h.trim().toLowerCase()] ?? '')).join(','))).join('\n') + '\n';
  return { csv, message };
}

module.exports = {
  CONFIG, TEAM_WARNINGS, parseCsv, applyTeamChange, FORMS, STATUSES, STATUS_TEXT, parseForm, setFormField, buildForm,
  today, parseDate, parseMonth, monthName, monthEnd, addDays, daysBetween, fmtDate,
  deptByName, deptByCode, deptFromLabels, isMember, mention, leadsOf, isLeadOf, submitterIsLead,
  labelNames, getStatus, issueType, labelColor, makeApi,
  idOf, stripId, nextNumber, pad, hasLink, ID_RE,
};
