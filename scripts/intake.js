// Runs when an issue is opened or edited. Routes it by its type:* label.
const L = require('./lib');
const makeOps = require('./ops');

module.exports = async ({ github, context }) => {
  const issue = { ...context.payload.issue };
  const action = context.payload.action;
  if (action === 'edited' && !context.payload.changes?.body) return; // title-only edits (often our own) are ignored
  const o = makeOps(github, context);
  const type = L.issueType(issue);

  if (type === 'team-change') {
    await require('./team-change')({ github, context });
    return;
  }
  if (type === 'topic') {
    if (action === 'opened' && !(await o.api.isReviewer(issue.user.login))) {
      // Team members suggest topics through ideas; keep their text but re-file it.
      await o.api.removeLabel(issue.number, 'type:topic');
      const f = L.parseForm(issue.body, 'topic');
      await o.api.update(issue.number, {
        body: L.buildForm('idea', { department: f.department, name: issue.user.login, idea: f.topic, why: f.objective, benefit: '', output: f.output, attachments: f.references }),
      });
      issue.labels = [];
      issue.body = L.buildForm('idea', { department: f.department, name: issue.user.login, idea: f.topic, why: f.objective, output: f.output, attachments: f.references });
      await o.api.addLabels(issue.number, ['type:idea']);
      await o.api.comment(issue.number, 'ℹ️ Research topics are assigned by management, so I\'ve filed this as an **idea** for them to consider.');
      await o.registerIdea(issue);
    } else {
      await o.registerTopic(issue);
      if (action === 'edited' && L.idOf(issue)) await o.updateTracker(issue);
    }
  } else if (type === 'submission') {
    await o.processSubmission(issue);
  } else if (type === 'lead-summary') {
    await o.processLeadSummary(issue);
  } else if (type === 'development') {
    if (action === 'opened') await o.registerDevelopment(issue);
  } else if (type === 'idea') {
    await o.registerIdea(issue);
  }
  await o.api.triggerDashboard();
};
