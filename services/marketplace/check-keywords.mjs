// Operator-only trial. Never seed or replenish the allowance from this command.
// The configured provider is contacted for explicitly approved sources only.
import { performance } from 'node:perf_hooks';
import { config, ledgerPath } from './marketplace-config.mjs';
import { createMarketplaceSearch } from './marketplaces.mjs';
import { openLedger } from './storage.mjs';
import { withVaultCredentials } from './vault-credentials.mjs';

if (process.argv[2] !== '--use-free-allowance') throw Error('Explicit free trial flag required');
process.umask(0o077);
const settings = config();
if (!settings.keywordProvider || !settings.approvedMarkets.some(id => ['1688','alibaba'].includes(id)))
  throw Error('Select a keyword provider and authorized markets');
const db = openLedger(ledgerPath());
try {
  const service = createMarketplaceSearch(db,
    settings.keywordProvider === 'apish' ? await withVaultCredentials(settings) : settings);
  for (const market of ['1688','alibaba'].filter(id => settings.approvedMarkets.includes(id))) {
    for (const text of ['bags','shoes','wireless headphones']) {
      const start = performance.now();
      const { sources:[page] } = await service.search({market,text},'operator-check');
      const ms = Math.round(performance.now()-start);
      console.log({market,text,ms,state:page.state,products:page.items.length,
        priced:page.items.filter(i => i.indicativeFrom).length,linked:page.items.filter(i => i.url).length});
      if (page.state !== 'results') { process.exitCode = 1; break; }
    }
  }
} finally {
  db.close();
}
