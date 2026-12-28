# Setting up the repository on GitHub

For the maintainer. These settings live on GitHub, not in the code, so they're done by hand. The reasons are in
[ADR-0043](adr/0043-going-online.md). Menu names may change over time.

## Before making it public

- [ ] The history has been checked for passwords, keys, and personal data. What's published can't be taken back.
- [ ] The owner's GitHub account uses two-step sign-in.
- [ ] **Settings → Actions → General:** workflow permissions are "Read repository contents". "Allow GitHub Actions to
      create and approve pull requests" is on, which the monthly holiday update needs.

## Right after making it public

- [ ] **Settings → Advanced Security:** turn on private vulnerability reporting, Dependabot alerts, secret scanning, and
      push protection. `SECURITY.md`, the code of conduct, and the issue forms depend on the private reports.
- [ ] **Issues → Labels:** create `data`. The forms also use `bug` and `enhancement`, which already exist.
- [ ] **Settings → Rules → Rulesets**, a new branch ruleset for `main`:
  - Bypass list: repository admin, so the owner can still commit directly.
  - Block deletions and force pushes.
  - Require a pull request, with one approval from code owners.
  - Require the checks in `.github/workflows/ci.yml`. They can be picked once they've run on GitHub.
- [ ] Open an issue with each form, and check that **Report a vulnerability** appears on the Security tab.

Pull requests opened by the holiday update don't start the checks on their own. Close and reopen them to start them.

## Once a lawyer has reviewed the agreement

- [ ] Remove the draft notice from `CLA.md`, and update "What we accept today" in `CONTRIBUTING.md`, the `README.md`, and
      the pull request template.
- [ ] Put the exact text of `CLA.md` in a public Gist. The Gist is what people sign, so change both together.
- [ ] Install the [CLA Assistant app](https://github.com/apps/cla-assistant) on this repository only, and link the Gist
      at [cla-assistant.io](https://cla-assistant.io).
- [ ] Exempt the bots that open pull requests here, which can't sign.
- [ ] **Try it from another account:** the pull request must be blocked, and unblocked after signing.
- [ ] Add its check to the required ones in the ruleset.
- [ ] Every month, download the list of who signed and keep it with the backups. It's personal data: don't commit it.
