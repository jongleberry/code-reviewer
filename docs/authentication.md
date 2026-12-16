# Authentication and trust

- Calls use a GitHub App when one is configured, otherwise the local `gh` login.
- Posting with `replies` requires permission to create and delete repository labels (write access for a local login). Triage access alone cannot reserve a claim. `replies --post hold` takes no claim.
- If a reply process dies, first confirm it has stopped. Run `code-reviewer abort --repo OWNER/REPO --pr NUMBER` to clear in-progress and its temporary `code-reviewer:replies:NUMBER` repository label.
- Configure the App with `app.yaml` in the config home, `${XDG_CONFIG_HOME:-$HOME/.config}/code-reviewer` (the parent of the default `repos` directory; `CODE_REVIEWER_CONFIG_DIR` does not move it).
- The file may instead be named `app.yml`, `app.json` or `app.jsonc` (comments and trailing commas allowed in the JSON ones; see [configuration](configuration.md) for how each is read).
- Keeping the App config in more than one of these fails the command:

```yaml
appId: '123'
privateKeyPath: app.pem
installationId: '456'
```

| Key              | Value                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| `appId`          | Required string or number                                                                                    |
| `privateKeyPath` | Defaults to `app.pem` beside the config. Relative to the config directory. Absolute and `~/` paths work too. |
| `installationId` | Omit for per-owner lookup. Set only for one account because every call uses that installation.               |

- Use a PEM unreadable by group or others (`chmod 600`, permission check skipped on Windows).
- File or key problems fail the command and name the file.

| CI override                                                             | Effect                                                  |
| ----------------------------------------------------------------------- | ------------------------------------------------------- |
| `CODE_REVIEWER_APP_ID`                                                  | Ignore the file and use `CODE_REVIEWER_APP_*` variables |
| `CODE_REVIEWER_APP_PRIVATE_KEY` or `CODE_REVIEWER_APP_PRIVATE_KEY_PATH` | PEM text or path                                        |
| `CODE_REVIEWER_APP_INSTALLATION_ID`                                     | Optional installation                                   |

- `code-reviewer auth` prints `source` (`env` or App config path).
- It never prints the key.

## One identity per machine

- A machine uses either the App or the `gh` login, never a mix.
- With the App configured, a command for an owner or repository it cannot act for fails before any claim, checkout or model step, as a configuration error, and does not fall back to the `gh` login: the App is not installed for the owner, its installation does not cover the repository (the lookup is per repository), the key cannot sign, or GitHub refuses the token.
- Install the App there, or review that owner from a machine with no App configured.
- A GitHub 5xx or a network error is not a configuration error; it fails the command the same way, still without a fallback.
- `code-reviewer auth --owner LOGIN` (or `--repo owner/name`) and `code-reviewer doctor --owner LOGIN` report the same check: `auth` adds `installationError` and exits 1, and `doctor` fails the `github-app-installation` check.
- `run` reports it as a precondition failure.
- When GitHub returns 404 for a repository's App installation, the reviewer checks whether the repository was renamed or transferred.
- It first asks GitHub for the old name without credentials.
- If that lookup cannot read the repository, the reviewer uses the App's JWT to list its installations and tries their tokens in turn.
- An installation that can read the private repository can reveal its new name.
- The reviewer never uses the `gh` login.
- If GitHub returns a new name, the error tells you which name to use.
- For tracker rows that still use the old name, the [outcomes](outcomes.md) sweep retries the read with the new name.
- All lookup attempts share one deadline.
- If the reviewer cannot confirm a move in time, it reports the App as not installed.
- One more configuration error stops the command before any work: an `app.*` file exists in the config home of the account that runs the process (`~/.config/code-reviewer`), but the process resolved another config home because `HOME` or `XDG_CONFIG_HOME` points elsewhere, and `CODE_REVIEWER_APP_ID` is not set.
- Using the `gh` login there would post as the wrong identity, so the error names the file and the directory it looked in.
- Point `HOME` and `XDG_CONFIG_HOME` back, or set `CODE_REVIEWER_APP_ID` with the key variables.
- A machine with no App config anywhere still uses the login.

## Trusting a repository's own config

- A repository's own `.code-reviewer` file may not grant commands, web domains or rule plugins unless the machine config sets `trustRepoConfig` for it; see [configuration](configuration.md#trustrepoconfig) for what that hands to whoever can push to the default branch.

## Creating the GitHub App

- A GitHub App gives the reviewer its own identity, so it can review your own pull requests as someone else and write check runs.

1. On GitHub, open Settings, Developer settings, GitHub Apps, New GitHub App, under the account or
   organization that will own it. Give it a name (GitHub derives the App's slug, and so its
   `<slug>[bot]` login, from the name) and any homepage URL. Untick "Active" under Webhook: the
   reviewer receives no webhooks. Allow installation only on this account.
2. Grant these repository permissions and no others:

   | Permission    | Access         | Used for                                                                                                              |
   | ------------- | -------------- | --------------------------------------------------------------------------------------------------------------------- |
   | Pull requests | Read and write | Reading pull requests, posting reviews, resolving threads                                                             |
   | Issues        | Read and write | Adding and removing the review labels                                                                                 |
   | Contents      | Read and write | Reading `.code-reviewer.yaml`, `.yml`, `.json` or `.jsonc`; resolving threads, which GitHub refuses with read-only    |
   | Checks        | Read and write | Writing and reading the check run (`checkRun.name`, default `Final Code Review`) that records completion and approval |
   | Metadata      | Read-only      | Required by GitHub                                                                                                    |

3. On the App's page, note the App ID and generate a private key. Move the downloaded `.pem` to
   `app.pem` in the config home and run `chmod 600` on it. Delete the downloaded copy.
4. Install the App on the account that owns it and select the repositories it reviews. To review
   another account, allow installation on any account in step 1, install it there, and select those
   repositories.
5. Write `app.yaml` beside the key with the App ID, then run `code-reviewer auth`. It prints
   `"mode": "app"`, the `source`, and the `login` the reviewer trusts.

- Renaming the App changes its login, so reviews it posted under the old name stop counting as its own.
- Git operations still use your own clones and credentials; the App is used only for GitHub API calls.
- `claim` and `status` trust a `<!-- final-review ... -->` marker only from the identity that posts reviews, so a review forged by someone else cannot decline a head or report approval.
- That identity is the reviewer's own: the authenticated GraphQL `viewer`, or under App auth the App's `<slug>[bot]`, looked up once per process with `GET /app` signed by the App JWT.
- An installation token cannot query `viewer`, which is why the App is asked for its own slug.
- No variable is needed.
- If the lookup fails nothing is trusted: every head is re-reviewed (status never reports approval), and `code-reviewer auth` prints `loginError` instead of `login`.
- Reviews from any other author, including one carrying a `final-review` marker, are not prior reviews.
- They reach the run as other reviewers' notes with the marker stripped, and the reviewer weighs them like any other comment.
- Under local `gh` auth the reviewer posts as you, so the pull request author shares the trusted identity when they are the same person.
- Use a GitHub App to separate the two.
