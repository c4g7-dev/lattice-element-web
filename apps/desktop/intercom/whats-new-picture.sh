#!/usr/bin/env bash
# The picture of a release's notes for "What's new" (apps/web/src/intercom/updater/BundledPicture.ts):
# copies the file of docs/images that the first picture of the version's section of CHANGELOG.md
# names into the web app, with a note of which release and file it is, so that the app shows it
# after an update without loading anything from the network.
#
#   whats-new-picture.sh <repository> <version> <webapp>
#
#   <repository>  the main repository, with CHANGELOG.md and docs/images
#   <version>     the release being built, e.g. 1.12.36-lattice.21
#   <webapp>      the web app being packed: the picture and picture.json go to intercom/whats-new/
#
# The address is read as the app reads it: https, ending in docs/images/<file>. Where there is no
# changelog (a build of the fork on its own), no section for the version, no picture in it or no
# such file, nothing is copied and the dialog shows a band with Lattice's mark instead: this says
# so and succeeds, so the build goes on.
set -euo pipefail

if (($# != 3)); then
    echo "Usage: $0 <repository> <version> <webapp>" >&2
    exit 2
fi
ROOT="$1"
VERSION="$2"
OUT="$3/intercom/whats-new"

say() { echo "What's new picture: $*" >&2; }

rm -rf "$OUT"
if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+-(lattice|intercom)\.[0-9]+$ ]]; then
    say "no version to look up (INTERCOM_VERSION), none bundled"
    exit 0
fi
if [[ ! -f "$ROOT/CHANGELOG.md" ]]; then
    say "no $ROOT/CHANGELOG.md, none bundled"
    exit 0
fi

# The version's section, as tools/release.sh takes it for the release's notes, and the address of
# its first picture outside code blocks
URL="$(awk -v v="$VERSION" '
    /^## / { if (found) exit; if ($2 == v) { found = 1; next } }
    !found { next }
    /^[ \t]*(```|~~~)/ { fence = !fence; next }
    !fence && match($0, /!\[[^]]*\]\([ \t]*<?[^ \t)>]+/) {
        url = substr($0, RSTART, RLENGTH)
        sub(/^!\[[^]]*\]\([ \t]*<?/, "", url)
        print url
        exit
    }
' "$ROOT/CHANGELOG.md")"
if [[ -z "$URL" ]]; then
    say "no picture in the notes of $VERSION, none bundled"
    exit 0
fi

shopt -s nocasematch
if [[ ! "$URL" =~ ^https://[^?#]*/docs/images/([A-Za-z0-9][A-Za-z0-9._-]*\.(png|jpg|jpeg|webp|gif))([?#].*)?$ ]]; then
    say "the first picture of $VERSION ($URL) is not one of docs/images, none bundled"
    exit 0
fi
shopt -u nocasematch
FILE="${BASH_REMATCH[1]}"
if [[ ! -f "$ROOT/docs/images/$FILE" ]]; then
    say "$ROOT/docs/images/$FILE is not there, none bundled"
    exit 0
fi

mkdir -p "$OUT"
cp "$ROOT/docs/images/$FILE" "$OUT/$FILE"
printf '{"version":"%s","file":"%s"}\n' "$VERSION" "$FILE" >"$OUT/picture.json"
say "docs/images/$FILE for $VERSION"
