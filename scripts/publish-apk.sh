#!/usr/bin/env bash
# Run from the Luma Studio checkout after a successful push to origin/main.
set -euo pipefail
repo=ikkicuteee/LumaStudio
base=https://github.com/$repo
die() { echo "Luma release: $*" >&2; exit 1; }
mode=${1:---publish}
[[ $mode == --publish || $mode == --check ]] || die "Use --publish or --check."
cd "$(git rev-parse --show-toplevel)"
[[ $(git symbolic-ref --short HEAD) == main ]] || die "Expected main."
[[ $(git remote get-url --push origin) == "$base.git" ]] || die "Wrong origin."
sha=$(git rev-parse HEAD)
gradle=$(git show "$sha:app/build.gradle")
version=$(sed -nE "s/^[[:space:]]*versionName '([0-9]+[.][0-9]+[.][0-9]+)'.*/\1/p" <<< "$gradle")
code=$(sed -nE 's/^[[:space:]]*versionCode ([0-9]+).*/\1/p' <<< "$gradle")
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && $code =~ ^[0-9]+$ ]] || die "Check versionName and versionCode."
tag=v$version
file=LumaStudio-$version-debug.apk
# The first published APK used a shortened filename.
if [[ $tag == v0.6.0 ]]; then file=LumaStudio-0.6-debug.apk; fi
url=$base/releases/download/$tag/$file
link="[Download the Android APK ($tag, debug build)]($url)"
readme_pattern='^\[Download the Android APK [^]]*\]\([^)]*\)'
remote_match() {
  [[ $(gh api "repos/$repo/commits/main" --jq .sha) == "$sha" ]] || die "Remote main differs from the build commit."
}
readme_clean() {
  git diff --quiet "$sha" -- README.md || die "README has local edits. Commit them first."
  git diff --cached --quiet "$sha" -- README.md || die "README has staged edits."
}
if [[ $mode == --publish ]]; then
  remote_match
  latest=$(gh release view -R "$repo" --json tagName --jq .tagName)
  if [[ $latest == "$tag" ]] && git show HEAD:README.md | grep -F "$link" >/dev/null; then
    echo "Luma release $tag is current."
    exit 0
  fi
  [[ $(printf '%s\n' "$latest" "$tag" | sort -V | tail -1) == "$tag" ]] || die "Refusing to roll back Latest."
fi
readme_clean
[[ $(grep -Ec "$readme_pattern" README.md) == 1 ]] || die "Expected one APK link in README.md."
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
sed -E "s|$readme_pattern|$link|" README.md > "$tmp/README.md"
grep -F "$link" "$tmp/README.md" >/dev/null || die "Could not prepare the download link."

# Build a snapshot so other staged or untracked work cannot enter the APK.
if [[ $mode == --check || $latest != "$tag" ]]; then
  export JAVA_HOME=$(git config --get luma.javaHome || echo "${JAVA_HOME:-}")
  export ANDROID_HOME=$(git config --get luma.androidHome || echo "${ANDROID_HOME:-}")
  if command -v cygpath >/dev/null; then
    JAVA_HOME=$(cygpath -u "$JAVA_HOME")
    ANDROID_HOME=$(cygpath -u "$ANDROID_HOME")
  fi
  tools="$ANDROID_HOME/build-tools/36.1.0"
  mkdir "$tmp/source"
  git archive "$sha" | tar -xf - -C "$tmp/source"
  (cd "$tmp/source" && sh gradlew --quiet assembleDebug)
  cp "$tmp/source/app/build/outputs/apk/debug/app-debug.apk" "$tmp/$file"
  apk="$tmp/$file"
  info=$("$tools/aapt" dump badging "$apk")
  [[ $info == "package: name='studio.luma' versionCode='$code' versionName='$version'"* ]] || die "Incorrect APK package or version."
  cert=$("$JAVA_HOME/bin/java" -jar "$tools/lib/apksigner.jar" verify --print-certs "$apk")
  # Public certificate fingerprint of the installed v0.6.0 build. No key material.
  grep -Fi 'certificate SHA-256 digest: 3fdc055ede44598c5b92f07214c538ef2557fa7997fa2d59f99bb8a229c6456c' <<< "$cert" >/dev/null || die "Signing certificate changed."
  digest=$(sha256sum "$apk" | cut -d' ' -f1)
  echo "Verified $file ($code), SHA-256 $digest"
  if [[ $mode == --check ]]; then
    echo "$link"
    exit 0
  fi
  remote_match
  readme_clean
  gh release create "$tag" "$apk" -R "$repo" --target "$sha" --latest \
    --title "Luma Studio $tag" --notes "Android 10 or newer. Debug build. SHA-256: $digest"
fi

# If publishing succeeded but README synchronization was interrupted, retry
# just that step. Never overwrite an existing release or move a tag.
asset=$(gh release view "$tag" -R "$repo" --json assets --jq ".assets[] | select(.name == \"$file\" and .state == \"uploaded\") | .digest")
[[ $asset =~ ^sha256:[0-9a-f]{64}$ ]] || die "Release asset or digest missing."
if [[ -n ${digest:-} && $asset != "sha256:$digest" ]]; then die "Release checksum mismatch."; fi
remote_match
readme_clean
[[ $(git rev-parse HEAD) == "$sha" ]] || die "Local branch changed."
cp "$tmp/README.md" README.md
LUMA_LINK_COMMIT=1 git commit --only -m "Link Luma Studio $tag APK" -- README.md
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin refs/heads/main:refs/heads/main
sha=$(git rev-parse HEAD)
remote_match
echo "Published $url"
