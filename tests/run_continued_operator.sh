#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
export build
compile_source() {
    g++ -std=c++17 -O0 -ffunction-sections -fdata-sections -Iinclude -I. \
        -Ithird_party/vendor/glad/include -Ithird_party/vendor/imgui-1.90.1 \
        -Ithird_party/debs/glfw-dev/usr/include -Ithird_party/debs/stb/usr/include/stb \
        -I/usr/include/eigen3 -I/usr/include/jsoncpp -I/usr/include/libxml2 \
        -c "$1" -o "$build/$(basename "$1").o"
}
export -f compile_source
{ cat tests/continued_operator_sources.txt; echo tests/continued_operator.cpp; } |
    xargs -n1 -P 4 bash -c 'compile_source "$1"' _
g++ -Wl,--gc-sections "$build"/*.o -o "$build/continued_operator"
"$build/continued_operator"
