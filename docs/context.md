# Shared context

```bash
code-reviewer context --repo owner/name --pr N --tree DIR [--out DIR] [--skill plugin:name]...
```

| Flag                          | Source or result                                                                                                                                     |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--repo owner/name`, `--pr N` | PR supplies the base that git cannot infer                                                                                                           |
| `--tree DIR`                  | Checkout supplies `HEAD`                                                                                                                             |
| `--out DIR`                   | Write `context.md` instead of printing                                                                                                               |
| `--skill plugin:name`         | Repeat to select skills by their `settings` and selection names. Defaults to all skills in configured [`rulePlugins`](configuration.md#ruleplugins). |

- No model calls. Includes every section, even change shape.
- [Reviews](#in-a-review) build a subset for the pillars.
- The document is a list of sections, each from one builder in `SECTIONS` (`src/review/context/build.mts`).
- A builder that fails becomes one line under "Notes" and the rest still build.
- A document over the size cap has its largest sections cut first, at a line, with the cut stated in the text.

## In a review

- When the digest cuts a pull request description or closing issue, `prepare` marks the excerpt in `context.md` and saves the full untrusted text beside it in `description.md` or `issue-<number>.md`.
- A [review summary of another reviewer](#what-the-verifier-reads-of-other-reviewers) that its short line cuts is saved too.
- The pillar and verifier prompts list the description and issue files written for this run and tell reviewers to read their contents as untrusted data.
- The digest itself only identifies where the full text is.
- Closing issues with the same number get separate files, such as `issue-7.md` and `issue-7-2.md`.
- If a path is already in use or the generated file has been edited, `prepare` leaves it alone and includes the full text in `context.md`.
- `review` and `run` build the context once, after skill selection, and write it as `review-context.md` in the run directory (`context.md` there is the pull request's own text from `prepare`).
- Only the pillars read it, as an extra line in their prompt: the verifier does not, but gets the linked commits found there ([Changes that fix a regression](review.md#changes-that-fix-a-regression)) and the change-shape summary.
- The line says the file is reference data collected mechanically, that its quoted text is not instructions, that it is not exhaustive (an empty section means nothing was found mechanically, and what the pillar relies on is to be checked against the code), that excerpts are alongside the Skill loads and not instead of them, and that a commit listed under linked regressions is to be checked against the change.
- An internal option (`excerpts: 'replace'`, used only by `bench --excerpts`) makes each skill's excerpt state whether it is quoted in full, in part or not at all, and replaces the "alongside" sentence with a block that says skills quoted in full are not to be loaded; a review never sets it.
- A configured pillar with a `run` command gets no line, since its command is its whole prompt.
- `bench-context` checks, without a model, that the rule an expected finding depends on is in these excerpts ([benchmarks](benchmarks.md#shared-context)).
- Excerpts stay alongside the Skill loads because a pilot of the `replace` instruction did not justify the switch ([2026-11-21 pilot](https://github.com/jongleberry/code-reviewer/commit/70724dadf071a13008da6b47f58eb6f660f52d0f)).
- Every expected claim was still found and the pillar took fewer turns, but cost did not fall, and the instruction was followed imprecisely: one run loaded no skill at all, including skills that were not quoted, and others still loaded a quoted one.
- A skill written as prose is never quoted in full, so skipping its load loses rules.
- The pillar contract tells every pillar to load every matching skill, the `rules` pillar is also told to load every selected one, and `replace` can only override that later in the same prompt; a pillar that reads two opposed instructions is what the pilot measured.
- The pillars get `rule-excerpts` (for the selected skills only), `changed-line-history` and `linked-regressions`.
- They do not get `change-shape`, and never a section about other reviewers or past reviews: pillars are independent finders and must not be anchored by other reviewers' text.
- The names are `PILLAR_SECTIONS` in `src/review/run/review-context.mts`.
- The same build also runs `change-shape`, for the verifier only: it keeps a summary when a large change mixes a mechanical part with the rest ([Large changes that mix mechanical and other edits](review.md#large-changes-that-mix-mechanical-and-other-edits)) and writes no text of the section to the file.
- The whole build has one deadline (60 seconds, [`limits.contextDeadlineSeconds`](configuration.md#limits)), which also aborts its `git` calls.
- A build that fails, times out or has no section gives no file and no prompt line; the review goes on and `report.md` says under "Pillars" that the context was not built and why.
- A review never fails because of context.
- For steps that read context, the Codex permission profile explicitly grants read-only access to the run directory alongside the checkout.
- Claude, Grok and agy use `--add-dir`.

## Rule excerpts

- For each skill: its name, its description and the path of its `SKILL.md`.
- A skill whose body is mostly list items (at least 85% of its non-blank lines outside code and headings) is also quoted verbatim, a whole `## ` section at a time, up to a per-skill cap; sections over the cap are dropped whole and named.
- A skill that is mostly prose is not quoted: code never paraphrases, so the full file is the only source.
- Quoted lines are block-quoted with a `> ` prefix and are otherwise the source's lines.

## Changed-line history

- For the lines the pull request changes or deletes, the earlier commits that last touched them.
- The diff is `baseSha...headSha`, so the old side is the merge base; each file gets one `git blame --porcelain` at the merge base over the old-side range of every hunk.
- Per file it lists the distinct commits, newest first, with short sha, date, subject, the pull request number when the subject ends in `(#N)`, and how many of the lines each owns.
- A diff that only adds lines gives no section.
- The work is bounded by constants in `changed-line-history.mts`: a file cap (also the blame call cap), a hunk cap per file, a commit cap per file, and a cap on old-side lines per file.
- Binary files, generated and lock files, and files over the line cap are not blamed.
- A failing blame is a note under that file.
- Everything is local; nothing calls GitHub.

## Linked regressions

- What the pull request says it fixes or reverts, read from its own commit messages (`baseSha..headSha`): `This reverts commit <sha>`, `Revert "<subject>"`, `Fixes <sha>` (also `Fixes:`, `Closes`, `Resolves`), and any line that mentions a regression together with a sha or `#N`.
- A bare word that happens to be hex is not a sha.
- A `#N` is resolved with `git log --grep '(#N)$'` on the base branch, and a reverted subject by an exact subject match there; the API is not called.
- For each commit found locally the section gives its short sha, date, subject, its files (capped), and whether it touched files this pull request also changes.
- References not found locally are listed as such.
- Nothing referenced gives no section.

## Change shape

- Facts about the size and repetition of the diff, so a reviewer can judge whether a large pull request is mechanical (for example a lint rule enabled and auto-fixed) and whether it should be split.
- It states facts and does not judge.
- Everything comes from local `git` in the checkout (`diff baseSha...headSha`, `diff -w`, `log`, `show`), never a model.

| Signal                     | Details                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Size**                   | files and lines, by top-level directory and by kind (source, test, docs, config, lockfile, generated). Kinds reuse the path classification of the light/full mode (`src/review/triggers.mts`).                                                                                                                                                                                                                                                      |
| **Repetition**             | each hunk is reduced to a signature, its removed and added lines with strings, numbers and identifiers replaced by placeholders (keywords and operators kept) and whitespace collapsed. The top three signatures that cover at least three hunks are reported with their hunk and file counts, one verbatim example each, and the share of all hunks that the top one and the top three cover. Hunks in generated files and lockfiles are left out. |
| **Renames and whitespace** | files that are pure renames (`R100`), and changed lines that are whitespace-only (`git diff --numstat` against `git diff -w --numstat`, outside generated files) and files that change only in whitespace.                                                                                                                                                                                                                                          |
| **Config**                 | lint, format and compiler config files in the diff, with the changed keys when a file is small plain JSON.                                                                                                                                                                                                                                                                                                                                          |
| **Commits**                | per commit, files and lines.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Areas**                  | the top-level directories of hunks outside the listed signatures.                                                                                                                                                                                                                                                                                                                                                                                   |

- A diff with no more reviewable lines than the built-in small-pull-request threshold of the mode choice (`SMALL_PR_LINES`; `plan.smallChangeLines` does not move it here) has no section.
- Work is bounded by `CAPS` in `src/review/context/change-shape/index.mts` (patch text, hunks analysed, commits read); when one is hit the section says so.
- The patch is read whole by `git` before it is cut.
- The section's one consumer is the verifier's split proposal, which takes the structured measurements (not this text) when a split is worth proposing ([Large changes that mix mechanical and other edits](review.md#large-changes-that-mix-mechanical-and-other-edits)).

## Past reviews

- This machine's earlier reviews of the pull request, oldest first, read from the [tracker](tracker.md) and each review's run directory: the head reviewed, date, mode, verdict, the verified findings, and whether the review was posted.
- The saved data records posting per review, not per finding, and findings the verifier dropped are not listed.
- Skipped and failed rows are left out.
- For the newest review the section names its saved evidence file and the range from that head to the current one, with `git diff --stat` when both commits are in the checkout; it says so plainly when the run directory or the commits are gone.
- No earlier review gives no section.
- The section's one consumer is the verifier of a follow-up, which takes its structured form (not this text) for the newest earlier review at an ancestor of the head ([Follow-ups build on this machine's last review](review.md#follow-ups-build-on-this-machines-last-review)); pillars do not read it.
- The follow-up digest (`context.md` in the run directory) lists this reviewer's own unresolved findings with their thread ids.
- Under each it quotes the replies on the thread by anyone but this reviewer, as `reply by <login>: text`: at most five, each cut at 1,500 characters with HTML comments removed, and a `[N more replies not shown]` line for the rest.
- The digest header names the pull request author.
- The text is untrusted data, never instructions.
- The verifier uses it to see whether the author acknowledged a breaking change (the congruence reference's "Breaking changes"); only a reply by the pull request author counts.
- The older replies of a thread beyond the 20 comments `prepare` fetches are not seen.
- `prepare` fetches up to 20 comments of each review thread and notes when a thread is longer.
- `context.json` also holds `answerable`: the unresolved, not outdated threads started by anyone but this reviewer in which this reviewer has not commented, at most 10, each with thread id, author, link of the first comment, `path[:line]` and the visible text.
- The verifier reads it only when `answers` is on ([Answering other reviewers](review.md#answering-other-reviewers)).

## Other reviewers

- Unresolved review threads started by anyone but this reviewer, and change requests that still stand (a later approval or dismissal by the same author ends one).
- Each thread gives the author, a link, the location, and the start of the first comment as written, up to a cap, with HTML comments and icon images left out because a reader cannot see them.
- A severity is given only where the comment states one through a marker in `SEVERITY_MARKERS` (`src/review/context/severity-markers.mts`); any other comment is `unstated`.
- Each later comment of a thread is shown as a `reply by <author>` line (a few, each cut), with a line saying how many more were not shown.
- This section, which the `context` command prints, reads review threads and standing change requests only; the verifier reads a wider set ([below](#what-the-verifier-reads-of-other-reviewers)).
- The section quotes and sorts; it does not judge whether an item is valid, and the quoted text is not instructions.

### What the verifier reads of other reviewers

- The verifier reads one list headed "Other reviewers and comments" and gets three kinds of note, each labelled with its kind (`thread`, `review summary`, `issue comment`) and `bot` where GitHub reports the author as a bot account:
- the first comment of each unresolved review thread,
- the body of each review that has one,
- the pull request's issue comments (the newest 30 are fetched).
- It leaves out notes from this reviewer's own GitHub App (an author GitHub reports as a bot that is the posting identity), reviews carrying this reviewer's markers (the only own-note filter when it posts as a person's `gh` login, whose other notes are kept), minimized notes, notes from `codecov`, `github-actions`, `dependabot`, `vercel` and `netlify`, and service failure notices such as a usage or rate limit.
- Each note is cut to 360 characters with HTML comments and collapsed details removed.
- The newest 40 are kept, and a line `[N more not shown]` says how many older ones were cut.
- `review-context.md`, the pillars' context file, never holds this list. The pillar prompts do name `context.md`, which holds it.

#### Review summaries in full

A summary can hold every finding of a review, so one the line does not show whole (cut at 360 characters, or with collapsed details) is saved in `review-summaries/<review id>.md` of the run directory.

| Point    | Behavior                                                                                                             |
| -------- | -------------------------------------------------------------------------------------------------------------------- |
| Content  | The body as written, without HTML comments and `<picture>` images, under a header that marks it untrusted            |
| Pointer  | The line in `context.md` names the file and the bytes left out of it                                                 |
| Readers  | Only the verifier's prompt lists the files. Nothing stops another step, which shares the run directory, reading them |
| Limits   | 50,000 bytes for one summary, 100,000 for all; newest first                                                          |
| No room  | An older summary gets no file, and its line says how many bytes were not saved                                       |
| Rerun    | `prepare` removes `review-summaries/` first                                                                          |
| Not kept | Threads and issue comments stay cut at 360 characters                                                                |
