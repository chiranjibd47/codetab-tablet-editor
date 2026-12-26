#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$ROOT_DIR/app/src/main"
BUILD_DIR="$ROOT_DIR/build"
KEYSTORE_DIR="$ROOT_DIR/../signing"
KEYSTORE="$KEYSTORE_DIR/codetab-debug.keystore"

SDK="/opt/android-sdk"
BUILD_TOOLS="$SDK/build-tools/35.0.0"
PLATFORM="$SDK/platforms/android-35/android.jar"

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/res" "$BUILD_DIR/gen" "$BUILD_DIR/classes" "$BUILD_DIR/dex" "$KEYSTORE_DIR"

echo "1/6 Compiling Android resources with aapt2..."
"$BUILD_TOOLS/aapt2" compile --dir "$APP_DIR/res" -o "$BUILD_DIR/res.zip"

echo "2/6 Linking resources & bundling offline Monaco assets..."
"$BUILD_TOOLS/aapt2" link \
  -o "$BUILD_DIR/unsigned.apk" \
  -I "$PLATFORM" \
  --manifest "$APP_DIR/AndroidManifest.xml" \
  -A "$APP_DIR/assets" \
  --java "$BUILD_DIR/gen" \
  --auto-add-overlay \
  "$BUILD_DIR/res.zip"

echo "3/6 Compiling Java sources..."
javac -source 11 -target 11 -Xlint:-options \
  -cp "$PLATFORM" \
  -d "$BUILD_DIR/classes" \
  "$BUILD_DIR/gen/com/codetab/editor/R.java" \
  "$APP_DIR/java/com/codetab/editor/MainActivity.java"

echo "4/6 Converting bytecode to DEX with d8..."
"$BUILD_TOOLS/d8" \
  --lib "$PLATFORM" \
  --min-api 26 \
  --output "$BUILD_DIR/dex" \
  "$BUILD_DIR/classes/com/codetab/editor/"*.class

echo "5/6 Adding uncompressed classes.dex and aligning APK..."
(
  cd "$BUILD_DIR/dex"
  zip -0 -q -u "$BUILD_DIR/unsigned.apk" classes.dex
)
"$BUILD_TOOLS/zipalign" -f -p 4 "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk"

echo "6/6 Signing APK with persistent debug keystore..."
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -storepass android \
    -alias codetab \
    -keypass android \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=CodeTab,O=TabletEditor,C=IN" >/dev/null 2>&1
fi

OUT_APK="$ROOT_DIR/CodeTab-tablet.apk"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-pass pass:android \
  --key-pass pass:android \
  --out "$OUT_APK" \
  "$BUILD_DIR/aligned.apk"

"$BUILD_TOOLS/zipalign" -c 4 "$OUT_APK"
"$BUILD_TOOLS/apksigner" verify --verbose "$OUT_APK"
ls -lh "$OUT_APK"
