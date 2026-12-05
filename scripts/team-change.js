// Applies a "👥 Team change" issue to config/team.csv and closes the issue.
const L = require('./lib');

module.exports = async ({ github, context }) => {
  const issue = context.payload.issue;
  const api = L.makeApi(github, context);
  const f = L.parseForm(issue.body, 'teamChange');
  const action = /remove/i.test(f.action || issue.title) ? 'remove' : /update|edit|change/i.test(f.action || issue.title) ? 'update' : /add/i.test(f.action || issue.title) ? 'add' : '';
  const actor = context.payload.sender?.login || issue.user.login;

  // Who may change what: management anywhere; team leads only their own department(s).
  const path = 'config/team.csv';
  const { data: file } = await github.rest.repos.getContent({ owner: api.owner, repo: api.repo, path });
  const csv = Buffer.from(file.content, 'base64').toString('utf8');
  const current = L.parseCsv(csv).slice(1).find((r) => (r[0] || '').trim().toLowerCase() === (f.name || '').trim().toLowerCase());
  const touched = [...(f.department || '').split(/[;|,]/), ...((current && current[1]) || '').split(/[;|]/)]
    .map((d) => L.deptByName(d.trim())).filter(Boolean);
  const manager = await api.isReviewer(actor);
  const leadOk = touched.length > 0 && touched.every((d) => L.isLeadOf(d, actor));
  if (!manager && !leadOk) {
    await api.addLabels(issue.number, ['type:team-change', 'flag:invalid']);
    return api.comment(issue.number, `🔒 @${actor} team changes can be made by management, or by a team lead for their own department.`);
  }
  if (!manager && /lead/i.test(f.role || '')) {
    return api.comment(issue.number, '🔒 Only management can make someone a team lead.');
  }

  let result;
  try {
    result = L.applyTeamChange(csv, { ...f, action });
  } catch (e) {
    await api.addLabels(issue.number, ['type:team-change', 'flag:invalid']);
    return api.comment(issue.number, `⚠️ ${e.message}\n\nEdit this issue to fix it and the change will be tried again.`);
  }
  await github.rest.repos.createOrUpdateFileContents({
    owner: api.owner, repo: api.repo, path, sha: file.sha,
    message: `Team: ${action} ${f.name} (#${issue.number})`,
    content: Buffer.from(result.csv, 'utf8').toString('base64'),
    committer: { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' },
  });
  await api.removeLabel(issue.number, 'flag:invalid');
  await api.comment(issue.number, `✅ ${result.message}\n\nThe team list is updated — emails, trackers and the dashboard use it from now on.`);
  await api.update(issue.number, { state: 'closed', state_reason: 'completed' });
  await api.triggerDashboard();
};
