// Build both platforms without store submission or direct production pushes. Resume via the Expo build history
// for the same Git commit, so a dropped connection never forces a duplicate job.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { syncRelease } from "./release-branch.mjs";
import { apkParts } from "../apps/web/scripts/apk-archive.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const mobile = join(root, "apps/mobile");
const web = join(root, "apps/web");
const apk = "apps/web/public/app/chinasuuq.apk";
const manifest = "apps/mobile/apk-manifest.json";
const releaseFiles = [...apkParts.map(path => "apps/web/" + path), manifest];
const repo = "baane122/chinasuuq";
const ssh = "git@github.com:" + repo + ".git";
const https = "https://github.com/" + repo + ".git";
const project = "a8484922-0c4f-4f79-b4be-f93fe1dd5747";
const app = "com.chinasuuq.app";
const certificate = "c249797dd2ee1879365d9ba0c2b98466e4e1a696a459a779c81a017ee7d90e1e";
const cli = process.env.EAS_CLI_PATH || "eas";
const run = (cmd, args, cwd = root, live = false) =>
  execFileSync(cmd, args, {
    cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
    stdio: live ? "inherit" : ["ignore", "pipe", "inherit"],
  })?.trim();
const git = (...args) => run("git", args);
const json = file => JSON.parse(readFileSync(join(root, file), "utf8"));
const config = json("apps/mobile/app.json").expo;
const version = config.version;
const branch = "release/chinasuuq-" + version;
const dist = join(root, ".build", version);
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(homedir(), "Library/Android/sdk");
const tools = join(sdk, "build-tools");
const latest = readdirSync(tools).filter(d => /^\d+\.\d+\.\d+$/.test(d) &&
  ["apksigner", "aapt"].every(f => existsSync(join(tools, d, f))))
  .sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1);
assert(latest, "Install Android SDK Build Tools before publishing.");
const tool = name => join(tools, latest, name);

function verifyFile(file, expectedVersion = version) {
  assert(statSync(file).size < 100 * 1024 * 1024, "APK exceeds the GitHub file limit");
  run("unzip", ["-tq", file]);
  const signer = run(tool("apksigner"), ["verify", "--verbose", "--print-certs", file]);
  assert.match(signer, /^Number of signers: 1$/m, "Expected one Android signing identity");
  // Build Tools 37 labels certificates by signing scheme, e.g. "V2 Signer:".
  const digests = Array.from(signer.matchAll(
    /^(?:Signer #1|V\d+(?:\.\d+)? Signer:) certificate SHA-256 digest: ([a-f0-9]{64})$/gm
  ), match => match[1]);
  assert(digests.length > 0 && digests.every(digest => digest === certificate),
    "Signing certificate differs from the published APK. Stop before replacing it.");
  const info = run(tool("aapt"), ["dump", "badging", file]);
  const pkg = info.match(/^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m);
  assert.equal(pkg?.[1], app);
  assert.equal(pkg[3], expectedVersion);
  assert(info.includes("'arm64-v8a'") && info.includes("'armeabi-v7a'"), "Missing ARM support");
  return Number(pkg[2]);
}

function clean() {
  assert.equal(git("status", "--porcelain"), "", "Commit or set aside local edits first.");
  assert.equal(git("rev-parse", "--abbrev-ref", "HEAD"), branch, "Use the release branch.");
}

function publishRelease(allowMerge) {
  clean();
  try {
    syncRelease(git, ssh, branch, allowMerge);
  } catch (error) {
    if (error.code === "ERR_ASSERTION") throw error;
    clean();
    const withGh = (...args) => git("-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential", ...args);
    syncRelease(withGh, https, branch, allowMerge);
  }
  clean();
  console.log("Verified https://github.com/" + repo + "/tree/" + branch);
}

function latestBuild(platform, profile, source) {
  return JSON.parse(run(cli, ["build:list", "--platform", platform, "--build-profile", profile,
    "--git-commit-hash", source, "--limit", "1", "--non-interactive", "--json"], mobile))[0];
}

function reusable(build) {
  return build && !["ERRORED", "CANCELED"].includes(build.status) &&
    !(build.status === "FINISHED" && Date.parse(build.expirationDate) < Date.now());
}

function queue(platform, profile, source) {
  let build = latestBuild(platform, profile, source);
  if (!reusable(build)) {
    // Interactive EAS handles Apple sign-in directly in the user's terminal.
    const args = ["build", "--platform", platform, "--profile", profile, "--no-wait"];
    if (platform === "android") args.push("--non-interactive", "--freeze-credentials");
    run(cli, args, mobile, true);
    build = latestBuild(platform, profile, source);
  }
  assert(build?.id, "Check Expo build history and rerun to resume.");
  console.log(platform, build.id, build.status);
  return build.id;
}

async function waitFor(id, platform, source) {
  for (;;) {
    const build = JSON.parse(run(cli, ["build:view", id, "--json"], mobile));
    assert.equal(build.id, id);
    assert.equal(build.gitCommitHash, source);
    assert.equal(build.platform, platform);
    console.log(platform, id, build.status);
    if (build.status === "FINISHED") {
      assert.equal(build.appVersion, version);
      assert.equal(build.app?.id, project);
      assert.equal(build.appIdentifier, app);
      assert.equal(build.buildProfile, platform === "IOS" ? "production" : "preview");
      if (platform === "IOS") assert.equal(build.distribution, "STORE");
      const url = build.artifacts?.applicationArchiveUrl || build.artifacts?.buildUrl;
      assert(url && new URL(url).protocol === "https:", "Missing Expo artifact");
      return { url, code: Number(build.appBuildVersion) };
    }
    assert(["NEW", "IN_QUEUE", "IN_PROGRESS"].includes(build.status), "Build stopped. Check Expo for details.");
    await sleep(30000);
  }
}

async function publishApk(id, source, oldCode) {
  const { url, code } = await waitFor(id, "ANDROID", source);
  assert(code > oldCode, "Android versionCode must increase for an update.");
  const file = join(dist, "ChinaSuuq-" + version + "-" + code + ".apk");
  const response = await fetch(url);
  assert(response.ok, "Expo download returned HTTP " + response.status);
  writeFileSync(file, new Uint8Array(await response.arrayBuffer()));
  assert.equal(verifyFile(file), code);
  clean();
  assert.equal(git("rev-parse", "HEAD"), source);
  const files = [apk, ...releaseFiles];
  const previous = files.map(path => readFileSync(join(root, path)));
  try {
    writeFileSync(join(root, apk), readFileSync(file));
    run("node", ["scripts/stamp-apk.mjs", "--build", id], web, true);
    const data = json(manifest);
    assert.equal(data.gitCommit, source);
    assert.equal(Number(data.androidVersionCode), code);
    run("node", ["scripts/verify-apk-freshness.mjs"], web, true);
  } catch (error) {
    files.forEach((path, i) => writeFileSync(join(root, path), previous[i]));
    throw error;
  }
  git("add", "--", ...releaseFiles);
  git("commit", "-m", "Publish ChinaSuuq " + version + " signed APK build " + code, "--", ...releaseFiles);
  console.log("Verified Android APK", file);
}

async function main() {
  const check = process.argv[2] === "--check";
  assert(process.argv.length === 2 || (check && process.argv.length === 3), "Use --check or no arguments");
  assert([ssh, https].includes(git("remote", "get-url", "--push", "origin")));
  assert.equal(config.extra.eas.projectId, project);
  assert.equal(config.android.package, app);
  assert.equal(config.ios.bundleIdentifier, app);
  assert.equal(json("apps/mobile/package.json").version, version);
  assert.equal(json("apps/mobile/package-lock.json").packages[""].version, version);
  const current = json(manifest);
  run("node", ["scripts/restore-apk.mjs"], web, true);
  const oldCode = verifyFile(join(root, apk), current.appVersion);
  assert.equal(oldCode, Number(current.androidVersionCode));
  console.log("ChinaSuuq", version, "published APK code", oldCode, "signature verified");
  if (check) return;
  clean();
  process.env.EAS_CLI_PATH = cli;
  mkdirSync(dist, { recursive: true });
  const stamped = git("log", "-1", "--format=%s") === "Publish ChinaSuuq " + version + " signed APK build " + oldCode;
  if (stamped) {
    assert.equal(git("rev-parse", "HEAD^"), current.gitCommit);
    run("node", ["scripts/verify-apk-freshness.mjs"], web, true);
  }
  const issues = [];
  publishRelease(!stamped);
  const head = git("rev-parse", "HEAD");
  const source = stamped ? current.gitCommit : head;
  run(cli, ["whoami"], mobile, true);
  let android, ios, iosSource = head;
  if (!stamped) {
    try { android = queue("android", "preview", source); }
    catch (error) { issues.push("Android " + error.message); }
  }
  try {
    // After an APK-only commit, look up iOS using the actual app source commit.
    const previous = stamped && latestBuild("ios", "production", source);
    if (reusable(previous)) {
      ios = previous.id;
      iosSource = source;
    } else {
      ios = queue("ios", "production", head);
    }
  } catch (error) { issues.push("iOS " + error.message); }
  if (android) {
    try {
      await publishApk(android, source, oldCode);
      publishRelease(false);
    } catch (error) { issues.push("APK " + error.message); }
  }
  if (ios) {
    try {
      const result = await waitFor(ios, "IOS", iosSource);
      const response = await fetch(result.url);
      assert(response.ok, "iOS download failed. Check Expo build history.");
      const file = join(dist, "ChinaSuuq-" + version + "-" + result.code + ".ipa");
      writeFileSync(file + ".part", new Uint8Array(await response.arrayBuffer()));
      run("unzip", ["-tq", file + ".part"]);
      assert(/^Payload\/[^/]+\.app\/Info\.plist$/m.test(run("unzip", ["-Z1", file + ".part"])));
      renameSync(file + ".part", file);
      console.log("iOS archive", file);
    } catch (error) { issues.push("iOS " + error.message); }
  }
  if (issues.length) throw Error(issues.join("\n"));
  console.log("Builds complete. Review the release branch before merging. No store submission was requested.");
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
