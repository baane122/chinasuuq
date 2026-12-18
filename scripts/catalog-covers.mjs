// Prepare covers for a reviewed snapshot of blank source_products records.
// node scripts/catalog-covers.mjs snapshot.json [preview|apply|undo]
// Prints SQL only. No database connection, credentials or product IDs in source.
// Keep the original snapshot and artwork for undo. The old clients cannot read
// relative paths and production may not host the files yet. Embed small WebPs.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const entries = JSON.parse(readFileSync(new URL("../apps/web/src/lib/picksData.json", import.meta.url)));
const aliases = entries.filter(item => item.alias);
const artwork = new Map(aliases.map(item => [item.alias, item.id]));
assert.equal(artwork.size, aliases.length, "Ambiguous cover alias");

export function coverPlan(rows) {
  assert(Array.isArray(rows) && rows.length > 0, "Expected a nonempty product snapshot");
  const ids = new Set();
  return rows.map(row => {
    const id = row.id.toLowerCase();
    assert.match(id, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    assert(!ids.has(id), "Repeated listing ID");
    ids.add(id);
    assert.equal(row.status, "active");
    assert(!row.image && !row.source_images?.length, "Listing has other media");
    assert(Array.isArray(row.images) && (row.images.length === 0 ||
      (row.images.length === 1 && row.images[0] === "")), "Listing already has media");
    assert(typeof row.updated_at === "string" && Number.isFinite(Date.parse(row.updated_at)), "Missing revision");
    const pick = artwork.get(row.title_english);
    assert(pick && /^pick-[a-z0-9-]+$/.test(pick), "No exact match for " + row.title_english);
    const file = new URL("../apps/web/public/images/picks/" + pick.slice(5) + ".webp", import.meta.url);
    const bytes = readFileSync(file);
    assert(bytes.length <= 32 * 1024 && bytes.toString("ascii", 0, 4) === "RIFF" &&
      bytes.toString("ascii", 8, 12) === "WEBP", "Expected a small WebP");
    return {
      id, title: row.title_english, stamp: row.updated_at, previous: row.images,
      uri: "data:image/webp;base64," + bytes.toString("base64"),
      sha: createHash("sha256").update(bytes).digest("hex"),
    };
  });
}

export function coverSQL(plan, mode = "preview") {
  assert(["preview", "apply", "undo"].includes(mode) && plan.length);
  const preview = mode === "preview";
  const undo = mode === "undo";
  const manifest = JSON.stringify(plan);
  assert(!manifest.includes("$covers$") && Buffer.byteLength(manifest) <= 1024 * 1024);
  const guard = undo ? "p.images = array[m.uri]" : `p.updated_at = m.stamp
    and p.images = m.previous
    and m.previous in (array[]::text[], array['']::text[])
    and coalesce(to_jsonb(p)->>'image', '') = ''
    and coalesce(to_jsonb(p)->>'source_images', '[]') in ('[]', '{}', '')`;
  const query = `with manifest as (
  select * from jsonb_to_recordset($covers$${manifest}$covers$::jsonb)
    as m(id uuid, title text, stamp timestamptz, previous text[], uri text, sha text)
), eligible as materialized (
  select m.* from manifest m join public.source_products p on p.id = m.id
  where p.title_english = m.title and p.status = 'active'
    and ${guard}
    and m.uri like 'data:image/webp;base64,%'
    and encode(sha256(decode(split_part(m.uri, ',', 2), 'base64')), 'hex') = m.sha
  order by p.id${preview ? "" : " for update of p"}
)`;
  if (preview) return query + "\nselect id, title, sha from eligible order by title, id;";
  return query + `
update public.source_products p
set images = ${undo ? "e.previous" : "array[e.uri]"}
from eligible e
where p.id = e.id and (select count(distinct id) from eligible) = ${plan.length}
returning p.id, p.title_english, octet_length(p.images[1]) as cover_bytes;`;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const rows = JSON.parse(readFileSync(process.argv[2], "utf8"));
  console.log(coverSQL(coverPlan(rows), process.argv[3]));
}
