#!/bin/sh
set -eu
cd "$(dirname "$0")"
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) bin=./bin/tabloom-darwin-arm64 ;;
  Darwin-x86_64) bin=./bin/tabloom-darwin-amd64 ;;
  Linux-x86_64) bin=./bin/tabloom-linux-amd64 ;;
  *) echo 'Unsupported OS or CPU' >&2; exit 1 ;;
esac
case "${1:-}" in
  install|uninstall)
    if [ "$1" = install ]; then chmod u+x "$bin"; fi
    "$bin" "$1" @ID@
    echo "Tabloom $1 OK"
    ;;
  demo) exec "$bin" query demo ;;
  query|call) exec "$bin" "$@" ;;
  *) echo 'Usage: sh tabloom.sh install | demo | query NAME [INPUT] | call NAME | uninstall'; exit 1 ;;
esac
