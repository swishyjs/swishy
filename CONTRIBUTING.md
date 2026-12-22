# Contributing to Swishy

Thanks for helping. Swishy stays tiny, fast, accessible and safe, and every change is measured against those four.

## Set up

```sh
nvm use          # Node 24, from .nvmrc
npm ci
npx playwright install chromium webkit firefox
npm run check    # lint, types, build with size budgets, unit tests
npm run test:browser
npm run hooks    # once: checks for personal details and secrets before every push
```

`npm run dev` serves the test fixtures on http://localhost:8000/tests/fixtures/ with a live rebuild; `npm run site` builds and serves the site (docs, demo and playground) on http://localhost:8000/.

## The rules

- **Size budgets** (minified and gzipped, enforced by `npm run build`): the limits are `BUDGETS` in `scripts/build.mjs`. Put the build's size table in your pull request, before and after.
- **Zero runtime dependencies.**
- **Performance:** animate only `transform` and `opacity`; no layout reads at start; no timers, listeners or observers left running for a set that isn't showing or a hidden tab.
- **Accessibility:** follow the WAI-ARIA carousel pattern; keep the pause button, keyboard support and reduced motion working; the first slide must show without JavaScript.
- **Security:** no `eval`, `new Function` or `innerHTML`; it must work under a strict Content Security Policy.
- **Tests first:** add a failing test, then the code. Browser tests run in Chromium, WebKit and Firefox.
- **Clean:** remove what a change replaces; no commented-out code or unused files.
- **Your own work only:** never copy code from another project.
- **No personal details:** no names, emails or company details in files or commits. Commit with your GitHub no-reply address (GitHub → Settings → Emails). `npm run check:private` checks the files; the pre-push hook and CI also check the commits.

## Pull requests

Branch from `main` (`feature/…`, `fix/…`, `chore/…`) and open a pull request into `main`. CI runs the whole suite.

## Releases

Add the changes under a new version in `CHANGELOG.md`, set the version in `package.json`, then push a `v*` tag. The release workflow runs every check and attaches the built files to a GitHub release.
