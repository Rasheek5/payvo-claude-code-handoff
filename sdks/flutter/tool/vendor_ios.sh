#!/bin/sh
# Copies the Payvo iOS SDK's sources into the plugin (ios/Classes/PayvoCheckoutSDK) before
# `flutter pub publish` or a local build. One source of truth (sdks/ios); the copy is never committed.
set -eu
here="$(cd "$(dirname "$0")/.." && pwd)"
rm -rf "$here/ios/Classes/PayvoCheckoutSDK"
cp -R "$here/../ios/Sources/PayvoCheckout" "$here/ios/Classes/PayvoCheckoutSDK"
echo "Vendored the Payvo iOS SDK into ios/Classes/PayvoCheckoutSDK."
