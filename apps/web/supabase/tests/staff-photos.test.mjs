import test from "node:test";
import assert from "node:assert/strict";
import { photoStore, withPrivatePhoto } from "../functions/marketplace-pilot/staff-photos.mjs";

const id = "marketplace-staff-photos";
const bucket = { id, public: false, file_size_limit: 1048576, allowed_mime_types: ["image/jpeg"] };
const origin = "https://project.invalid";

test("a missing bucket can only bootstrap as a restricted private bucket", async () => {
  let created = false;
  const stale = crypto.randomUUID() + ".jpg";
  const files = {
    list: async () => ({ data: [
      { name: stale, created_at: new Date(0).toISOString() },
      { name: "unrelated.jpg", created_at: new Date(0).toISOString() },
      { name: crypto.randomUUID() + ".jpg", created_at: new Date().toISOString() },
    ] }),
    remove: async paths => {
      assert.deepEqual(paths, [stale]);
      return { error: null };
    },
  };
  const storage = {
    getBucket: async () => created ? { data: bucket } : { error: { statusCode: "404" } },
    createBucket: async (key, args) => {
      assert.equal(key, id);
      assert.deepEqual(args, { public: false, allowedMimeTypes: ["image/jpeg"], fileSizeLimit: 1048576 });
      created = true;
    },
    from: name => { assert.equal(name, id); return files; },
  };
  assert.equal(await photoStore(storage), files);
  for (const patch of [{ public: true }, { allowed_mime_types: null }, { file_size_limit: 99999999 }, { id: "wrong" }]) {
    await assert.rejects(photoStore({ ...storage, getBucket: async () => ({ data: { ...bucket, ...patch } }) }), /photo_store/);
  }
});

test("only short-lived links to the intended object leave storage, including failure cleanup", async () => {
  for (const mode of ["ok", "upload", "sign", "domain", "actor"]) {
    let path, removes = 0, calls = 0;
    const files = {
      upload: async (p, bytes, options) => {
        path = p;
        assert.match(path, /^[0-9a-f-]{36}\.jpg$/);
        assert.deepEqual(options, { contentType: "image/jpeg", cacheControl: "0", upsert: false });
        return mode === "upload" ? { error: true } : { data: { path } };
      },
      createSignedUrl: async (p, ttl) => {
        assert.equal(p, path);
        assert.equal(ttl, 120);
        const host = mode === "domain" ? "https://other.invalid" : origin;
        const signedUrl = host + "/storage/v1/object/sign/" + id + "/" + path + "?token=test";
        return mode === "sign" ? { error: true } : { data: { signedUrl } };
      },
      remove: async keys => {
        assert.deepEqual(keys, [path]);
        return { error: ++removes === 1 };
      },
    };
    const job = withPrivatePhoto(files, new Uint8Array(90), origin, async url => {
      calls++;
      assert.equal(url, origin + "/storage/v1/object/sign/" + id + "/" + path + "?token=test");
      if (mode === "actor") throw Error("actor");
      return "results";
    });
    if (mode === "ok") assert.equal(await job, "results");
    else await assert.rejects(job, /photo_sign|photo_upload|actor/);
    assert.equal(removes, 2);
    assert.equal(calls, mode === "ok" || mode === "actor" ? 1 : 0);
  }
});
