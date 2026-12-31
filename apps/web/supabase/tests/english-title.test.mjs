import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { englishLabel, englishListings } from "../functions/marketplace-search/english-title.mjs";

test("the app and worker produce the same labels", () => {
  assert.equal(readFileSync(new URL("../functions/marketplace-search/english-title.mjs", import.meta.url),"utf8"),
    readFileSync(new URL("../../../mobile/src/lib/english-title.mjs", import.meta.url),"utf8"));
});
test("three 1688 shoe listings retain their product and price data", () => {
  const original = [
    "鞋子女鞋百搭2025春秋新款厚底薄款透气网红运动鞋爆款德训鞋女鞋",
    "跨境大码男鞋2025跑鞋春秋新款减震回弹学生跑步鞋透气轻便休闲鞋",
    "运动鞋女款春季新款跨境shoes女鞋批发飞织透气休闲鞋百搭网鞋",
  ].map((title,i) => ({title, id:String(i), minimum:1, indicativeFrom:[21,19,null][i],currency:"CNY"}));
  const labels = englishListings(original);
  assert.deepEqual(labels.map(i => i.title), [
    "Women’s platform sneakers · Breathable",
    "Men’s running shoes · Cushioned, lightweight, large sizes",
    "Women’s knit sneakers · Breathable",
  ]);
  assert.deepEqual(labels.map(({originalTitle, ...item}) => ({...item,title:originalTitle})), original);
  assert.deepEqual(englishListings(labels), labels);
});
test("accessories, ambiguous descriptions and English names", () => {
  assert.equal(englishLabel("男鞋运动鞋鞋垫"), "Men’s insoles");
  assert.equal(englishLabel("手机壳"), "Phone case");
  for (const s of ["Canvas bag", "通用配件", "适用运动鞋", "运动鞋清洁剂", "新品2026"]) assert.equal(englishLabel(s), null);
});
