# Contributing to Toolstack

Thanks for helping improve Toolstack. Issues and pull requests are welcome in Chinese or English.

## Development workflow

1. Fork the repository and create a topic branch from `master`.
2. Install dependencies with `npm install` (the project pins `https://registry.npmjs.org/` in `.npmrc`).
3. Run `npm run check` and `npm run verify:all` before opening a PR.
4. Run `SITE_URL=https://example.com npm run build` when changing pages, SEO output, or assets.
5. Keep commits focused and use `<type>(<scope>): <subject>` with an English subject.

## Code conventions

- Keep all tool code client-side; only comments, page views, OAuth, and admin endpoints belong in the Worker.
- Browser UI copy is bilingual (English / Chinese). Use the existing i18n helpers instead of hardcoding strings.
- Do not add a production origin or role email outside `site.json` and documentation. `npm run check:no-hardcoded-origin` enforces this.
- New D1 tables and indexes must use the `toolstack_` prefix and be documented in `server/schema.sql`.
- Add or update pure assertion scripts when changing shared rules.
- Do not commit secrets, `.dev.vars`, tokens, or personal email addresses.

## Reporting issues

Include the tool slug, browser, locale, and steps to reproduce. For security issues, follow [SECURITY.md](./SECURITY.md) instead of opening a public issue.
