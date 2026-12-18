# Security

## Reporting a vulnerability

Please report it privately: on GitHub, open the **Security** tab of this repository and choose **Report a
vulnerability**. Don't open a public issue.

You'll get a reply within a week. Once a fix is released, the report is published as a GitHub security advisory,
with credit to you if you'd like.

## Supported versions

Only the latest release gets fixes.

## What Swishy does to stay safe

- No runtime dependencies, no `eval`, `new Function` or `innerHTML`; it works under a strict Content Security Policy.
- Every pull request runs the full test suite, a workflow security scan and a check for personal details.
- GitHub Actions are pinned to full commit hashes; Dependabot keeps them and the dev dependencies up to date.
- Releases are built in CI from the lockfile, without a cache.
