#!/bin/sh
# Analyse a Windows exe with Ghidra headless and export it as text.
#
#   tools/ghidra/run_headless.sh analyze <exe> <out dir>   import, auto-analyse, apply RTTI + hand names, export
#   tools/ghidra/run_headless.sh export  <exe> <out dir>   re-export an analysed project (no re-analysis)
#   tools/ghidra/run_headless.sh script  <exe> <out dir> <Script.java> [args...]   run one script on the project
#
# The Ghidra project lives in <out dir>/project, the export in <out dir>/export.
# Environment: GHIDRA_HOME (default ~/tools/ghidra_12.2_PUBLIC),
# JAVA_HOME (default: first JDK found in ~/tools/jdk-25*, Homebrew openjdk@25,
# Homebrew openjdk), DECOMP_TIMEOUT (default 60 s),
# GHIDRA_HEADLESS_MAXMEM (default 6G), NAMES_TSV (hand names applied by
# analyze; default names/<exe file name>.tsv, which holds 4.1.0 addresses: the
# 4.1.5 Chinese exe is also called cm0304.exe, so pass
# NAMES_TSV=tools/ghidra/names/cm0304-4.1.5-chs.tsv for it).
set -eu
mode=$1; exe=$2; out=$3; shift 3
here=$(cd "$(dirname "$0")" && pwd)
: "${GHIDRA_HOME:=$HOME/tools/ghidra_12.2_PUBLIC}"
# Ghidra 12.x needs JDK 25+ (Ghidra/application.properties: application.java.min).
if [ -z "${JAVA_HOME:-}" ]; then
    for j in "$HOME"/tools/jdk-25*/Contents/Home /opt/homebrew/opt/openjdk@25/libexec/openjdk.jdk/Contents/Home \
             /opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home; do
        [ -x "$j/bin/javac" ] && JAVA_HOME=$j && break
    done
fi
: "${DECOMP_TIMEOUT:=60}"
: "${GHIDRA_HEADLESS_MAXMEM:=6G}"
# launch.sh tries `java` on PATH before JAVA_HOME, and /usr/bin/java on macOS is
# a stub that fails without a system JDK, so put ours first.
PATH="$JAVA_HOME/bin:$PATH"
export JAVA_HOME GHIDRA_HEADLESS_MAXMEM PATH
name=$(basename "$exe")
mkdir -p "$out/project" "$out/export"
log="$out/ghidra-$mode.log"
headless="$GHIDRA_HOME/support/analyzeHeadless"

case $mode in
analyze)
    # RTTI class names come from msvc_rtti.py (Ghidra's own RTTI analyzer
    # misses MSVC 7.1 vftables); hand-confirmed names from names/<exe file name>.tsv go next;
    # CmDebugNames then names functions after the "CLASS::method()" messages
    # they print.
    python3 -I "$here/msvc_rtti.py" "$exe" "$out/rtti"
    set -- -postScript CmApplyNames.java "$out/rtti/names.tsv"
    : "${NAMES_TSV:=$here/names/$name.tsv}"
    if [ -f "$NAMES_TSV" ]; then
        set -- "$@" -postScript CmApplyNames.java "$(cd "$(dirname "$NAMES_TSV")" && pwd)/$(basename "$NAMES_TSV")"
    fi
    "$headless" "$out/project" cm -import "$exe" -overwrite \
        -scriptPath "$here" "$@" \
        -postScript CmDebugNames.java "$out/rtti" \
        -postScript CmExport.java "$out/export" "$DECOMP_TIMEOUT" \
        -log "$log" ;;
export)
    "$headless" "$out/project" cm -process "$name" -noanalysis \
        -scriptPath "$here" \
        -postScript CmExport.java "$out/export" "$DECOMP_TIMEOUT" "$@" \
        -log "$log" ;;
script)
    script=$1; shift
    "$headless" "$out/project" cm -process "$name" -noanalysis \
        -scriptPath "$here" -postScript "$script" "$@" \
        -log "$log" ;;
*) echo "unknown mode $mode" >&2; exit 2 ;;
esac
