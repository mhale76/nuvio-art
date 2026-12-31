#!/bin/sh
# Builds "Home TV base" on the NAS: TVphile's own code (GPL-3.0, github.com/Amitk2108/tiviate) at the commit named in
# tools/home-tv-base/UPSTREAM, under our own package name, label and signing key. Run by the "home-tv-build" app when
# tools/home-tv-android/TARGET says "base" (nas-build.sh hands over to this file).
#
#   /data  the builder's own folder: build tools (downloaded once), the signing key, the log, the work folder
#   /out   the folder Home TV serves the finished app from (http://<nas>:8412/app2)
#
# What is changed in their code before the build:
#   - Home TV's own part: the files under tools/home-tv-base/overlay are copied in (the Discover screen), and the
#     edits in tools/home-tv-base/edits are made to their files (the menu entries, where Back goes, no problem
#     reports to TVphile's developer). Apply.java makes the edits and stops the build if one no longer fits
#   - the package name (so it installs beside the real TVphile and beside our thin app) and the label
#   - the version number (theirs times 1000 plus our build number, so each build installs over the last)
#   - how much memory the build may use (the builder has 4 GB) and no parallel work
#   - signed with the key kept in /data/signing; built with their own -Pfdroid switch, which leaves out the
#     self-update check and the install permission
# Everything it downloads comes from the makers: Gradle from gradle.org, the Android build tools and libraries from
# Google and Maven Central, TVphile's code from GitHub.
set -u
D=/data
OUT=/out
LOG="$D/build-base.log"
BRANCH="${BRANCH:-home-tv-stage1}"
REPO="${REPO:-mhale76/nuvio-art}"
UP_REPO=Amitk2108/tiviate
GRADLE_V=8.14.3
APP_ID=com.mhale.hometv.tv
LABEL="Home TV base"
mkdir -p "$D" "$OUT"
exec > "$LOG" 2>&1

stamp() { date '+%Y-%m-%d %H:%M:%S'; }
WATCH=""
finish() {   # $1 ok|failed, $2 message
  [ -n "$WATCH" ] && kill "$WATCH" 2> /dev/null
  printf '{"ok":%s,"at":"%s","build":%s,"message":"%s"}\n' "$([ "$1" = ok ] && echo true || echo false)" "$(stamp)" "${N:-0}" "$2" > "$OUT/build-status-base.json"
  echo "== $(stamp) $1: $2"
  # The outcome and the end of the log, where Home TV can show them (/api/app2?log=1). Nothing secret is printed:
  # the key's password is only ever written to a file inside the work folder, which is removed below.
  grep -n -E "EDIT FAILED|error:|^e: |FAILED|What went wrong|Could not|OutOfMemory|daemon disappeared|wrong:" "$LOG" 2> /dev/null | head -n 60 > "$OUT/build-last-base.txt"
  echo "---- end of the log ----" >> "$OUT/build-last-base.txt"
  tail -n 120 "$LOG" >> "$OUT/build-last-base.txt" 2> /dev/null
  chmod 644 "$OUT/build-status-base.json" "$OUT/build-last-base.txt" 2> /dev/null
  rm -f "$W/keystore.properties" 2> /dev/null
  [ "$1" = ok ] && exit 0 || exit 1
}
get() {      # get <url> <file>
  if command -v curl > /dev/null 2>&1; then curl -fsSL --retry 3 "$1" -o "$2"; else wget -q -O "$2" "$1"; fi
}
must() {     # must <pattern> <file> <what>: the change we made is really there
  grep -q -- "$1" "$2" || finish failed "could not set $3: their file has changed"
}

W="$D/work-base"
echo "== $(stamp) Home TV base build, branch $BRANCH"
printf '{"ok":null,"at":"%s","message":"building"}\n' "$(stamp)" > "$OUT/build-status-base.json"
chmod 644 "$OUT/build-status-base.json" 2> /dev/null
java -version 2>&1 | head -1
# While it builds, the last lines of the log are copied to Home TV's folder every 20 seconds, so progress can be
# read at /api/app2?log=1 without signing in to the NAS.
( while :; do sleep 20; tail -n 30 "$LOG" > "$OUT/build-last-base.tmp" 2> /dev/null && mv "$OUT/build-last-base.tmp" "$OUT/build-last-base.txt" && chmod 644 "$OUT/build-last-base.txt"; done ) &
WATCH=$!

# 1. Which TVphile to build
get "https://raw.githubusercontent.com/$REPO/$BRANCH/tools/home-tv-base/UPSTREAM" /tmp/upstream || finish failed "the UPSTREAM note could not be read"
COMMIT=$(sed -n 's/^commit=\([0-9a-f]\{40\}\)[[:space:]]*$/\1/p' /tmp/upstream | head -1)
UP_VER=$(sed -n 's/^version=\([0-9][0-9.]*\)[[:space:]]*$/\1/p' /tmp/upstream | head -1)
[ -n "$COMMIT" ] && [ -n "$UP_VER" ] || finish failed "the UPSTREAM note names no commit or version"
echo "== TVphile $UP_VER at $COMMIT"

# 2. Gradle, once
G="$D/gradle-$GRADLE_V"
if [ ! -x "$G/bin/gradle" ]; then
  echo "== $(stamp) fetching Gradle $GRADLE_V"
  get "https://services.gradle.org/distributions/gradle-$GRADLE_V-bin.zip" "$D/gradle-base.zip" || finish failed "Gradle could not be downloaded"
  (cd "$D" && jar xf gradle-base.zip) || finish failed "Gradle could not be unpacked"
  chmod +x "$G/bin/gradle"
  rm -f "$D/gradle-base.zip"
fi

# 3. Android SDK folder, shared with the thin app's build. The build fetches the platform and build tools it needs
#    from Google into it, which it only does when the SDK licence has been accepted (Mark's yes, 30 Dec 2026).
export ANDROID_HOME="$D/sdk"
export ANDROID_USER_HOME="$D/android-home"
export GRADLE_USER_HOME="$D/gradle-home"
mkdir -p "$ANDROID_HOME/licenses" "$ANDROID_USER_HOME" "$GRADLE_USER_HOME"
printf '\n8933bad161af4178b1185d1a37fbf41ea5269c55\n\nd56f5187479451eabf01fb78af6dfcb131a6481e\n\n24333f8a63b6825ea9c5514f83c2829b004d1fee\n' > "$ANDROID_HOME/licenses/android-sdk-license"

# 4. Their code, fresh each time, at exactly that commit
rm -rf "$W"; mkdir -p "$W"
echo "== $(stamp) fetching TVphile's code"
get "https://codeload.github.com/$UP_REPO/tar.gz/$COMMIT" /tmp/base.tgz || finish failed "TVphile's code could not be downloaded"
echo "code archive sha256 $(sha256sum /tmp/base.tgz | cut -d' ' -f1)"
tar xzf /tmp/base.tgz -C "$W" --strip-components=1 || finish failed "TVphile's code could not be unpacked"
rm -f /tmp/base.tgz
B="$W/app/build.gradle.kts"
[ -f "$B" ] && [ -f "$W/settings.gradle.kts" ] || finish failed "the code is not laid out as expected"

# 5. Build number: one higher each time
N=$(( $(cat "$D/base-build-number" 2> /dev/null || echo 0) + 1 ))

# 6. The few changes (see the top of this file). Each one is checked, so a change in their file stops the build
#    with a clear message and never produces an app under the wrong name.
UP_CODE=$(sed -n 's/^[[:space:]]*versionCode = \([0-9][0-9]*\)[[:space:]]*$/\1/p' "$B" | head -1)
[ -n "$UP_CODE" ] || finish failed "their version code was not found"
CODE=$(( UP_CODE * 1000 + N ))
NAME="$UP_VER-home.$N"
sed -i \
  -e "s/else \"app\\.tiviate\"/else \"$APP_ID\"/" \
  -e "s/^\\([[:space:]]*\\)versionCode = [0-9][0-9]*[[:space:]]*\$/\\1versionCode = $CODE/" \
  -e "s/^\\([[:space:]]*\\)versionName = \"[^\"]*\"[[:space:]]*\$/\\1versionName = \"$NAME\"/" \
  -e "s/resValue(\"string\", \"app_name\", \"[^\"]*\")/resValue(\"string\", \"app_name\", \"$LABEL\")/" "$B"
must "else \"$APP_ID\"" "$B" "the package name"
must "versionCode = $CODE" "$B" "the version code"
must "versionName = \"$NAME\"" "$B" "the version name"
must "\"app_name\", \"$LABEL\"" "$B" "the label"

# 6b. Home TV's own part: new files copied in (the Discover screen), and a few edits to their files, listed in
#     tools/home-tv-base/edits. An edit that no longer fits their code stops the build here.
echo "== $(stamp) adding Home TV's own files"
rm -rf /tmp/ours; mkdir -p /tmp/ours
get "https://codeload.github.com/$REPO/tar.gz/refs/heads/$BRANCH" /tmp/ours.tgz || finish failed "our own files could not be downloaded"
tar xzf /tmp/ours.tgz -C /tmp/ours --strip-components=1 --wildcards '*/tools/home-tv-base/*' || finish failed "our own files could not be unpacked"
rm -f /tmp/ours.tgz
O=/tmp/ours/tools/home-tv-base
[ -d "$O/overlay" ] && [ -f "$O/Apply.java" ] && [ -d "$O/edits" ] || finish failed "our own files are not in the code"
cp -R "$O/overlay/." "$W/" || finish failed "our own files could not be copied in"
java "$O/Apply.java" "$O/edits" "$W" || finish failed "an edit to their code did not fit: their code has changed"

P="$W/gradle.properties"
sed -i -e '/^org\.gradle\.jvmargs=/d' -e '/^org\.gradle\.parallel=/d' "$P"
cat >> "$P" <<'EOF'
org.gradle.jvmargs=-Xmx2400m -XX:+UseParallelGC -Dfile.encoding=UTF-8
org.gradle.parallel=false
org.gradle.workers.max=2
kotlin.compiler.execution.strategy=in-process
EOF

# Release builds also run a slow code check ("lint vital") that changes nothing in the app; left out to save memory.
cat > "$W/home-tv-init.gradle" <<'EOF'
allprojects {
    tasks.matching { it.name.startsWith("lintVital") }.configureEach { enabled = false }
}
EOF

# 7. The signing key: the one the thin app uses, made on its first build and kept here
KEY="$D/signing/hometv.jks"
PASSFILE="$D/signing/pass"
[ -f "$KEY" ] && [ -f "$PASSFILE" ] || finish failed "the signing key is not there yet (build the thin app once first)"
( umask 077; printf 'storeFile=%s\nstorePassword=%s\nkeyAlias=hometv\nkeyPassword=%s\n' "$KEY" "$(cat "$PASSFILE")" "$(cat "$PASSFILE")" > "$W/keystore.properties" )

# 8. Build, at the lowest priority so the TVs' streams come first
echo "== $(stamp) building $NAME (code $CODE)"
cd "$W" || finish failed "no work folder"
nice -n 19 "$G/bin/gradle" --no-daemon --console=plain -I "$W/home-tv-init.gradle" :app:assembleRelease -Pfdroid
RC=$?
rm -f "$W/keystore.properties"
if [ "$RC" != 0 ]; then
  if grep -q -E "OutOfMemory|daemon disappeared|Killed" "$LOG"; then finish failed "the build ran out of memory (the builder has 4 GB)"; fi
  finish failed "the build failed, see the log"
fi
APK="$W/app/build/outputs/apk/release/app-release.apk"
[ -f "$APK" ] || finish failed "the build made no app file"

# 9. Check the signature, then hand over
SIGNER=$(ls -d "$ANDROID_HOME"/build-tools/*/apksigner 2> /dev/null | sort | tail -1)
if [ -n "$SIGNER" ]; then
  "$SIGNER" verify --print-certs "$APK" | head -2 || finish failed "the signature did not verify"
fi
SUM=$(sha256sum "$APK" | cut -d' ' -f1)
SIZE=$(wc -c < "$APK" | tr -d ' ')
cp "$APK" "$OUT/home-tv-base.apk.new" && mv "$OUT/home-tv-base.apk.new" "$OUT/home-tv-base.apk" || finish failed "the app file could not be written to Home TV's folder"
printf '{"version":"%s","build":%s,"at":"%s","size":%s,"sha256":"%s","upstream":"TVphile %s %s","package":"%s"}\n' "$NAME" "$N" "$(stamp)" "$SIZE" "$SUM" "$UP_VER" "$COMMIT" "$APP_ID" > "$OUT/version-base.json"
chmod 644 "$OUT/home-tv-base.apk" "$OUT/version-base.json"
echo "$N" > "$D/base-build-number"
rm -rf "$W"
finish ok "$NAME built, $SIZE bytes"
