#!/usr/bin/env bash
# Build the Android app.
#
#   ./scripts/build-android.sh            # release .aab (Play Console upload)
#   ./scripts/build-android.sh apk        # release .apk (sideload/testing)
#   ./scripts/build-android.sh debug      # debug .apk
#
# Signing is optional: drop android/keystore.properties in place (see
# android/keystore.properties.example) and the release build is signed.
# Without it Gradle still produces an unsigned artefact.
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
TARGET="${1:-bundle}"

# --- toolchain -------------------------------------------------------------
# .env sets ANDROID_HOME, JAVA_HOME and PATH (see .env.example).
if [ -f .env ]; then
  set -a; . ./.env; set +a
fi

if command -v fnm >/dev/null 2>&1; then
  eval "$(fnm env)"
  fnm use 22 >/dev/null 2>&1 || true
fi

# Gradle 9.6 / AGP 9.5 do not support JDK 25+; prefer an installed JDK 21.
if [ -z "${JAVA_HOME:-}" ] || ! "$JAVA_HOME/bin/java" -version 2>&1 | grep -qE '"(17|21)'; then
  for candidate in /usr/lib/jvm/java-21-openjdk /usr/lib/jvm/java-17-openjdk; do
    if [ -x "$candidate/bin/java" ]; then
      export JAVA_HOME="$candidate"
      break
    fi
  done
fi
echo "JAVA_HOME=${JAVA_HOME:-<system default>}"
"${JAVA_HOME:-/usr}/bin/java" -version 2>&1 | head -1

if [ -z "${ANDROID_HOME:-}" ] && [ -z "${ANDROID_SDK_ROOT:-}" ]; then
  echo "ANDROID_HOME / ANDROID_SDK_ROOT is not set." >&2
  exit 1
fi

# --- ADX checkout ----------------------------------------------------------
# ADX is built from a source checkout shared with Kladde (android/settings.gradle).
# Debug builds take it as it is, half-edited files included. A release must
# be rebuildable, so its ADX has to be committed and on origin/main.
ADX_DIR="${ADX_DIR:-../android-apx}"
case "$ADX_DIR" in /*) ;; *) ADX_DIR="$ROOT/$ADX_DIR" ;; esac
if [ ! -d "$ADX_DIR/.git" ]; then
  echo "ADX checkout not found at $ADX_DIR — set ADX_DIR (see .env.example)." >&2
  exit 1
fi
ADX_COMMIT="$(git -C "$ADX_DIR" rev-parse --short HEAD)"
if [ "$TARGET" != "debug" ]; then
  if [ -n "$(git -C "$ADX_DIR" status --porcelain --untracked-files=no)" ]; then
    echo "ADX at $ADX_DIR has uncommitted changes — commit them before a release build." >&2
    git -C "$ADX_DIR" status --short --untracked-files=no >&2
    exit 1
  fi
  git -C "$ADX_DIR" fetch --quiet origin main
  if ! git -C "$ADX_DIR" merge-base --is-ancestor HEAD origin/main; then
    echo "ADX commit $ADX_COMMIT is not on origin/main — push it before a release build." >&2
    exit 1
  fi
fi
echo "ADX ${ADX_COMMIT} from ${ADX_DIR}"

VERSION="$(node -p "require('./package.json').version")"
VERSION_CODE="$(node -p "require('./package.json').androidVersionCode")"
echo "Building Steppi's Beer Counter ${VERSION} (versionCode ${VERSION_CODE})"

# --- web build -------------------------------------------------------------
echo
echo "==> Building web assets"
# No outside donation link in the app: Play's payments policy counts it as
# steering around Play Billing, which the app uses for tips instead. Blanking
# it here (the environment beats .env in Vite) keeps it out of the bundle
# entirely, not merely hidden at runtime.
VITE_TIP_URL= yarn build

# .env may override the application id (see ANDROID_APP_ID).
yarn node scripts/sync-app-id.mjs

echo
echo "==> Syncing into the native project"
yarn cap sync android

# Launcher icons are derived from the SVG master, and `cap sync` does not
# touch them — regenerate so an icon change always reaches the APK.
yarn node scripts/gen-assets.mjs >/dev/null

# --- native build ----------------------------------------------------------
echo
case "$TARGET" in
  bundle) GRADLE_TASK="bundleRelease" ;;
  apk)    GRADLE_TASK="assembleRelease" ;;
  debug)  GRADLE_TASK="assembleDebug" ;;
  *)
    echo "Unknown target \"$TARGET\" — use bundle, apk or debug." >&2
    exit 1
    ;;
esac

echo "==> Gradle :app:${GRADLE_TASK}"
BUILD_STAMP="$(mktemp)"
trap 'rm -f "$BUILD_STAMP"' EXIT
(cd android && ./gradlew --no-daemon "app:${GRADLE_TASK}")

# --- collect ---------------------------------------------------------------
# Only collect what THIS target just built. bundleRelease does not rebuild
# APKs, so an APK from an earlier version would otherwise be copied out and
# reported as if it were part of this build.
mkdir -p "$ROOT/build-output"
case "$TARGET" in
  bundle) find "$ROOT/build-output" -maxdepth 1 -name '*.apk' -delete ;;
  apk|debug) find "$ROOT/build-output" -maxdepth 1 -name '*.aab' -delete ;;
esac
shopt -s nullglob
for artefact in \
  android/app/build/outputs/bundle/release/*.aab \
  android/app/build/outputs/apk/release/*.apk \
  android/app/build/outputs/apk/debug/*.apk
do
  # AGP 9 has no per-variant outputFileName any more, so the artefacts are
  # named here: beer-counter-<variant>-<version>.apk, beer-counter-<version>.aab.
  case "$artefact" in
    *.aab)          dest="$ROOT/build-output/beer-counter-${VERSION}.aab" ;;
    */release/*.apk) dest="$ROOT/build-output/beer-counter-release-${VERSION}.apk" ;;
    */debug/*.apk)   dest="$ROOT/build-output/beer-counter-debug-${VERSION}.apk" ;;
  esac
  cp "$artefact" "$dest"
  echo "  → ${dest#"$ROOT"/}  ($(du -h "$dest" | cut -f1))"
  # Which ADX went into it, so a release can be rebuilt — only for what this
  # run built, not for an older artefact Gradle left in place.
  if [ "$artefact" -nt "$BUILD_STAMP" ]; then
    git -C "$ADX_DIR" rev-parse HEAD > "${dest%.*}.adx-commit"
  fi
done

# --- verify signing --------------------------------------------------------
# Play rejects an unsigned upload, and an unsigned build otherwise fails only
# at the end of a long manual upload.
if [ "$TARGET" != "debug" ]; then
  if [ -f "$ROOT/android/keystore.properties" ]; then
    for artefact in "$ROOT/build-output/beer-counter-${VERSION}.aab"; do
      [ -f "$artefact" ] || continue
      if unzip -l "$artefact" | grep -qiE 'META-INF/.*\.(RSA|DSA|EC)'; then
        echo "  signed: $(basename "$artefact")"
      else
        echo "  ERROR: $(basename "$artefact") is NOT signed." >&2
        exit 1
      fi
    done

    APK="$ROOT/build-output/beer-counter-release-${VERSION}.apk"
    if [ -f "$APK" ] && command -v apksigner >/dev/null 2>&1; then
      if apksigner verify "$APK" >/dev/null 2>&1; then
        echo "  signed: $(basename "$APK")"
      else
        echo "  ERROR: $(basename "$APK") is NOT signed." >&2
        exit 1
      fi
    fi
  else
    echo
    echo "  NOTE: android/keystore.properties is absent — artefacts are UNSIGNED"
    echo "        and Play Console will reject them. See the .example file."
  fi
fi

echo
echo "Done. Release notes for Play Console:"
echo "  yarn release-notes"
