import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { syncRelease } from "./release-branch.mjs";

const branch = "release/chinasuuq-1.0.0";

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "chinasuuq-release-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid",
    "-c", "commit.gpgSign=false", "-c", "core.hooksPath=/dev/null", ...args],
    { cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q");
  git("checkout", "-qb", "main");
  const commit = (message, contents) => {
    writeFileSync(join(directory, "app"), contents);
    git("add", "app");
    git("commit", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  const base = commit("original", "original");
  git("init", "-q", "--bare", "repo.git");
  git("push", "./repo.git", "main");
  git("checkout", "-qb", branch);
  const remote = () => git("--git-dir=repo.git", "rev-parse", "refs/heads/" + branch);
  const sync = () => syncRelease(git, "./repo.git", branch);
  t.after(() => {
    try { assert.equal(git("--git-dir=repo.git", "rev-parse", "refs/heads/main"), base); }
    finally { rmSync(directory, { recursive: true, force: true }); }
  });
  return { git, base, commit, sync, remote };
}

test("first upload, retry and signed APK commit keep main untouched", t => {
  const { git, commit, sync, remote } = fixture(t);
  const source = commit("local release", "version 1");
  sync();
  sync();
  assert.equal(remote(), source);
  const stamped = commit("new APK", "version 1 signed");
  sync();
  assert.equal(remote(), stamped);
  assert.equal(git("rev-parse", "HEAD^"), source);
});

test("different commits with the same files retain both histories", t => {
  const { git, base, commit, sync, remote } = fixture(t);
  const published = commit("published release", "version 1");
  git("push", "./repo.git", branch);
  git("checkout", "-qb", "local-copy", base);
  const local = commit("prepared release", "version 1");
  sync();
  assert.equal(git("rev-parse", "HEAD^1"), local);
  assert.equal(git("rev-parse", "HEAD^2"), published);
  assert.equal(git("rev-parse", "HEAD^{tree}"), git("rev-parse", published + "^{tree}"));
  assert.equal(remote(), git("rev-parse", "HEAD"));
});

test("different source on the release branch stops publication", t => {
  const { git, base, commit, sync, remote } = fixture(t);
  const published = commit("newer remote", "version 2");
  git("push", "./repo.git", branch);
  git("checkout", "-qb", "local-copy", base);
  const local = commit("prepared release", "version 1");
  assert.throws(sync, /different files/);
  assert.equal(remote(), published);
  assert.equal(git("rev-parse", "HEAD"), local);
});

test("a production ref is always rejected", () => {
  assert.throws(() => syncRelease(() => assert.fail("git called"), "./repo.git", "main"), /release branch/);
});
