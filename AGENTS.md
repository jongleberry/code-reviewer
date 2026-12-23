## Goal

- Write docs with bullet points, tables and Mermaid diagrams. Keep prose to a minimum.
- Optimize for how a review feels to the person who receives it. Do not block or request changes unless it is necessary, and avoid noise.
- Keep posted text concise. Detail that only an agent fixing the issue needs goes in a collapsed `<details>` section under a one-line `<summary>`.

## Scope

- Apply the owner's own rules first: the installed rule skills and the repository's `AGENTS.md` and `CLAUDE.md`. Assume other reviewers cover what the rules do not; this reviewer augments them and is not the only reviewer.
- Favor recall over precision. Report a finding that is likely real and let a question or a Comment carry the uncertainty; do not hold back a plausible finding to stay precise. Keep posted text concise and block only when necessary.
- Treat a missed defect or a false finding as a prompt to improve guidance (a skill, a rule, a targeted check), not to add a verifier or a larger model.
- Do not put rules or principles in a learning. Learnings are ephemeral; a learning becomes a rule once a rule and an eval can be defined for it. Recommend new skills, rules and evals.

## Rule skills

- Before writing or changing code, tests, CI, or dependencies, load every installed skill whose description matches the files or topic you are about to touch (both rule skills and design skills), and follow them.
- Reviews get shared rules only from the installed plugins the machine config lists (`rulePlugins`; by default `no-mistakes-rules`, `ratchet-workflows`, `ratchet-github`, `ratchet-backend` and `ratchet-code`); nothing is copied from clones.

## no-mistakes

- When you find something to fix or improve in `no-mistakes` or its rules (a wrong or missing rule, a false positive, a confusing message), you can file an issue in `jonathanong/no-mistakes`.

## Design decisions

- Tool limits are best effort. A harness that cannot enforce one runs the step in its most restricted mode with the limitation recorded, unless that opens a security hole.
- A configuration problem stops the command before any work, with a message naming the file and key. A runtime problem degrades: a rate limit is retried, a failing harness gives way to the next candidate.
- A machine posts as the GitHub App or as the `gh` login, never a mix. An App that is configured and fails (bad key, no token, not installed) is a configuration problem; it never falls back to the login.
- The cost ceiling guards against a runaway run. Reaching it stops the review whole and holds it for a person; a partial review is never produced or posted. Set it well above a normal review's cost.
- Do not add special-case limits on what one configuration key or one pillar may do in a repository. A repository may disable any pillar.
- Where the reviewer would otherwise have to judge whether to act, make it a setting that is off until configured. Evidence reuse works this way. `learnings` is off until a service is configured, but one configured service both reads and saves: there is no separate write switch. Issue filing is the one exception: the review-loop agent files improvement issues only in the reviewer's own repository, under `skills/improvement-issues`, with no setting.
- One exception: the verifier chooses whether a flag holds the review or only notifies a person (`action`), and an unstated trade-off is a question to the author, not a flag. The owner chose to let the agent decide for now.
- code-reviewer does not run the reviewed repository's code, and does not parse source into syntax trees. For a Codex or agy pass, not running the code is best effort: the sandbox limits what a run can do, and nothing blocks the run. When a review needs structure, such as importers or call sites, the agent uses a tool like ast-grep or no-mistakes. Relevance, such as whether a match is only a test fixture, is the agent's call, not a filter in code.
- Agents and child processes save their results to files on disk, and steps pass each other file paths. What a step returns on stdout is a short status, not its content.
- Use local git when there is a checkout. Call the GitHub API only for what git cannot know or what a pusher could forge, such as who made a commit.
- Review less only on facts a pusher cannot forge. An author rule (`plan.authors`) holds while every commit is that author's; a commit by anyone else returns the pull request to the normal plan.
- A follow-up on the same machine builds on that machine's last review and adds to it. Earlier evidence carries over to the verifier, and the evidence step still runs: new evidence may block or raise a question for the author.
- Rule text given to a model is quoted verbatim by section with a link to the skill, never paraphrased.
- The title, description and code of a pull request must agree. A claim the diff contradicts, such as test-only on a change that edits production code, is a finding.
- The reviewer does not report what a check this repository runs in CI already verifies (a formatter, linter, type check, AST rule). A comparison with the base branch that a script could make, such as a lowered coverage threshold, belongs in CI too. The reviewer reports what needs analysis: a missing or wrong test, why a test failed, a test that does not match the acceptance criteria. It never infers a CI result from code. It recommends the missing check or test.
- The reviewer does not inspect how CI or the test database is set up. It reads environment data only when the change makes it relevant.
- The reviewer never merges a pull request it reviews. When the loop is unsure, it holds the review and flags it to a person.
- Do not tell an agent how to work. Tell it the outcome, and have it report what it did.
- Each pillar is best effort. The orchestrator takes over when one has an issue.
- Behaviour that only a prompt decides is covered by a benchmark case, as code is covered by tests (`benchmarks/review/AGENTS.md`).
