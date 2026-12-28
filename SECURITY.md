# Security

Tego holds people's financial data, so security reports come before anything else.

## Reporting a problem

**Don't open a public issue.** On this repository's **Security** tab, choose **Report a vulnerability**. Only the
maintainer sees it.

Please include:

- What someone could do with it, and to whom.
- The steps to reproduce it, with invented data. Never send real financial data, passwords, or keys.
- The commit or version, and how you run Tego.

Tego is maintained by one person. You'll get an answer as soon as possible, and we'll agree with you on when to publish
the details. There's no reward program.

## Testing

Test only on your own installation. Don't try to reach other people's data, and don't overload a server that isn't
yours.

## Which versions get fixes

There are no numbered versions yet. Fixes go to `main`, so keep your installation up to date with it.

## If you run your own Tego

Put it behind HTTPS, use your own random secrets in `docker/.env`, keep backups, and update often.
