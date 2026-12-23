import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { checkPublication } from "../scripts/check-publication.mjs";

const commit = "a".repeat(40);
const pkg = {
  name: "@andrestobelem/clone",
  version: "1.2.3",
  gitHead: commit,
  dist: {
    tarball:
      "https://registry.npmjs.org/@andrestobelem/clone/-/clone-1.2.3.tgz",
    integrity:
      "sha512-" + createHash("sha512").update("archive").digest("base64"),
  },
};
function check(metadata = pkg, bytes = "archive", tag = "v1.2.3") {
  return checkPublication(tag, commit, pkg.version, async (url) => {
    if (url === pkg.dist.tarball) return new Response(bytes);
    assert.equal(
      url,
      "https://registry.npmjs.org/@andrestobelem%2fclone/latest",
    );
    return Response.json(metadata);
  });
}
test("Accept the published release only after downloading the package", async () => {
  await check();
});
test("Reject stale tags, versions, package names and commits", async () => {
  await assert.rejects(check(pkg, "archive", "v1.2.2"), /release tag/);
  for (const patch of [
    { version: "1.2.4" },
    { name: "clone" },
    { gitHead: "b".repeat(40) },
  ])
    await assert.rejects(check({ ...pkg, ...patch }), /npm latest/);
});
test("Reject unexpected URLs, unavailable packages and corrupt downloads", async () => {
  await assert.rejects(
    check({ ...pkg, dist: { tarball: "https://example.org/pkg" } }),
    /tarball URL/,
  );
  await assert.rejects(check(pkg, "wrong"), /integrity/);
  await assert.rejects(
    checkPublication("v1.2.3", commit, pkg.version, async (url) => {
      if (url === pkg.dist.tarball) throw new Error("HTTP 404");
      return Response.json(pkg);
    }),
    /HTTP 404/,
  );
});
