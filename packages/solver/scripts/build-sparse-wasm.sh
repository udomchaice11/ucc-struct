#!/bin/sh
set -eu
cd "$(dirname "$0")/../wasm"
"${ZIG:-zig}" cc -target wasm32-freestanding -O3 -fno-fast-math -nostdlib -Wl,--no-entry   -Wl,--export=factor -Wl,--export=solve -Wl,--export=__heap_base   -Wl,--strip-all sparse-kernel.c -o sparse-kernel.wasm
"${ZIG:-zig}" cc -target wasm32-wasi -O3 -DNDEBUG -mexec-model=reactor -Wl,--no-entry   -Wl,--export=amd_order -Wl,--export=malloc -Wl,--export=free   -Wl,--strip-all -Iamd amd/*.c -o sparse-amd.wasm
