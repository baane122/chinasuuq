// Readiness check for a private build. No image, product query or actor job.
import { createMarketClient, MARKET_IDS } from '../../apps/mobile/src/lib/marketApi.ts';
const client = createMarketClient(process.env.EXPO_PUBLIC_MARKETPLACE_ORIGIN);
if (!client.configured)
  throw Error('Set EXPO_PUBLIC_MARKETPLACE_ORIGIN to the HTTPS gateway origin before building.');
const ready = await client.photoMarkets();
const required = (process.env.CS_CHECK_PHOTO_MARKETS || '1688,alibaba,chinagoods')
  .split(',')
  .map((x) => x.trim());
if (!required.every((x) => MARKET_IDS.includes(x) && ready.includes(x)))
  throw Error('Missing photo routes. Available markets: ' + (ready.join(', ') || 'none'));
console.log('Photo routes ready:', ready.join(', '));
