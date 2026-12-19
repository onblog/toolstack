# Security policy

Please do not report security vulnerabilities in public issues. Use GitHub's private vulnerability reporting for this repository, or contact the maintainer through the address listed in `site.json`.

When reporting, include the affected endpoint or page, reproduction steps, and the impact you observed. Do not include production secrets or other users' personal data.

The project never stores upstream API keys in the repository. Configure Worker secrets with `wrangler secret put` and keep local values in `.dev.vars` (ignored by Git).

The admin console uses its own session cookie and login throttling. Change the seeded credentials immediately after the first deployment.
