// Creates every label the system uses (safe to re-run).
const L = require('./lib');
module.exports = async ({ github, context }) => {
  const api = L.makeApi(github, context);
  const names = [
    ...['topic', 'submission', 'lead-summary', 'idea', 'development', 'team-change'].map((t) => `type:${t}`),
    ...[...new Set(Object.values(L.STATUSES).flat())].map((s) => `status:${s}`),
    ...L.CONFIG.departments.map((d) => `dept:${d.code}`),
    'stage:final', 'stage:checkpoint',
    ...['needs-attachment', 'late', 'duplicate', 'invalid-research-id', 'incomplete', 'review-overdue',
      'checkpoint-reminded', 'due-soon-reminded', 'imported', 'invalid', 'lead-revision', 'not-lead', 'lead-reminded'].map((f) => `flag:${f}`),
  ];
  for (const n of names) await api.ensureLabel(n);
  console.log(`${names.length} labels ready`);
};
