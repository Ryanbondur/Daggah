/**
 * Hosted global season clock (bundled into api/daggah-season.js).
 * Edit api/_lib/* then run: node scripts/bundle-api.mjs
 */
export const runtime = 'nodejs';
export { GET, OPTIONS } from '../_lib/seasonApi';
