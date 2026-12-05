# Reviewer guide

## The rubric (1-5 each, 25 total)
| Criterion | 1 | 3 | 5 |
|---|---|---|---|
| **Relevance to our work** | Generic, not tied to our services | Relevant to the department | Directly solves a current pain point or client need |
| **Feasibility & cost** | Unrealistic / unknown cost | Possible with some effort | Can pilot within a cycle with existing tools/budget |
| **Evidence & sources** | No sources / opinion | Some sources | Credible sources, comparisons, numbers |
| **Expected impact** | Unclear | Some time saved or quality gained | Measurable, meaningful improvement internally or for clients |
| **Clarity of recommendation** | Vague ("use AI") | Direction given | Concrete next step: tool, pilot scope, owner, metric |

Write it as `/score R F E I C`, e.g. `/score 4 3 5 4 4` with notes on the next line. Scores can also go straight into a decision: `/approve 5 4 5 4 4 Start with 2 clients`.

## Suggested flow per topic
1. When submissions close, the bot posts the **review queue** on the topic.
2. Score each submission (`/score`). Several reviewers can score — the dashboard averages them.
3. Decide each one: `/approve`, `/combine #a #b`, `/revise <what to change>`, `/hold`, `/reject`.
4. On the topic: `/decide <the agreed direction>` and `/develop <development title>`.
5. In the development issue, make sure **Data / inputs required** and **Owner** are filled, then move it with `/status …`. When completed, fill **Measurement / result**.

## Good review notes
- Say what's strong, then the single most important change.
- For `/revise`, be specific: "Add a cost comparison of the 3 tools and 2 sources for the 40% time-saving claim."
- Use `/combine` when two people found complementary pieces — credit both.

Reviewers are people listed in `config/rnd.config.json → reviewers` or with **Write** access to the repo.
