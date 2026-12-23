import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";

const name = "@andrestobelem/clone";
const registry = "https://registry.npmjs.org/";

async function download(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("npm returned HTTP " + response.status);
  return response;
}

export async function checkPublication(tag, commit, version, get = download) {
  if (
    !/^v\d+\.\d+\.\d+$/.test(tag) ||
    tag !== "v" + version ||
    !/^[a-f0-9]{40}$/.test(commit)
  )
    throw new Error("Check the release tag, commit and package version.");
  const metadata = await (
    await get(registry + "@andrestobelem%2fclone/latest")
  ).json();
  if (
    metadata.name !== name ||
    metadata.version !== version ||
    metadata.gitHead !== commit
  )
    throw new Error(
      "npm latest does not match the release version and commit.",
    );
  const url = registry + name + "/-/clone-" + version + ".tgz";
  if (metadata.dist?.tarball !== url)
    throw new Error("Unexpected npm tarball URL.");
  const bytes = await (await get(url)).arrayBuffer();
  const integrity =
    "sha512-" +
    createHash("sha512").update(Buffer.from(bytes)).digest("base64");
  if (!bytes.byteLength || metadata.dist.integrity !== integrity)
    throw new Error("The npm package failed its integrity check.");
}

if (import.meta.main) {
  const { RELEASE_TAG, RELEASE_SHA } = process.env;
  const { version } = JSON.parse(await readFile(process.argv[2], "utf8"));
  for (let attempt = 0; ; attempt++) {
    try {
      await checkPublication(RELEASE_TAG, RELEASE_SHA, version);
      console.log(
        "Verified npm latest and package for " +
          RELEASE_TAG +
          " at " +
          RELEASE_SHA,
      );
      break;
    } catch (error) {
      if (attempt >= Number(process.env.PUBLICATION_RETRIES || 0)) throw error;
      console.warn(error.message);
      await sleep(30000);
    }
  }
}
