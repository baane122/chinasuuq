import assert from "node:assert/strict";

// A release assembled through GitHub's API can have the exact same tree as a
// local checkout with a different commit history. Reconcile only identical
// trees before queuing builds. An ordinary fast-forward push guards races.
export function syncRelease(git, url, branch, allowMerge = true) {
  assert(/^release\/chinasuuq-\d+\.\d+\.\d+$/.test(branch), "Expected a ChinaSuuq release branch");
  const ref = "refs/heads/" + branch;
  const remoteHead = () => git("ls-remote", url, ref).split(/\s/)[0];
  const head = () => git("rev-parse", "HEAD");
  const remote = remoteHead();
  if (remote === head()) return;
  if (remote) {
    git("fetch", "--no-tags", url, ref);
    assert.equal(git("rev-parse", "FETCH_HEAD"), remote, "Release changed during fetch. Retry.");
    if (git("merge-base", "HEAD", remote) !== remote) {
      assert(allowMerge, "Inspect the published APK commit before resuming.");
      const tree = git("rev-parse", "HEAD^{tree}");
      assert.equal(git("rev-parse", remote + "^{tree}"), tree, "Release has different files. Review before building.");
      git("merge", "--no-edit", remote);
      assert.equal(git("rev-parse", "HEAD^{tree}"), tree, "Merge changed the release.");
    }
  }
  git("push", url, "HEAD:" + ref);
  assert.equal(remoteHead(), head(), "GitHub did not confirm the release commit.");
}
