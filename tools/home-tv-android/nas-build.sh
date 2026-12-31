#!/bin/sh
# Builds the Home TV Android TV app on the NAS. Run by the "home-tv-build" app (a Java container), which fetches this
# file from the repo and runs it once, then stops.
#
#   /data  the builder's own folder: build tools (downloaded once), the signing key, the log
#   /out   the folder Home TV serves the finished app from (http://<nas>:8412/app)
#
# Everything it downloads comes from the makers: Gradle from gradle.org, the Android build tools and libraries from
# Google, the app's code from the repo. The signing key is made here on the first run and never leaves /data.
set -u
D=/data
OUT=/out
LOG="$D/build.log"
BRANCH="${BRANCH:-home-tv-stage1}"
REPO="${REPO:-mhale76/nuvio-art}"
GRADLE_V=8.9
mkdir -p "$D" "$OUT"
exec > "$LOG" 2>&1

stamp() { date '+%Y-%m-%d %H:%M:%S'; }
finish() {   # $1 ok|failed, $2 message
  printf '{"ok":%s,"at":"%s","build":%s,"message":"%s"}\n' "$([ "$1" = ok ] && echo true || echo false)" "$(stamp)" "${N:-0}" "$2" > "$D/status.json"
  echo "== $(stamp) $1: $2"
  # Leave the outcome and the end of the log where Home TV can show them (/api/app), so a failed build can be read
  # without signing in to the NAS. Nothing secret is printed in the log: the key's password is never echoed.
  cp "$D/status.json" "$OUT/build-status.json" 2> /dev/null
  grep -n -E "error:|FAILED|What went wrong|Could not|warning: \[|wrong:" "$LOG" 2> /dev/null | head -n 60 > "$OUT/build-last.txt"
  echo "---- end of the log ----" >> "$OUT/build-last.txt"
  tail -n 120 "$LOG" >> "$OUT/build-last.txt" 2> /dev/null
  chmod 644 "$OUT/build-status.json" "$OUT/build-last.txt" 2> /dev/null
  [ "$1" = ok ] && exit 0 || exit 1
}
get() {      # get <url> <file>
  if command -v curl > /dev/null 2>&1; then curl -fsSL --retry 3 "$1" -o "$2"; else wget -q -O "$2" "$1"; fi
}

# Which app to build: the file TARGET beside this one says "shell" (the thin Home TV app, below) or "base"
# (TVphile's code under our name, built by tools/home-tv-base/nas-build-base.sh, which then takes over).
TARGET=shell
if get "https://raw.githubusercontent.com/$REPO/$BRANCH/tools/home-tv-android/TARGET" /tmp/target 2> /dev/null; then
  TARGET=$(tr -d ' \r\n' < /tmp/target)
fi
if [ "$TARGET" = base ]; then
  echo "== $(stamp) TARGET says base: handing over to nas-build-base.sh"
  get "https://raw.githubusercontent.com/$REPO/$BRANCH/tools/home-tv-base/nas-build-base.sh" /tmp/nas-build-base.sh || finish failed "the base build script could not be downloaded"
  exec sh /tmp/nas-build-base.sh
fi

echo "== $(stamp) Home TV Android build, branch $BRANCH"
printf '{"ok":null,"at":"%s","message":"building"}\n' "$(stamp)" > "$D/status.json"
java -version 2>&1 | head -1

# 1. Gradle, once
G="$D/gradle-$GRADLE_V"
if [ ! -x "$G/bin/gradle" ]; then
  echo "== $(stamp) fetching Gradle $GRADLE_V"
  get "https://services.gradle.org/distributions/gradle-$GRADLE_V-bin.zip" "$D/gradle.zip" || finish failed "Gradle could not be downloaded"
  (cd "$D" && jar xf gradle.zip) || finish failed "Gradle could not be unpacked"
  chmod +x "$G/bin/gradle"
  rm -f "$D/gradle.zip"
fi

# 2. Android SDK folder. The build fetches the platform and build tools it needs from Google into this folder,
#    which it only does when the SDK licence has been accepted (Mark's yes, 30 Dec 2026).
export ANDROID_HOME="$D/sdk"
export ANDROID_USER_HOME="$D/android-home"
export GRADLE_USER_HOME="$D/gradle-home"
mkdir -p "$ANDROID_HOME/licenses" "$ANDROID_USER_HOME" "$GRADLE_USER_HOME"
printf '\n8933bad161af4178b1185d1a37fbf41ea5269c55\n\nd56f5187479451eabf01fb78af6dfcb131a6481e\n\n24333f8a63b6825ea9c5514f83c2829b004d1fee\n' > "$ANDROID_HOME/licenses/android-sdk-license"

# 3. The app's code, fresh each time
SRC=/tmp/src
rm -rf "$SRC"; mkdir -p "$SRC"
echo "== $(stamp) fetching the code"
get "https://codeload.github.com/$REPO/tar.gz/refs/heads/$BRANCH" /tmp/src.tgz || finish failed "the code could not be downloaded"
tar xzf /tmp/src.tgz -C "$SRC" --strip-components=1 --wildcards '*/tools/home-tv-android/*' || finish failed "the code could not be unpacked"
APP="$SRC/tools/home-tv-android"
[ -f "$APP/settings.gradle" ] || finish failed "the app folder is not in the code"

# 4. The signing key, made once and kept here
mkdir -p "$D/signing"; chmod 700 "$D/signing"
KEY="$D/signing/hometv.jks"
PASSFILE="$D/signing/pass"
if [ ! -f "$KEY" ]; then
  echo "== $(stamp) making the signing key (first run)"
  head -c 30 /dev/urandom | base64 | tr -d '\n/+=' > "$PASSFILE"
  chmod 600 "$PASSFILE"
  KEY_PASS="$(cat "$PASSFILE")"; export KEY_PASS
  keytool -genkeypair -keystore "$KEY" -storetype PKCS12 -storepass:env KEY_PASS -alias hometv \
    -keyalg RSA -keysize 3072 -validity 10950 -dname "CN=Home TV" || finish failed "the signing key could not be made"
  chmod 600 "$KEY"
fi
KEY_PASS="$(cat "$PASSFILE")"; export KEY_PASS
export HOMETV_KEYSTORE="$KEY"

# 5. Build number: one higher each time, so a new build installs over the old one
N=$(( $(cat "$D/build-number" 2> /dev/null || echo 0) + 1 ))

# 6. Build
echo "== $(stamp) building 0.1.$N"
cd "$APP" || finish failed "no app folder"
nice -n 10 "$G/bin/gradle" --no-daemon --console=plain assembleRelease -PverCode="$N" || finish failed "the build failed, see build.log"
APK="$APP/app/build/outputs/apk/release/app-release.apk"
[ -f "$APK" ] || finish failed "the build made no app file"

# 7. Check the signature, then hand over
SIGNER=$(ls -d "$ANDROID_HOME"/build-tools/*/apksigner 2> /dev/null | sort | tail -1)
if [ -n "$SIGNER" ]; then
  "$SIGNER" verify --print-certs "$APK" | head -2 || finish failed "the signature did not verify"
fi
SUM=$(sha256sum "$APK" | cut -d' ' -f1)
SIZE=$(wc -c < "$APK" | tr -d ' ')
cp "$APK" "$OUT/home-tv.apk.new" && mv "$OUT/home-tv.apk.new" "$OUT/home-tv.apk" || finish failed "the app file could not be written to Home TV's folder"
printf '{"version":"0.1.%s","build":%s,"at":"%s","size":%s,"sha256":"%s"}\n' "$N" "$N" "$(stamp)" "$SIZE" "$SUM" > "$OUT/version.json"
chmod 644 "$OUT/home-tv.apk" "$OUT/version.json"
echo "$N" > "$D/build-number"
finish ok "0.1.$N built, $SIZE bytes"
