// Daily job: open scheduled topics, checkpoint & due-soon nudges, close overdue topics, refresh trackers.
const L = require('./lib');
const makeOps = require('./ops');
const mailer = require('./mailer');

module.exports = async ({ github, context }) => {
  const o = makeOps(github, context);
  const { api } = o;
  const t = L.today();
  const topics = await api.listByType('topic', 'open');
  const subs = await api.listByType('submission');
  const log = [];

  for (const topic of topics) {
    const f = L.parseForm(topic.body, 'topic');
    const start = L.parseDate(f.start), due = L.parseDate(f.due);
    const status = L.getStatus(topic);
    const labels = L.labelNames(topic.labels);
    const dept = L.deptFromLabels(topic.labels);
    const id = L.idOf(topic);
    const mine = subs.filter((s) => L.idOf(s).startsWith(id + '-S'));
    const missing = (dept?.members || []).filter((m) => !mine.some((s) => L.isMember(m, s.user?.login, L.parseForm(s.body, 'submission').researcher)));

    if (status === 'planned' && start && start <= t) {
      await o.openTopic(topic, start, due);
      log.push(`opened ${id}`);
      continue;
    }
    // Team lead summary overdue?
    if (status === 'under-review' && L.leadsOf(dept).length && !labels.includes('flag:lead-reminded')) {
      const leadDue = o.leadDueOf(topic);
      const hasSummary = (await api.listByType('lead-summary')).some((x) => L.idOf(x) === `${id}-L`);
      if (!hasSummary && t > leadDue) {
        const fwd = mine.filter((s) => L.getStatus(s) === 'forwarded').map((s) => s.number);
        const mail = await mailer.leadSummaryReminder({ leads: L.leadsOf(dept), topic, leadDue, writeUrl: o.writeSummaryLink(topic, fwd) });
        await api.comment(topic.number, `⏰ **Team summary overdue** (was due ${L.fmtDate(leadDue)}). ${L.leadsOf(dept).map(L.mention).join(', ')} 👉 [Write the team summary](${o.writeSummaryLink(topic, fwd)})${mail ? `\n\n${mail}` : ''}`);
        await api.addLabels(topic.number, ['flag:lead-reminded']);
        log.push(`lead-reminder ${id}`);
      }
    }
    if (status !== 'open' || !due) continue;

    const mid = start ? L.addDays(start, Math.floor(L.daysBetween(start, due) / 2)) : '';
    if (mid && t >= mid && t < due && !labels.includes('flag:checkpoint-reminded')) {
      await api.comment(topic.number,
        `⏱️ **Day-15 checkpoint** — halfway to the due date (${L.fmtDate(due)}).\n\n` +
        `Please share progress, initial findings and blockers by submitting with stage **"Day-15 checkpoint"** (you can switch it to Final later).\n\n` +
        (missing.length ? `Not started yet: ${missing.map(L.mention).join(', ')}\n\n` : '') +
        `👉 [Submit / update your research](${o.submitLink(topic)})`);
      await api.addLabels(topic.number, ['flag:checkpoint-reminded']);
      log.push(`checkpoint ${id}`);
    }

    const left = L.daysBetween(t, due);
    if (left >= 0 && left <= L.CONFIG.dueSoonDays && !labels.includes('flag:due-soon-reminded')) {
      const checkpointOnly = mine.filter((s) => L.labelNames(s.labels).includes('stage:checkpoint'));
      const mail = await mailer.dueSoon({ dept, topic, missing, due, left, submitUrl: o.submitLink(topic) });
      await api.comment(topic.number,
        `⏰ **Due ${left === 0 ? 'today' : left === 1 ? 'tomorrow' : `in ${left} days`}** (${L.fmtDate(due)}).\n\n` +
        (missing.length ? `Still to submit: ${missing.map(L.mention).join(', ')}\n\n` : '🎉 Everyone has submitted something.\n\n') +
        (checkpointOnly.length ? `Checkpoint only — please finalise: ${checkpointOnly.map((s) => `#${s.number}`).join(', ')}\n\n` : '') +
        `👉 [Submit your research](${o.submitLink(topic)})` + (mail ? `\n\n${mail}` : ''));
      await api.addLabels(topic.number, ['flag:due-soon-reminded']);
      log.push(`due-soon ${id}`);
    }

    if (t > due) {
      await api.setStatus(topic, 'under-review');
      const reviewers = (L.CONFIG.reviewers || []).map((r) => '@' + r).join(' ');
      await api.comment(topic.number,
        `🔒 **Submissions closed** (due ${L.fmtDate(due)}). ${mine.length} received` +
        (dept?.members?.length ? ` from ${dept.members.length - missing.length}/${dept.members.length} members` : '') + '.\n\n' +
        (missing.length ? `Missed: ${missing.map((m) => m.name).join(', ')}\n\n` : '') +
        `**Review queue:**\n${mine.map((s) => `- #${s.number} ${L.idOf(s)} — ${L.parseForm(s.body, 'submission').researcher}`).join('\n') || '_none_'}\n\n` +
        (L.leadsOf(dept).length
          ? `Team lead ${L.leadsOf(dept).map(L.mention).join(', ')}: \`/forward\` or \`/notuseful\` each submission, then write the team summary (see the team pack below). Management reviews the summary.\n`
          : `Reviewers ${reviewers}: score each submission with \`/score\`, decide with \`/approve\` \`/combine\` \`/revise\` \`/hold\` \`/reject\`, then \`/decide\` + \`/develop\` here.\n`) +
        `Late submissions are still accepted and flagged. Use \`/extend YYYY-MM-DD\` to reopen.`);
      log.push(`closed ${id}`);
      if (L.leadsOf(dept).length) { await o.sendTeamPack(topic, subs, missing); log.push(`team-pack ${id}`); }
    }
    await o.updateTracker(topic, subs);
  }

  // Nudge reviewers about submissions waiting too long (once per submission).
  for (const s of subs) {
    if (s.state !== 'open' || !['submitted', 'with-lead'].includes(L.getStatus(s))) continue;
    if (L.labelNames(s.labels).includes('flag:review-overdue')) continue;
    const age = L.daysBetween(s.created_at.slice(0, 10), t);
    if (age >= L.CONFIG.reviewSlaDays) {
      await api.addLabels(s.number, ['flag:review-overdue']);
      log.push(`review-overdue #${s.number}`);
    }
  }
  console.log(log.join('\n') || 'nothing to do');
  await api.triggerDashboard();
};
