#!/bin/zsh
# w2c_esp.sh SAVE STEPS_DIR STATE PASSES OUT [keep]
# The whole comparison of w2c_esp.js over one recording: SAVE under
# STEPS_DIR (a w2b_chain.js recording), STATE the state it starts from.
# Writes OUT/cmp.txt and OUT/regs.txt; the logs are deleted unless `keep`.
# About 2 minutes for 16 passes, 1 GB of disk: run it through heavy.sh.
# The source compared is the src/ of the tree this file lies in; its copy/
# (or a link to it) holds the Python environment and the exe.
T=${0:A:h}; V=${T:h:h}; O=${5:?usage: w2c_esp.sh SAVE STEPS_DIR STATE PASSES OUT [keep]}
export NODE_OPTIONS=--max-old-space-size=3000
mkdir -p $O; cd $O || exit 1
ESP_SRC=$V/src ESP_OUT=$O/ours.bin node -r $T/w2c_esp.js $T/w2b_chain.js --save $1 --steps-dir $2 --src $V/src --out $O > chain.log 2>&1
tail -2 chain.log | cut -c1-300
$V/copy/venv-oracle/bin/python -I $T/w2c_esp.py orig $3 $O/orig.bin $O/ours.bin.addrs $4 $O/tr > orig.log 2>&1
tail -2 orig.log | cut -c1-200
node $T/w2c_esp.js cmp orig.bin ours.bin $V/src > cmp.txt; head -4 cmp.txt
$V/copy/venv-oracle/bin/python -I $T/w2c_esp.py pushes cmp.txt orig.bin > regs.txt; head -1 regs.txt
ls -la $O
[ "$6" = keep ] || rm -f orig.bin ours.bin
