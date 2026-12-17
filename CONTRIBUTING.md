# Contributing to skydive-win

Thanks for your interest! **skydive-win** is a Windows-focused fork of [Open Skydive](https://github.com/Valen-Team/open-skydive). Everyone is welcome to contribute through the standard GitHub **fork + pull request** workflow.

> GitHub personal repositories do not have a "public write" switch. Direct `git push` is limited to maintainers (collaborators with write access); everyone else contributes by forking this repository and opening a pull request against `main`. Maintainers review and merge PRs. See [中文贡献指南](CONTRIBUTING.zh-CN.md).

## Workflow

1. Fork this repository on GitHub: <https://github.com/shenwz1986/skydive-win>.
2. Clone your fork and add the upstream remote:

   ```powershell
   git clone https://github.com/<your-name>/skydive-win.git
   cd skydive-win
   git remote add upstream https://github.com/shenwz1986/skydive-win.git
   git fetch upstream
   git switch -c fix/short-topic upstream/main
   ```

3. Install dependencies and make your change:

   ```powershell
   npm ci
   npm start
   ```

4. Run the checks that apply:

   ```powershell
   npm test
   # If you changed UI sources or offline demo docs:
   npm run build:demo -- --docs
   # If you changed Playwright/UI tests:
   npm run test:ui
   ```

5. Commit, push to your fork, and open a pull request against `main`. Fill in the PR template, describe what changed and how you tested it.
6. CI (Ubuntu + Windows unit tests, offline canvas UI checks) must pass before merge.

## Never commit secrets

`skydive-win` controls a real Windows desktop and can talk to paid model APIs. Keep secrets out of the repository:

- Do **not** commit `.env`, `.env.*` (except `.env.example`), API keys, tokens, cookies, logs or screenshots containing keys.
- Use `.env.example` as the template; keep real keys in a local, git-ignored `.env`.
- Do **not** paste API keys or access tokens into issues, pull requests, discussions, commit messages or screenshots. Redact them first.
- If a key is accidentally exposed, revoke/rotate it immediately at the provider. For GitHub credentials, revoke the token and create a new one.
- Realtime/API tests in `npm test` use local fixtures and do not need real keys. If you run live manual tests, keep the credentials local.

## Generated files

- `docs/open-skydive.html`, `docs/field-guide.html` and `docs/field-guide-zh.html` are generated from UI sources by `npm run build:demo -- --docs`. If your change affects the offline demo, rebuild and commit those files; CI checks that they match.
- Do not commit `node_modules/`, `dist/`, `out/`, `*.log`, `test-results/` or `.playwright/` (already in `.gitignore`).

## Scope and style

- Keep pull requests focused; one topic per PR.
- Preserve upstream copyright, `LICENSE`, `NOTICE` and attribution; modifications remain Apache-2.0.
- For user-facing behavior, update the relevant docs (`README.md`, `README.zh-CN.md`, `docs/skydive-win.md`, `docs/skydive-win.zh-CN.md`).
- Keep new dependencies minimal and explain why they are needed.
- For realtime/chess changes, report measured latency and test conditions (Windows version, screen resolution/scaling, whether you cropped the workspace).
- For large features, open an issue/discussion first so design can be agreed before implementation.

## Reporting issues

Use the GitHub issue templates. Include:

- Windows version, display resolution and scaling, Node/Electron version;
- steps to reproduce, expected vs. actual behavior;
- logs with secrets/tokens redacted (`%APPDATA%\Open Skydive\realtime.log` for realtime mode);
- screenshots when useful, with keys/personal information removed.

For general questions and ideas, use [Discussions](https://github.com/shenwz1986/skydive-win/discussions) or open an issue.

## License

By contributing, you agree that your contributions are licensed under the Apache License 2.0, the same license as this repository.
