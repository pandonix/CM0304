---
name: cm0304-token-ledger
description: Track the CM0304 project's Claude token consumption across every session and subagent, durably, and report it. Use whenever the user asks how many tokens / how much usage / cost the project, a stream (分路), a phase or a day has consumed ("token 消耗", "用了多少 token", "花费", "成本"), at every PM progress report or verified hand-back, and at the start of a new session to pick up the ledger where the last session left it.
---

# CM0304 token ledger

The project runs as one long coordinator session that spawns many background
subagents (streams, 分路), and new sessions replace old ones when context
runs out. Claude Code writes each session's and each subagent's model calls
into transcripts under `~/.claude/projects/-Users-insunny-Documents-CM0304/`:

- `<session>.jsonl`: a main session
- `<session>/subagents/agent-<id>.jsonl` with `agent-<id>.meta.json` (its `description` is the stream name, e.g. "W1-E3 leg E verification")

Every assistant record carries `message.usage` (input, cache write, cache read, output tokens). One model call is written as several records (one per content block) with the same `requestId`, so **count by requestId, never by line**. Doing it by line roughly doubles the numbers.

Claude Code deletes transcripts after its cleanup period (30 days by default), so the transcripts are not a durable record. The ledger is.

## Run it

```sh
python3 -I .claude/skills/cm0304-token-ledger/scripts/token_ledger.py
```

It takes about 2 s. It only reads lines that contain `"usage"` and caches per-file results in `copy/token-ledger/cache.json`, so a rerun re-reads only the transcripts that changed. It is safe to run any time, including while streams are running: an unfinished transcript is simply counted again next time.

It writes `plan/token消耗/`:

| File | Content |
| --- | --- |
| `token-ledger.tsv` | One row per transcript: session, agent, kind, description, model, first/last call, calls, input, cache_write, cache_read, output, total, file_status |
| `token-daily.tsv` | Per day (local time), main session vs subagents |
| `README.md` | Summary in Chinese: totals, per day, per session, per phase (比赛模块 / 第一阶段 / 主会话), per stream family, top 20 subagents |

Rows whose transcript has been deleted stay in the ledger with `file_status = gone`. Never delete the ledger to "start fresh", because the gone rows cannot be rebuilt.

## When to run it

- **At every PM progress report and verified hand-back:** run it, and commit `plan/token消耗/` together with the plan commit (it is our own data, no copyright issue).
- **When a new session starts:** run it once. It picks up the previous session's final calls and the new session's file automatically; there is nothing to hand over by hand.
- **On request:** run it, then answer from `README.md` or the TSV.

## Reading the numbers

- **total** = input + cache_write + cache_read + output. Cache reads dominate the total, but they cost far less per token than the other three. When the user asks about cost or spending, lead with **output** and **cache_write**, and mention cache_read separately.
- Prices are not in the ledger. If the user wants money, look up current per-model prices (claude-api skill) rather than quoting from memory, and say which prices you used.
- **Stream families:**
  - `W1-E2` and `W1-E3` count as `W1-E`.
  - Legs J1–J4 and M1–M2 keep their digit.
  - `P3-C2` counts as `P3-C`.
  - Old match-module streams without a P-prefix (M10-B, SIM3, UI4, V5…) count under their letters.
  - The phase is 第一阶段 for `W*` descriptions and 比赛模块 for `P*` descriptions or anything before 2026-12-12. Coordinator sessions are listed separately as 主会话.
- **What the ledger leaves out:** context-compaction calls and some internal side calls (such as the permission classifier) are not written as assistant records. These numbers are model calls of the sessions and agents, not the account's full bill.

## Checks the script has passed

When changing the script, redo these checks:

1. For sampled subagents, the call counts must equal the transcript's `"type":"api-request"` count and its number of unique requestIds. This held for 3 samples (83/83, 129/129, 218/218).
2. For the main session, the deduplicated calls must be close to its api-request count.
