import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, it } from "vitest";

const signed = Buffer.from("fixture release");
let root: string;
const file = (path: string) => join(root, path);
const restore = () => spawnSync(process.execPath, [file("web/scripts/restore-apk.mjs")], { encoding: "utf8" });
const pack = (data: Buffer) => execFileSync(process.execPath, ["--input-type=module", "-e",
  'import {packApk} from "./apk-archive.mjs"; packApk(Buffer.from(process.argv[1], "hex"))', data.toString("hex")],
  { cwd: file("web/scripts") });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "cs-apk-"));
  for (const dir of ["web/scripts", "web/release", "mobile"]) mkdirSync(file(dir), { recursive: true });
  copyFileSync("scripts/restore-apk.mjs", file("web/scripts/restore-apk.mjs"));
  copyFileSync("scripts/apk-archive.mjs", file("web/scripts/apk-archive.mjs"));
  pack(signed);
  writeFileSync(file("mobile/apk-manifest.json"), JSON.stringify({
    bytes: signed.length, sha256: createHash("sha256").update(signed).digest("hex"), androidVersionCode: "9",
  }));
  return () => rmSync(root, { recursive: true, force: true });
});

it("restores the exact APK on a fresh checkout and supports repeat builds", () => {
  expect(restore().status).toBe(0);
  expect(restore().status).toBe(0);
  expect(readFileSync(file("web/public/app/chinasuuq.apk"))).toEqual(signed);
});

it("rejects a different archive of the same unpacked size before publishing", () => {
  pack(Buffer.alloc(signed.length));
  expect(restore().stderr).toContain("does not match");
  expect(existsSync(file("web/public/app/chinasuuq.apk"))).toBe(false);
});

it("never lets a cached APK hide a corrupt archive", () => {
  expect(restore().status).toBe(0);
  writeFileSync(file("web/release/chinasuuq.apk.gz.002"), "truncated");
  expect(restore().status).toBe(1);
});

it("preserves an unstamped replacement without allowing it to ship", () => {
  expect(restore().status).toBe(0);
  const apk = file("web/public/app/chinasuuq.apk");
  writeFileSync(apk, "pending");
  expect(restore().stderr).toContain("differs from the release");
  expect(readFileSync(apk, "utf8")).toBe("pending");
});
