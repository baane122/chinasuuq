// A dedicated private bucket with no app-client policies. Keys are generated
// here, never provided by the caller. Only authenticated staff searches reach
// these helpers. A provider only sees a short-lived read link for ONE object.
const id = "marketplace-staff-photos";
const lifetime = 120;
const limit = 1_048_576;
const ownFile = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.jpg$/;

export async function photoStore(storage) {
  let bucket = await storage.getBucket(id);
  if (!bucket.data && (Number(bucket.error?.statusCode) === 404 ||
      Number(bucket.error?.status) === 404 || bucket.error?.message === "Bucket not found")) {
    await storage.createBucket(id, {
      public: false, allowedMimeTypes: ["image/jpeg"], fileSizeLimit: limit,
    });
    // Also handles another authorized request creating the bucket first.
    bucket = await storage.getBucket(id);
  }
  const b = bucket.data;
  if (bucket.error || b?.id !== id || b.public !== false ||
      Number(b.file_size_limit) !== limit || b.allowed_mime_types?.length !== 1 ||
      b.allowed_mime_types[0] !== "image/jpeg") throw Error("photo_store");
  const files = storage.from(id);
  // Also recover from an interrupted worker. Never touch other uploads or
  // active searches. Expired links cannot fetch later files with new UUIDs.
  const { data, error } = await files.list("", {
    limit: 100, sortBy: { column: "created_at", order: "asc" },
  });
  if (error || !Array.isArray(data)) throw Error("photo_store");
  const stale = data.filter(f => ownFile.test(f.name) &&
    Date.parse(f.created_at) < Date.now() - 180_000).map(f => f.name);
  if (stale.length && (await files.remove(stale)).error) throw Error("photo_cleanup");
  return files;
}

export async function withPrivatePhoto(files, pixels, origin, use) {
  if (!(pixels instanceof Uint8Array) || !pixels.length || pixels.length > limit)
    throw Error("invalid_photo");
  const path = crypto.randomUUID() + ".jpg";
  try {
    const result = await files.upload(path, pixels, {
      contentType: "image/jpeg", cacheControl: "0", upsert: false,
    });
    if (result.error || result.data?.path !== path) throw Error("photo_upload");
    const signed = await files.createSignedUrl(path, lifetime);
    if (signed.error || !signed.data?.signedUrl) throw Error("photo_sign");
    const url = new URL(signed.data.signedUrl);
    if (url.protocol !== "https:" || url.origin !== origin ||
        url.username || url.password || !url.searchParams.get("token") ||
        url.pathname !== "/storage/v1/object/sign/" + id + "/" + path)
      throw Error("photo_sign");
    return await use(url.href);
  } finally {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (!(await files.remove([path])).error) break;
      } catch { /* retry once, then recover on the next availability check */ }
      if (attempt === 1) console.warn("Temporary marketplace photo cleanup pending");
    }
  }
}
