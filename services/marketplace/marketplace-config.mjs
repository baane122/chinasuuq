import { grantFreeAllowance, openLedger, stopProvider, usage } from './storage.mjs';
import { markets } from './marketplace-input.mjs';
import { photoVault } from './photo-vault.mjs';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { createMarketplaceSearch } from './marketplaces.mjs';

export function ledgerPath(env = process.env) {
  const dir = resolve(env.CS_DATA_DIR || resolve(homedir(), '.chinasuuq-review'));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return resolve(dir, 'marketplace.sqlite');
}
function allowList(value) {
  const list = (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  if (list.some((m) => !markets.includes(m))) throw new Error('Unknown source in market list');
  return list;
}
export function config(env = process.env) {
  const keywordProvider = env.CS_KEYWORD_PROVIDER || null;
  if (keywordProvider && !['dataguru', 'apish'].includes(keywordProvider))
    throw Error('Unrecognized keyword provider');
  if (keywordProvider && env.CS_APIFY_ONLY === 'true')
    throw Error('Disable Apify-only mode before selecting a keyword provider');
  const apifyOnly =
    env.CS_APIFY_ONLY === 'true' || (!!env.CS_PUBLIC_ORIGIN && env.CS_APIFY_ONLY === undefined);
  const photoMarkets = allowList(env.CS_PHOTO_MARKETS);
  const origin = env.CS_PUBLIC_ORIGIN;
  if (origin && (new URL(origin).origin !== origin || !origin.startsWith('https://') || new URL(origin).port))
    throw new Error('Expected a bare HTTPS origin');
  const photos = photoMarkets.length ? photoVault(origin) : null;
  return {
    apifyOnly,
    keywordProvider,
    fullKeywordPage: env.CS_KEYWORD_FULL_PAGE === 'true',
    dataGuruKey: env.DATAGURU_API_KEY,
    sharedKeywords: (env.CS_SHARED_KEYWORDS ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
    yiwugoApproved: env.CS_YIWUGO_WRITTEN_PERMISSION === 'confirmed',
    origin,
    photos,
    photoMarkets,
    controlToken: env.CS_CONTROL_TOKEN,
    approvedMarkets: allowList(env.CS_MARKETS).filter(
      (m) => m !== 'yiwugo' || env.CS_YIWUGO_WRITTEN_PERMISSION === 'confirmed',
    ),
    approvedImages: allowList(env.CS_IMAGE_MARKETS),
    apishKey: env.APISH_KEY,
    apifyToken: env.APIFY_TOKEN,
    limit: Number(env.CS_MAX_RESULTS ?? (keywordProvider ? 20 : 5)),
  };
}

// These commands run in a trusted shell, never through a buyer or demo-admin endpoint.
// Example: node server/marketplace-config.mjs grant apish 20 <ISO-expiry> --confirmed-free-only
if (import.meta.main) {
  process.umask(0o077);
  const db = openLedger(ledgerPath());
  try {
    const [action = 'status', provider, units, date, flag] = process.argv.slice(2);
    if (action === 'grant') {
      grantFreeAllowance(db, {
        provider,
        units: Number(units),
        expiresAt: Date.parse(date),
        freeOnlyConfirmed: flag === '--confirmed-free-only',
      });
    } else if (action === 'stop' && ['apify', 'apish', 'dataguru'].includes(provider)) stopProvider(db, provider);
    else if (action !== 'status') throw new Error('Usage: status, grant or stop');
    console.table(createMarketplaceSearch(db, config()).availability());
    console.table(usage(db).budgets);
  } finally {
    db.close();
  }
}
