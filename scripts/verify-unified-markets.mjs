import assert from "node:assert/strict";
import { MARKETPLACES } from "../packages/shared/constants.ts";
import { MARKET_IDS, marketplaceLabel } from "../apps/mobile/src/lib/marketApi.ts";
import { unifiedMarketIds, sourceMarketName } from "../apps/web/src/lib/unifiedMarkets.ts";
import { markets } from "../services/marketplace/marketplace-input.mjs";
const expected=["1688","alibaba","yiwugo","chinagoods"];
for(const [surface,ids] of Object.entries({
  shared:MARKETPLACES.map(x=>x.slug), mobile:MARKET_IDS, web:unifiedMarketIds, worker:markets
})) assert.deepEqual([...ids],expected,surface+" public marketplace vocabulary drift");
assert.equal(marketplaceLabel("taobao"),"Taobao");
assert.match(sourceMarketName("taobao"),/Taobao/);
console.log("Four unified public marketplaces match mobile, web, shared and private gateway; historical display is separate.");
