# ADR-0043: Going online

- **Status:** accepted (owner, 2026-12-28). The owner still approves each step before it starts
- **Date:** 2026-12-28

## Context

Phases 1 to 4 are done, and Tego has only run on the owner's computer. This is the plan for publishing the code and then the app.
Step O1 is in progress; the rest isn't built.

What's ready: the Docker setup, automatic checks on GitHub, sign-in with rate limits, basic security headers, the full copy of a
household, and the public calculator.

What was missing when this was written:

- `CONTRIBUTING.md` asks contributors to sign `CLA.md`, but **that file doesn't exist**, and nothing asks anyone to sign.
- **Tego sends no email.** Someone who forgets their password loses access, and nobody checks that an address is real.
- **Sign-up can't be closed.** Anyone who finds the address could create a user.
- **A person can't delete their user,** only households, and never the last one.
- There's no privacy policy, no terms, and no way to report a security problem in private.
- The content security policy is only the basic one; the strict one was left for later.

## Decision

### 1. The agreement with contributors, and the repository (step O1)

First, before anyone else's code can arrive. Someone who sends code keeps their copyright. Without an agreement, Tego would only
get it under the AGPL, and couldn't offer it under another license later.

**Files**

| File                 | Today                                  | What's needed                                                     |
| -------------------- | -------------------------------------- | ----------------------------------------------------------------- |
| `CLA.md`             | Missing                                | An individual agreement based on Apache's, with the points below  |
| `TRADEMARKS.md`      | Written; not reviewed                  | Whether the name is free or registered, and a contact             |
| `CONTRIBUTING.md`    | Mentions an agreement that isn't there | How to sign, what's accepted, and that rules and data need it too |
| `LICENSE`            | AGPL-3.0                               | Nothing                                                           |
| `README.md`          | Says phase 3, and shares as "planned"  | Bring up to date, with a "Contributing" section                   |
| `SECURITY.md`        | Missing                                | How to report a problem in private, and which version gets fixes  |
| `CODE_OF_CONDUCT.md` | Missing                                | A short, known one                                                |
| `.github/`           | Only the automatic checks              | Templates for issues and pull requests, and `CODEOWNERS`          |

**What `CLA.md` says**

- The contributor keeps the copyright, and gives a permanent license to use, change and **relicense** the contribution, patents
  included.
- They have the right to give it: it's theirs, or their employer agreed. They say so if part of it is someone else's.
- The rights go to the owner, by legal name, who can pass them on to a future company.
- In return, what they contribute stays available under the AGPL in this repository.

**On GitHub**

1. Install the [CLA Assistant](https://github.com/cla-assistant/cla-assistant) app, a free service run by SAP, linked to the text
   of `CLA.md`. It asks on each pull request and keeps the list of who signed. We download that list now and then, since it lives
   in their service. The alternative that ran as a GitHub Action was archived in March 2026.
2. Leave out our own bots (dependency updates, holiday calendars), which can't sign.
3. Rules for `main`: outside changes only by pull request, with the agreement signed and every check green. The owner can still
   commit directly.
4. Turn on private reports of security problems, secret scanning, and blocking pushes that contain secrets.
5. **Try it** with a pull request from another account: it must be blocked until it's signed.

**A lawyer reviews `CLA.md` and `TRADEMARKS.md` before the first outside contribution is accepted.** Two questions for them:
registering the name in Paraguay, and whether code written with AI assistance changes anything. Until then the files can be public,
and the README says outside code isn't accepted yet.

**As built (2026-12-28).** The files are written. Two things differ from the plan:

- Until the lawyer's review, corrections to rules and data come as **issues with a source**, not pull requests. We make the change
  ourselves, so no agreement is needed yet.
- The GitHub settings are listed in [`docs/repository-setup.md`](../repository-setup.md). Some only exist for public repositories,
  so the owner sets those in step O2, right after making it public. The agreement app is installed after the lawyer's review.

### 2. Publish the code (step O2)

- Look through the whole history for passwords, keys and personal data before making it public. What's published can't be taken
  back.
- Push, and check that the automatic tests pass on GitHub, not just here.
- Start from scratch with only the README's instructions, as a stranger would.

### 3. What the app needs before strangers use it (step O3)

| Piece                                           | Why                                                            | Database change |
| ----------------------------------------------- | -------------------------------------------------------------- | --------------- |
| Sign-up: open, invited, closed                  | To start with a few people                                     | Probably none   |
| Email: forgotten password, checking the address | Nobody loses access, and addresses are real                    | Probably none   |
| Deleting your user                              | People can leave and take everything with them                 | Probably none   |
| Privacy policy and terms                        | Say what's stored, where, and that Tego doesn't give advice    | None            |
| Strict content security policy                  | Makes stealing data through injected code much harder          | None            |
| Limits per household                            | One person can't use up what everyone shares                   | None            |
| Errors and uptime                               | Knowing it broke before someone says so, without personal data | None            |

- **Main currency and time zone per household** also go here: today they belong to the whole installation (ADR-0044). It needs a
  database change, shown to the owner first.
- Email goes through any standard mail server set in the environment, so a self-hosted Tego can have it or do without.
- Afterwards, a security review of the whole app.

### 4. Where it runs (step O4)

| Option                                                 | Per month | For                                                                 | Against                                                                                              |
| ------------------------------------------------------ | --------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **A. Trial:** Vercel and Supabase, free plans          | $0        | Costs nothing                                                       | No backups; the database pauses after a week unused                                                  |
| **B. Recommended to start:** Supabase Pro, Vercel free | $25       | Daily backups kept 7 days; servers in São Paulo; little to maintain | Vercel's free plan is only for non-commercial use                                                    |
| **C. Once it charges:** both paid                      | About $45 | As B, and commercial use is allowed                                 | The most expensive                                                                                   |
| **D. One server** with our Docker setup                | About €7  | Cheapest, and the same as self-hosting                              | Updates, security and failures are the owner's; no servers in South America at the provider compared |

- Prices were read on 2026-12-28 and are checked again before paying. The domain and a mail service are apart.
- B keeps what was already decided (Supabase only as a database). Nothing in the code depends on either, so moving to D is possible.
- Whether an app open to the public counts as "non-commercial" for Vercel isn't clear-cut. If in doubt, C from the start.
- **Automatic prices stay off online.** The free key is for one person's own use. Each household types its prices.

### 5. Backups and updates (step O4)

- The provider's daily backup, plus **a weekly encrypted copy somewhere else,** so that losing one account doesn't lose everything.
- **Restoring is practiced once before opening,** and written down step by step. A backup nobody has restored doesn't count.
- Database changes are applied by hand after a backup, and shown to the owner first, as until now.
- Production has its own secrets, never the ones from this computer. The owner's accounts at GitHub, the hosting and the domain use
  two-step sign-in.

### 6. Opening (step O5)

1. **Only the owner,** for a week, with their own data loaded from a full copy.
2. **Five to ten invited people.** What they don't understand gets fixed.
3. **Open to everyone,** when the list below is complete.

**Not before opening to everyone:**

- A person has confirmed the legal figures in `docs/verification.md`, starting with Paraguay's. What isn't confirmed stays marked.
- The lawyer has seen the privacy policy, the terms and the disclaimers. Paraguay's new data protection law (7593/2025) is
  expected to apply in full from November 2027; it's better to follow it from the start.
- A backup has been restored, and the security review has nothing serious pending.

### 7. Build order

| Step | Delivers                                      | Who                                                       |
| ---- | --------------------------------------------- | --------------------------------------------------------- |
| O1   | Agreement, trademarks and repository settings | Files here; the owner installs the app and sets the rules |
| O2   | The code, public                              | Checked here; the owner pushes                            |
| O3   | What the app needs before strangers use it    | Here, in small steps                                      |
| O4   | Hosting, domain, backups                      | The owner creates and pays for the accounts               |
| O5   | Opening in three stages                       | The owner decides each one                                |

Charging for Tego isn't part of this. It needs other sources for inflation and prices first.

## Questions for the owner

The first two were answered as proposed (owner, 2026-12-28).

1. **Who receives the rights in `CLA.md`?** Proposed: the owner personally, by legal name, able to pass them on to a company.
2. **Is outside code welcome from the start?** Proposed: yes for reports and data with sources; code once the lawyer has reviewed the
   agreement.
3. **Which hosting option?** Proposed: B. It can wait until step O4.
4. **Which domain?** It can wait too, but check that it's free before the name spreads.

## Consequences

- The first weeks go into agreements, email and safety, not new features.
- From the day others use it, breaking something affects people. Updates get slower and more careful.

## Alternatives considered

- **Opening the app first and the agreement later.** One accepted contribution without it can block other licenses, and asking for
  permission afterwards depends on finding that person.
- **A sign-off line in each commit instead of an agreement.** Simpler, but it only says that the code can be contributed; it doesn't
  allow relicensing.
- **Accepting no outside code.** No agreement needed, but country packs depend on people who know each country.
