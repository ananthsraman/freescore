# Contributing

Thanks for your interest! Bug reports, ideas from fellow musicians, and pull requests are all welcome.

## Getting started

```bash
python3 app/serve.py            # http://localhost:8765
```

There is no build step: edit files in `app/` and reload. The architecture is described in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Before opening a pull request

1. Run the tests, either at http://localhost:8765/tests.html or headlessly:
   ```bash
   pip install playwright && python -m playwright install chromium
   python scripts/run_browser_tests.py
   ```
2. Add a test for any bug fix or new behaviour (`app/tests/tests.js`).
3. If you change any file the app needs offline, bump `VERSION` in `app/sw.js`.
4. Keep the project's principles in mind:
   - **No build step, no framework.** Plain ES modules; anything not needed at startup is loaded with `import()`.
   - **The user's data stays on their device** unless they choose to back up, sync or share it.
   - **Plain language** in the UI. Every setting explains itself.

## Branches and commits

- Branch from `main` using `feat/…`, `fix/…`, `docs/…`, `test/…` or `ci/…`.
- Use [Conventional Commit](https://www.conventionalcommits.org/) style titles, such as `fix(viewer): …`.
- Pull requests are squash-merged once CI passes.

Please be kind and constructive in issues and reviews.
