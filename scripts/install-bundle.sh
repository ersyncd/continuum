#!/bin/sh
set -eu

bundle_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
if [ "$#" -eq 0 ]; then
    set -- install
fi
if [ "$1" = install ]; then
    shift
    exec python3 "$bundle_dir/scripts/install.py" install --binary "$bundle_dir/bin/continuum" "$@"
fi
exec python3 "$bundle_dir/scripts/install.py" "$@"
