#!/usr/bin/env bash
set -euo pipefail
script="$PWD/scripts/stage-website.sh"
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
cp -R website "$temp/"
cp package.json "$temp/"
cd "$temp"
git init -q
git config user.name "Website test"
git config user.email "test@example.invalid"
echo "release" > website/index.html
echo "private" > website/extra.txt
git add website package.json
git commit -qm "Release"
export RELEASE_TAG=v1.0.0
git tag "$RELEASE_TAG"
export RELEASE_SHA
RELEASE_SHA=$(git rev-parse HEAD)
echo "newer work" > website/index.html
git commit -qam "Later change"

bash "$script" staged
test "$(cat staged/website/index.html)" = release
test ! -e staged/website/extra.txt
test ! -e staged/website/package.json
if RELEASE_SHA=$(git rev-parse HEAD) bash "$script" wrong; then exit 1; fi
if RELEASE_TAG=main bash "$script" branch; then exit 1; fi
echo '{}' > website/firebase.json
if bash "$script" changed; then exit 1; fi
echo "Verified release files, tag, commit and Hosting configuration."
