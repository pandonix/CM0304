#!/bin/zsh
# W2C-S1: the original beside our own season, day by day (w2c_seed.py day):
# from our checkpoint at the start of each day FROM .. TO to the start of the
# next, against our checkpoint there. One day after another, each in its own
# process; a day whose line stands in the TSV for the same two files is passed
# over, so the same command goes on where it stopped, and a checkpoint made
# anew is checked again. Stops by itself after 52 minutes (between two
# passes; an unfinished day is begun again next time). Exit 0: all done;
# 4: time is up, run it again; 3: a checkpoint is missing; 1: a tool error.
#
#   heavy.sh /bin/zsh tools/game-oracle/check_days.sh 217-2003 223-2003
#   DAYS=folder of the checkpoints, TSV=result; PLANT=hex heap address flips a
#   byte at the start of each day (reverse control: every line must differ)
R=/Users/insunny/Documents/CM0304
T=${0:A:h}
: ${DAYS:=$T/../../../season/days}
: ${TSV:=$DAYS/check.tsv}
END=$(( $(date +%s) + 52 * 60 ))
D=${1%-*}; Y=${1#*-}; D2=${2%-*}; Y2=${2#*-}
D=$((10#$D)); D2=$((10#$D2))
while [ $((Y * 1000 + D)) -le $((Y2 * 1000 + D2)) ]; do
  $R/copy/venv-oracle/bin/python -I $T/w2c_seed.py day $DAYS $(printf %03d $D)-$Y $TSV --until $END ${PLANT:+--plant} ${PLANT}
  E=$?
  [ $E -ne 0 ] && exit $E
  N=365; [ $((Y % 4)) -eq 0 ] && N=366
  D=$((D + 1)); [ $D -ge $N ] && { D=0; Y=$((Y + 1)); }
done
echo "all days $1 to $2 have a line in $TSV"
