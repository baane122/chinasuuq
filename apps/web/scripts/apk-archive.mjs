import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";

// Keep the signed bytes intact. Three equal-sized parts fit this release through
// the repository connector's 16 MiB limit per base64-encoded upload.
export const apkParts = ["001", "002", "003"].map(suffix => "release/chinasuuq.apk.gz." + suffix);
const paths = apkParts.map(part => new URL("../" + part, import.meta.url));

export function unpackApk() {
  const compressed = Buffer.concat(paths.map(path => readFileSync(path)));
  return gunzipSync(compressed, { maxOutputLength: 100 * 1024 * 1024 });
}

export function packApk(bytes) {
  const compressed = gzipSync(bytes);
  const size = Math.ceil(compressed.length / paths.length);
  mkdirSync(new URL("../release/", import.meta.url), { recursive: true });
  paths.forEach((path, index) => {
    writeFileSync(path, compressed.subarray(index * size, (index + 1) * size));
  });
}
