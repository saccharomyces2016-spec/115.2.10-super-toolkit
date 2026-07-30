#!/bin/zsh
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
exec "$DIR/scripts/launch_super_toolkit.sh" "$@"
