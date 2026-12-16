#!/bin/bash
# Double-click on macOS to run the verified release from this checkout.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.npm-global/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"
if [[ -z "${JAVA_HOME:-}" && -d /opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home ]]; then
  export JAVA_HOME=/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home
fi
export EAS_CLI_PATH="$(command -v eas)"
node scripts/release-mobile.mjs "$@"
