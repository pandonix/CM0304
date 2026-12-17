---
name: cm0304-token-ledger
description: Track the CM0304 project's Claude usage durably across every session and subagent (tokens, US$ cost as Claude Code prices it, durations) and reconcile it with Claude Code's own /cost numbers. Use whenever the user asks how many tokens / how much usage, cost, money or time the project, a stream (分路), a phase or a day has consumed ("token 消耗", "用了多少 token", "花费", "成本", "费用", "duration", "用了多久"), at every PM progress report or verified hand-back, and at the start of a new session to pick up the ledger where the last session left it.
---

# CM0304 token, cost and duration ledger

The project runs as one long coordinator session that spawns many background
subagents (streams, 分路). When context runs out, a new session replaces the
old one. Everything lives under `~/.claude/projects/-Users-insunny-Documents-CM0304/`.

## The two sources

**1. Per call (this skill's script)**
- Read from the transcripts:
  - `<session>.jsonl` for main sessions;
  - `<session>/subagents/agent-<id>.jsonl` for subagents. Their `agent-<id>.meta.json` gives `description`, which is the stream name.
- Each assistant record has `message.usage` (input, cache write split into 5m and 1h, cache read, output).
- **Count by `requestId`, never by line.** One call is written as several records; counting lines roughly doubles the numbers.
- API time of a call = the `api-request` record (its `id`) → the last reply record with that `requestRef`.
- Main sessions also have `system/turn_duration` records.

**2. Claude Code's own usage (what `/cost` shows)**
- `cost-state` records that Claude Code writes into a session's main transcript when it saves the session (resume, exit).
- Each one is cumulative for the session, subagents included. It holds per model:
  - tokens and `costUSD`;
  - `totalCostUSD`, `totalDuration` (wall), `totalAPIDuration` and `totalToolDuration`.
- It also counts calls that no transcript records: compaction, summaries, the permission classifier, Haiku side calls.
- It only exists at save moments. The live numbers of the running session are only visible by typing `/cost` in Claude Code; the user can do that, but you cannot.

**Reconciliation**
- For each session's last snapshot, compare it with the per-call count of that session (main + its subagents) up to the same moment.
- 12-16: the per-call count covered 96.1% of Claude Code's dollars (6 small sessions 70–100%). The gap is the unrecorded side calls.
- The total estimate is then: Claude Code snapshots + per-call cost after each snapshot (a lower bound), and that same figure scaled by the coverage rate.

## Prices

`PRICES` in the script gives US$ per million tokens as Claude Code prices them, solved exactly from the `cost-state` snapshots:

| Model | Input | Cache write 5m | Cache write 1h | Cache read | Output |
| --- | ---: | ---: | ---: | ---: | ---: |
| `claude-opus-5-5` | 4 | 5 | 8 | 0.2 | 20 |

The solution has residual 0 on all 8 Opus snapshots.

Every run re-checks every snapshot against the table and writes `prices.tsv`. A residual over $0.001 is marked `MISMATCH`, meaning the prices changed or a new model is in use. In that case:
1. Read the `solved` column.
2. Update `PRICES` once the solution is exact on enough snapshots.
3. Note the change in the README.

Haiku appears only in side calls, and its cache columns are underdetermined, so it has no table; its Claude Code `costUSD` is used as is.

These are Claude Code's own prices. Do not replace them with numbers from memory.

## Run it

```sh
python3 -I .claude/skills/cm0304-token-ledger/scripts/token_ledger.py
```

- It takes about 3 s and uses about 50 MB.
- It caches per-file results in `copy/token-ledger/cache.json` and re-reads only transcripts that changed.
- Bump `CACHE_VERSION` whenever `scan()` changes.
- It is safe to run any time, including while streams are running.

It writes `plan/token消耗/`:

| File | Content |
| --- | --- |
| `README.md` | Chinese summary: overview and total estimate; reconciliation per session; Claude Code's per-model usage and cost; prices; durations; per day, session, phase and stream family; top 20 subagents by cost |
| `token-ledger.tsv` | One row per transcript: tokens (5 kinds), total, cost_usd, wall_h (first→last call), api_h, turn_h, file_status |
| `token-daily.tsv` | Per day, main vs subagents: tokens, cost, API hours |
| `cc-usage.tsv` | Every Claude Code snapshot, per model |
| `prices.tsv` | Price table, the solution from the snapshots, worst residual, status |

**Durability:** Claude Code deletes transcripts after its cleanup period (30 days by default).
- Ledger rows and snapshots whose transcript is gone are kept (`file_status = gone`).
- Days are kept from the old daily file.
- **Never delete these files to "start fresh"**: the gone rows cannot be rebuilt.

## When to run it

- **At every PM progress report and verified hand-back:**
  - run it;
  - put one line in the report: total estimate, and the new spend since the last report;
  - commit `plan/token消耗/` with the plan commit.
- **When a new session starts:** run it once. The previous session's last calls and its exit snapshot are picked up automatically, so there is no manual hand-over.
- **On request:** run it, answer from `README.md` or the TSVs, and say which source each number comes from.

## Reading the numbers

**Tokens and cost**
- "合计 token" = input + cache write + cache read + output. Cache reads dominate the count but are the cheapest per token.
- For spending, lead with dollars, then output and cache write.

**Durations**
- The per-call API time of subagents adds up across parallel streams, so it is not elapsed time.
- Subagents' first→last span includes the time they wait for the heavy queue.
- For elapsed time, use Claude Code's session wall duration or the per-day view.

**Stream families**
- `W1-E2` and `W1-E3` count as `W1-E`. Legs J1–J4 and M1–M2 keep their digit.
- `P3-C2` counts as `P3-C`.
- Old match-module streams without a P-prefix (M10-B, SIM3, UI4, V5…) count under their letters.

**Phases**
- 第一阶段: descriptions that start with `W`.
- 比赛模块: descriptions that start with `P`, or anything before 2026-12-12.
- 主会话 (coordinator sessions) are listed on their own.

## Checks the script has passed

When changing the script, redo these checks:

1. For sampled subagents, the call count must equal the transcript's `"type":"api-request"` count and its number of unique requestIds. On 12-16: 83/83, 129/129 and 218/218.
2. The reconciliation coverage must stay plausible (about 94–100% on larger sessions).
3. `prices.tsv` must show status `ok`.
