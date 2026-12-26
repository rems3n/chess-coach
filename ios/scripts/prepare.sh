#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
npm ci --ignore-scripts --no-audit --no-fund
node scripts/vendor.mjs
npm ci --prefix ios --ignore-scripts --no-audit --no-fund
node ios/scripts/assets.mjs
mkdir -p ios/build
(cd ios && xcodegen generate)
