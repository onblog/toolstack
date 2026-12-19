#!/usr/bin/env node
/**
 * Validate the root `site.json` without pulling in a JSON Schema dependency.
 * Rules mirror `site.schema.json` and the project's site-config convention.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url);
const file = join(root.pathname, 'site.json');
let config;
try {
  config = JSON.parse(readFileSync(file, 'utf8'));
} catch (error) {
  console.error(`check-site-config: cannot read site.json: ${error.message}`);
  process.exit(1);
}

const failures = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
};
const isHttpUrl = (value) => {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
};
const isEmail = (value) => typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

check(config && typeof config === 'object' && !Array.isArray(config), 'site.json must be an object');
check(config.schemaVersion === 1, 'schemaVersion must be 1');
check(typeof config.product?.name?.en === 'string' && config.product.name.en.length > 0, 'product.name.en is required');
check(typeof config.product?.name?.zh === 'string' && config.product.name.zh.length > 0, 'product.name.zh is required');
check(isEmail(config.contactEmail), 'contactEmail must be a valid email');
check(typeof config.author?.name === 'string' && config.author.name.length > 0, 'author.name is required');
check(isHttpUrl(config.author?.url), 'author.url must be an http(s) URL');
check(isHttpUrl(config.repository), 'repository must be an http(s) URL');
for (const [key, value] of Object.entries(config.externalLinks ?? {})) {
  check(isHttpUrl(value), `externalLinks.${key} must be an http(s) URL`);
}
const allowed = new Set(['schemaVersion', 'product', 'contactEmail', 'author', 'repository', 'externalLinks']);
for (const key of Object.keys(config)) check(allowed.has(key), `unknown top-level field: ${key}`);

if (failures.length > 0) {
  console.error('check-site-config failed:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log('check-site-config: ok');
