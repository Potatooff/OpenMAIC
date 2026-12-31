#!/usr/bin/env bash
# Builds TinyASR's library for live words (see README, "Live words") into
# lib/ next to this script. Needs git and Rust (https://rustup.rs); TinyASR
# itself has no dependencies. Fetches only its source, not its 1.3 GB of models.
#   ./build-tinyasr.sh
set -euo pipefail

REF="${TINYASR_REF:-388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$(mktemp -d)"
trap 'rm -rf "$SRC"' EXIT

command -v cargo >/dev/null || { echo "cargo not found: install Rust from https://rustup.rs" >&2; exit 1; }
git -C "$SRC" init -q
git -C "$SRC" remote add origin https://github.com/dkaraush/tinyasr
git -C "$SRC" fetch -q --depth 1 --filter=blob:none origin "$REF"
git -C "$SRC" sparse-checkout set --no-cone /Cargo.toml /src/ /include/
git -C "$SRC" checkout -q FETCH_HEAD
(cd "$SRC" && cargo rustc --release --features c-api --lib --crate-type cdylib)

mkdir -p "$HERE/lib"
case "$(uname -s)" in
  Darwin) LIB=libtinyasr.dylib ;;
  *) LIB=libtinyasr.so ;;
esac
cp "$SRC/target/release/$LIB" "$HERE/lib/$LIB"
echo "built $HERE/lib/$LIB"
