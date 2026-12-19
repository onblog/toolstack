import siteConfig from '../../site.json';

/**
 * Public site metadata. The single source of truth is the repository-root
 * `site.json`; this module only re-exports the fields used by pages.
 *
 * The site origin is intentionally not stored here. Build-time canonical URLs
 * come from `SITE_URL`, and runtime links use the current request origin.
 */
const repository = siteConfig.repository;
const repositoryName = new URL(repository).pathname.split('/').filter(Boolean).pop() || 'toolstack';

export const site = {
  contactEmail: siteConfig.contactEmail,
  repository,
  repositoryName
} as const;
