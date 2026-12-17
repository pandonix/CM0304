---
name: cm0304-iteration-report
description: Keep the CM0304 project-wide iteration summary (plan/CM0304 项目迭代总结.md) up to date. Use when a milestone or iteration finishes (e.g. W1 done, a phase closes), when a new session starts and the summary lags behind what happened since the last session, and whenever the user asks for an iteration summary, retrospective, 总结, 迭代总结, 复盘, or "where does the project stand overall".
---

# CM0304 iteration summary

`plan/CM0304 项目迭代总结.md` is the project-wide summary that keeps being extended. It covers the same ground as the match-module report `plan/比赛模块/比赛模块迭代开发总结.md`:
- conclusions;
- technology choices;
- changes against the plans;
- decisions;
- stream execution;
- problems and solutions;
- token, cost and time;
- remaining work;
- lessons.

The project CLAUDE.md requires the coordinator (main session) to keep it current. Streams (subagents) never edit it.

## When

- A milestone completes, such as W1 or a P-phase.
- An iteration ends: roughly a phase, or a few days of work with one goal.
- A new session starts and the file's "最近更新" date is older than the last entries in the plans' progress tables. Catch up first.
- The user asks.

Day-to-day progress does not go here. It goes into the plans' progress tables (§7), and into `plan/比赛模块/分路记录.md` for stream starts and ends.

## How (the file's §0 says the same)

1. **Recompute the numbers.** Do not estimate them.
   - `python3 -I plan/scripts/stream_stats.py`: streams, hand-backs and stream-hours per phase, and commits per day.
   - `python3 -I .claude/skills/cm0304-token-ledger/scripts/token_ledger.py`, then read `plan/token消耗/README.md` and `token-daily.tsv`. Per-iteration sums come from the daily file, by date window.
   - `copy/venv-oracle/bin/python -I tools/match-oracle/progress.py` for match-engine progress.
   - W1 progress: run `tools/game-oracle/build_w1_ledger.py`, then `w1_progress.py`, both with `copy/venv-oracle/bin/python -I`.
     - The W1 ledger reads the working tree, so uncommitted ledgers of running streams are included.
     - Report the committed figure: what the committed `w1-ledger.tsv` gives, or a rebuild with only committed files. Name anything in review separately.
2. **Rewrite the current-state sections:** §1 one-page conclusion, §5 stream execution, §7 token/cost/time, §8 remaining work. Update the "最近更新" line.
3. **Append to the history sections:** new rows in §3 (changes against the plans), §4 (decisions), §6 (problems and solutions) and §9 (lessons).
   - Never delete old rows.
   - When a decision's state changes, edit its 状态 cell.
4. **Close the current §10 entry when its iteration ends,** and open a new one. Earlier entries are not edited.
5. **Sources for the content:**
   - the progress tables of both plans;
   - `分路记录.md` (status column);
   - `git log`;
   - the hand-back reports you verified in this session.
6. **Copyright:** never quote original text, player or club names, or exe-derived data. Describe them in your own words.
7. **Commit** the file together with `plan/token消耗/` and any plan updates, as "Plan: iteration summary …". Do not push unless the user asks (D2).

## Style

- Chinese, the same register as the match-module report.
- Tables for numbers. Plain words; every number has a source.
- **Always give tokens next to cost** (user request 12-16): wherever the summary states a cost (§1, §7, each §10 entry), also give the token total and its split (uncached input, cache write, cache read, output) and the call count.
- State honestly what failed or was reworked. The lessons section is for future sessions, so write each lesson as a rule to follow.
