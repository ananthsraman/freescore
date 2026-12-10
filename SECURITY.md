# Security policy

Standlight runs entirely in the browser and stores data only on the user's device. Even so, security reports are
very welcome, especially about:

- script injection through imported files, titles or shared-hub listings
- ways to bypass the Content Security Policy or the link allowlist
- OAuth handling for Dropbox and OneDrive (PKCE, token storage, redirect validation)
- any network request that sends library data somewhere the user didn't choose

**Please report privately** using GitHub's [private vulnerability reporting](../../security/advisories/new) instead of
opening a public issue. I'll reply as soon as I can and credit you in the fix if you'd like.

The protections in place are described in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#security-model), and the
automated security tests live in `app/tests/tests.js`.
