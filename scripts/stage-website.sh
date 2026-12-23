#!/usr/bin/env bash
set -euo pipefail

# Read only the public files. Do not run code from the tag.
[[ "$RELEASE_TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Invalid release tag" >&2; exit 1; }
[[ "$RELEASE_SHA" =~ ^[a-f0-9]{40}$ ]] || { echo "Invalid release commit" >&2; exit 1; }
test "$(git rev-parse "refs/tags/$RELEASE_TAG^{commit}")" = "$RELEASE_SHA"
mkdir "$1"
git show "$RELEASE_SHA:package.json" > "$1/package.json"
mkdir "$1/website"
for file in favicon.png index.html local.css robots.txt script.js sitemap.xml social-preview.jpg styles.css; do
  git show "$RELEASE_SHA:website/$file" > "$1/website/$file"
done
git show "$RELEASE_SHA:website/firebase.json" | cmp - website/firebase.json
cp website/firebase.json "$1/website/firebase.json"
node --input-type=module - "$1/website/firebase.json" <<'NODE'
import fs from "node:fs";
const {hosting} = JSON.parse(fs.readFileSync(process.argv[2]));
if (hosting.site !== "clone-andrestobelem-prod" || hosting.public !== "." ||
    hosting.predeploy || hosting.postdeploy) throw new Error("Unexpected hosting configuration");
NODE
