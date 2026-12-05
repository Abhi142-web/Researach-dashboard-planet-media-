// Email notifications over SMTP (Google Workspace, Outlook/365, Brevo, SendGrid… any SMTP server).
// Credentials come from repository secrets: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM.
const L = require('./lib');

let transport = null; // tests can inject a fake with setTransport()

function getTransport() {
  if (transport) return transport;
  const e = process.env;
  if (!e.SMTP_HOST || !e.SMTP_USER || !e.SMTP_PASS) return null;
  let nodemailer;
  try { nodemailer = require('nodemailer'); } catch { return null; }
  const port = +(e.SMTP_PORT || 587);
  const t = nodemailer.createTransport({ host: e.SMTP_HOST, port, secure: port === 465, auth: { user: e.SMTP_USER, pass: e.SMTP_PASS } });
  transport = (msg) => t.sendMail({ from: e.MAIL_FROM || `${L.CONFIG.organisation} R&D <${e.SMTP_USER}>`, ...msg });
  return transport;
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const para = (s) => esc(s).replace(/\n/g, '<br>');

function layout({ heading, intro, rows = [], sections = [], button, footer }) {
  return `<!DOCTYPE html><html><body style="margin:0;background:#f4f4f2;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#191919">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f2;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #e4e4e0;border-radius:12px">
<tr><td style="padding:24px 28px 8px;font-size:12px;color:#666">${esc(L.CONFIG.organisation)} · R&amp;D</td></tr>
<tr><td style="padding:0 28px;font-size:22px;font-weight:700;line-height:1.25">${esc(heading)}</td></tr>
<tr><td style="padding:12px 28px 4px;font-size:15px;line-height:1.55">${intro}</td></tr>
${rows.length ? `<tr><td style="padding:8px 28px"><table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px">${rows.map(([k, v]) => `<tr><td style="padding:3px 16px 3px 0;color:#666;white-space:nowrap">${esc(k)}</td><td style="padding:3px 0;font-weight:600">${esc(v)}</td></tr>`).join('')}</table></td></tr>` : ''}
${sections.filter(([, v]) => v).map(([k, v]) => `<tr><td style="padding:10px 28px 0;font-size:13px;color:#666;font-weight:600">${esc(k)}</td></tr><tr><td style="padding:4px 28px 0;font-size:15px;line-height:1.55">${para(v)}</td></tr>`).join('')}
${button ? `<tr><td style="padding:22px 28px 8px"><a href="${esc(button.url)}" style="display:inline-block;background:#257de0;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px">${esc(button.label)}</a></td></tr>` : ''}
<tr><td style="padding:16px 28px 24px;font-size:12px;color:#8a8a8a;line-height:1.5">${footer || 'You are receiving this because you are listed in this department in the R&amp;D team list.'}</td></tr>
</table></td></tr></table></body></html>`;
}

/** Send one email per person. Returns { sent:[names], missing:[names without email], failed:[names], skipped:reason } */
async function sendEach(people, build) {
  const result = { sent: [], missing: [], failed: [], skipped: '' };
  if (L.CONFIG.email?.enabled === false) { result.skipped = 'email disabled in config'; return result; }
  const send = getTransport();
  if (!send) { result.skipped = 'SMTP secrets not set'; return result; }
  for (const p of people) {
    if (!p.email) { result.missing.push(p.name); continue; }
    try {
      await send({ to: `${p.name} <${p.email}>`, ...build(p) });
      result.sent.push(p.name);
    } catch (e) {
      console.log(`Email to ${p.email} failed: ${e.message}`);
      result.failed.push(p.name);
    }
  }
  return result;
}

function summary(r, what) {
  if (r.skipped) return `📧 ${what}: not emailed (${r.skipped}).`;
  const parts = [];
  if (r.sent.length) parts.push(`emailed ${r.sent.length} (${r.sent.join(', ')})`);
  if (r.missing.length) parts.push(`no email on file for ${r.missing.join(', ')} — add it in \`config/team.csv\``);
  if (r.failed.length) parts.push(`⚠️ failed for ${r.failed.join(', ')}`);
  return parts.length ? `📧 ${what}: ${parts.join('; ')}.` : '';
}

const first = (name) => (name || '').split(/\s+/)[0];

async function topicAssigned({ dept, topic, fields, start, due, submitUrl, topicUrl, monthLabel }) {
  if (L.CONFIG.email?.onTopicAssigned === false) return '';
  const id = L.idOf(topic), title = L.stripId(topic.title);
  const cc = L.CONFIG.email?.ccManagementOnTopicAssigned ? (L.CONFIG.email?.management || []).join(', ') || undefined : undefined;
  const r = await sendEach(dept.members, (p) => ({
    cc,
    subject: `${monthLabel ? monthLabel + ' ' : ''}R&D topic for ${dept.name}: ${title}`,
    text: `Hi ${first(p.name)},\n\nYour department's research topic${monthLabel ? ' for ' + monthLabel : ''} has been assigned.\n\n${id} — ${title}\nDue: ${L.fmtDate(due)}\n\n${fields.objective || ''}\n\nSubmit your research: ${submitUrl}\nTopic: ${topicUrl}\n`,
    html: layout({
      heading: title,
      intro: `Hi ${esc(first(p.name))},<br><br>Your department's research topic${monthLabel ? ` for <b>${esc(monthLabel)}</b>` : ''} has been assigned. Please research it independently and submit your findings with your PPT/PDF attached.`,
      rows: [['Research ID', id], ['Department', dept.name], ['Starts', L.fmtDate(start)], ['Checkpoint', L.fmtDate(L.addDays(start, Math.floor(L.daysBetween(start, due) / 2)))], ['Due', L.fmtDate(due)]],
      sections: [['Objective', fields.objective], ['Key questions', fields.questions], ['Expected output', fields.output]],
      button: { label: 'Submit your research', url: submitUrl },
      footer: `Topic details and who has submitted: <a href="${esc(topicUrl)}" style="color:#257de0">${esc(id)}</a>. You are receiving this because you are listed under ${esc(dept.name)} in the R&amp;D team list.`,
    }),
  }));
  return summary(r, 'Topic email');
}

async function dueSoon({ dept, topic, missing, due, left, submitUrl }) {
  if (L.CONFIG.email?.onDueSoon === false || !missing.length) return '';
  const title = L.stripId(topic.title);
  const when = left === 0 ? 'today' : left === 1 ? 'tomorrow' : `in ${left} days`;
  const r = await sendEach(missing, (p) => ({
    subject: `Reminder: R&D research due ${when} — ${title}`,
    text: `Hi ${first(p.name)},\n\nYour research on "${title}" is due ${when} (${L.fmtDate(due)}) and we haven't received your submission yet.\n\nSubmit here: ${submitUrl}\n`,
    html: layout({
      heading: `Research due ${when}`,
      intro: `Hi ${esc(first(p.name))},<br><br>Your research on <b>${esc(title)}</b> is due <b>${esc(when)}</b> (${esc(L.fmtDate(due))}) and we haven't received your submission yet. If you're stuck, submit what you have as a checkpoint and note your blockers.`,
      button: { label: 'Submit your research', url: submitUrl },
    }),
  }));
  return summary(r, 'Reminder email');
}

async function revisionRequested({ member, submission, notes, reviewer }) {
  if (L.CONFIG.email?.onRevisionRequested === false || !member) return '';
  const r = await sendEach([member], (p) => ({
    subject: `Revision requested: ${L.idOf(submission)}`,
    text: `Hi ${first(p.name)},\n\n${reviewer} asked for a revision on your research submission ${L.idOf(submission)}:\n\n${notes}\n\nUpdate it and comment /ready: ${submission.html_url}\n`,
    html: layout({
      heading: 'Revision requested',
      intro: `Hi ${esc(first(p.name))},<br><br><b>${esc(reviewer)}</b> reviewed your submission <b>${esc(L.idOf(submission))}</b> and asked for a revision.`,
      sections: [['What to change', notes]],
      button: { label: 'Open your submission', url: submission.html_url },
      footer: 'Update the submission (edit it or add files in a comment), then comment <b>/ready</b> to send it back for review.',
    }),
  }));
  return summary(r, 'Revision email');
}


const on = (k) => L.CONFIG.email?.[k] !== false;
const mgmt = () => (L.CONFIG.email?.management || []).map((e) => ({ name: e.split('@')[0], email: e }));

async function newSubmissionToLead({ leads, submission, f, dept, topicTitle }) {
  if (!on('onNewSubmissionToLead') || !leads.length) return '';
  const r = await sendEach(leads, (p) => ({
    subject: `New research from ${f.researcher}: ${topicTitle}`,
    text: `Hi ${first(p.name)},\n\n${f.researcher} submitted research on "${topicTitle}" (${L.idOf(submission)}).\n\nRecommended direction:\n${f.recommendation}\n\nReview it: ${submission.html_url}\nComment /forward if it's useful for management, /revise <notes> to send it back, or /notuseful <notes>.\n`,
    html: layout({
      heading: `New research from ${f.researcher}`,
      intro: `Hi ${esc(first(p.name))},<br><br><b>${esc(f.researcher)}</b> submitted research on <b>${esc(topicTitle)}</b>. As ${esc(dept.name)} team lead, you decide whether it goes to management.`,
      rows: [['Submission', L.idOf(submission)], ['Stage', /checkpoint/i.test(f.stage) ? 'Day-15 checkpoint' : 'Final']],
      sections: [['Top insights', f.insights], ['Recommended direction', f.recommendation], ['Attachment', f.attachments]],
      button: { label: 'Review submission', url: submission.html_url },
      footer: 'On the submission, comment <b>/forward</b> (useful — send to management), <b>/revise &lt;what to change&gt;</b>, or <b>/notuseful &lt;reason&gt;</b>. You can add scores too, e.g. <b>/forward 4 4 5 3 4</b>.',
    }),
  }));
  return summary(r, 'Lead notified');
}

/** The month-end pack: everything the team submitted, for the lead to summarise. */
async function teamPack({ leads, dept, topic, items, missing, leadDue, writeUrl }) {
  if (!on('onTeamPackToLead') || !leads.length) return '';
  const title = L.stripId(topic.title);
  const block = (it) => `<tr><td style="padding:14px 28px 0"><div style="border:1px solid #e4e4e0;border-radius:10px;padding:12px 14px">
    <div style="font-weight:700">${esc(it.name)} <span style="font-weight:400;color:#666">· ${esc(it.id)} · ${esc(it.status)}</span></div>
    <div style="font-size:13px;color:#666;margin-top:8px">Top insights</div><div style="font-size:14px;line-height:1.5">${para(it.insights || '—')}</div>
    <div style="font-size:13px;color:#666;margin-top:8px">Recommended direction</div><div style="font-size:14px;line-height:1.5">${para(it.recommendation || '—')}</div>
    <div style="font-size:13px;margin-top:8px"><a href="${esc(it.url)}" style="color:#257de0">Open submission</a>${it.link ? ` · <a href="${esc(it.link)}" style="color:#257de0">Attachment</a>` : ' · <span style="color:#d8312b">no attachment</span>'}</div></div></td></tr>`;
  const r = await sendEach(leads, (p) => ({
    subject: `Team summary pack: ${title} (${items.length} submissions)`,
    text: `Hi ${first(p.name)},\n\nSubmissions for "${title}" are closed. ${items.length} received${missing.length ? `; missing: ${missing.map((m) => m.name).join(', ')}` : ''}.\n\n` +
      items.map((it) => `■ ${it.name} (${it.id}, ${it.status})\nInsights:\n${it.insights}\nRecommendation:\n${it.recommendation}\n${it.url}\n`).join('\n') +
      `\nPlease forward the useful ones and write your team summary for management by ${L.fmtDate(leadDue)}: ${writeUrl}\n`,
    html: layout({
      heading: `Your team's research: ${title}`,
      intro: `Hi ${esc(first(p.name))},<br><br>Submissions are closed. Here is everything your team submitted. Please <b>/forward</b> the useful ones, then write one <b>team summary for management</b> by <b>${esc(L.fmtDate(leadDue))}</b>.`,
      rows: [['Received', `${items.length} of ${dept.members.length}`], ['Missing', missing.map((m) => m.name).join(', ') || 'none'], ['Summary due', L.fmtDate(leadDue)]],
      button: { label: 'Write team summary', url: writeUrl },
      footer: 'Only your team summary and the research you forward go to management.',
    }).replace('</table></td></tr></table></body>', items.map(block).join('') + '<tr><td style="padding:20px"></td></tr></table></td></tr></table></body>'),
  }));
  return summary(r, 'Team pack');
}

async function leadDecisionToMember({ member, submission, forwarded, notes, lead }) {
  if (!on('onLeadDecisionToMember') || !member) return '';
  const r = await sendEach([member], (p) => ({
    subject: forwarded ? `Your research was forwarded to management: ${L.idOf(submission)}` : `Team lead feedback on ${L.idOf(submission)}`,
    text: `Hi ${first(p.name)},\n\n${forwarded ? `${lead} found your research useful and forwarded it to management.` : `${lead} reviewed your research and decided not to forward it this time.`}\n${notes ? `\nNotes: ${notes}\n` : ''}\n${submission.html_url}\n`,
    html: layout({
      heading: forwarded ? 'Forwarded to management 🎉' : 'Team lead feedback',
      intro: `Hi ${esc(first(p.name))},<br><br>${forwarded ? `<b>${esc(lead)}</b> found your research useful and forwarded it to management.` : `<b>${esc(lead)}</b> reviewed your research and decided not to forward it this time. Thanks for the effort — the feedback below should help next month.`}`,
      sections: [['Notes', notes]],
      button: { label: 'Open your submission', url: submission.html_url },
    }),
  }));
  return summary(r, 'Member notified');
}

async function leadSummaryToManagement({ dept, summaryIssue, f, topicTitle, forwardedCount }) {
  if (!on('onLeadSummaryToManagement')) return '';
  const people = mgmt();
  if (!people.length) return '📧 Management not emailed (add addresses to `email.management` in config/rnd.config.json).';
  const r = await sendEach(people, () => ({
    subject: `${dept.name} team summary: ${topicTitle}`,
    text: `${f.lead} submitted the ${dept.name} team summary for "${topicTitle}" (${forwardedCount} member submissions forwarded).\n\nRecommendation:\n${f.recommendation}\n\nReview: ${summaryIssue.html_url}\n`,
    html: layout({
      heading: `${dept.name} team summary`,
      intro: `<b>${esc(f.lead)}</b> submitted the team summary for <b>${esc(topicTitle)}</b>, with <b>${forwardedCount}</b> member submission${forwardedCount === 1 ? '' : 's'} forwarded.`,
      sections: [['Key findings', f.findings], ['Recommendation', f.recommendation], ['Decision / support needed', f.support]],
      button: { label: 'Review team summary', url: summaryIssue.html_url },
      footer: 'Decide on the summary with <b>/approve</b> or <b>/disapprove</b> (add notes), or <b>/revise</b> to send it back to the lead.',
    }),
  }));
  return summary(r, 'Management notified');
}

async function leadSummaryReminder({ leads, topic, leadDue, writeUrl }) {
  if (!on('onTeamPackToLead') || !leads.length) return '';
  const title = L.stripId(topic.title);
  const r = await sendEach(leads, (p) => ({
    subject: `Reminder: team summary for "${title}" is due`,
    text: `Hi ${first(p.name)},\n\nThe team summary for "${title}" was due ${L.fmtDate(leadDue)}. Write it here: ${writeUrl}\n`,
    html: layout({ heading: 'Team summary due', intro: `Hi ${esc(first(p.name))},<br><br>The team summary for <b>${esc(title)}</b> was due <b>${esc(L.fmtDate(leadDue))}</b>. Management only sees research once your summary is in.`, button: { label: 'Write team summary', url: writeUrl } }),
  }));
  return summary(r, 'Lead reminder');
}

module.exports = { newSubmissionToLead, teamPack, leadDecisionToMember, leadSummaryToManagement, leadSummaryReminder, topicAssigned, dueSoon, revisionRequested, setTransport: (fn) => { transport = fn; }, layout };
