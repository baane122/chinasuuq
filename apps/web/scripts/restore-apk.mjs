// Static deployments include the release archive and manifest, but no Git history.
// Check the archive even when a previous build already created the public file.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { unpackApk } from "./apk-archive.mjs";

const manifest = JSON.parse(readFileSync(new URL("../../mobile/apk-manifest.json", import.meta.url), "utf8"));
const output = new URL("../public/app/chinasuuq.apk", import.meta.url);
const bytes = unpackApk();
if (bytes.length !== manifest.bytes || createHash("sha256").update(bytes).digest("hex") !== manifest.sha256) {
  throw Error("The archived APK does not match the signed release manifest.");
}
if (existsSync(output)) {
  if (!readFileSync(output).equals(bytes)) {
    throw Error("The existing public APK differs from the release. Set it aside or stamp the verified new build first.");
  }
} else {
  mkdirSync(new URL(".", output), { recursive: true });
  writeFileSync(output, bytes, { flag: "wx" });
}
console.log(`Verified Android build ${manifest.androidVersionCode} (${bytes.length} bytes).`);
