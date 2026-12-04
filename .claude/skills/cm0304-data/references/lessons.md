# Lessons and pitfalls

Each entry gives what went wrong or worked, how it was found, and what to do
next time. Add new entries at the end.

## 1. The row id is at the end, not the start

- **What happened:** name entries were read as `id, uid, type, string, 6 bytes`.
  The real layout is `type, string, 6 bytes, id, uid`. Every name lookup was off
  by one row, so famous players came out with wrong first names and birth dates
  (Ruud van Nistelrooy read as "Randy", born 1968). I wrongly concluded the data
  was deliberately obfuscated and spent a long time testing permutations and XOR.
- **How it was found:** the community save editor's `table()` and `identity()`
  readers, then a check on Henry and Gerrard.
- **Next time:** a pattern that is consistent but semantically wrong usually
  means a framing error, not encryption. Before guessing at transforms, try
  shifting the field boundaries by one row.

## 2. Search for prior work before reverse-engineering

- **What happened:** the save editor on GitHub already documented most layouts.
  Web search did not surface it; GitHub's repository search API did
  (`q=cm0304`, sorted by recent updates).
- **Next time:** query the GitHub API for `cm0304`, `cm 03/04` and
  `championship manager 03/04` first, then read the `database.rs`-style source
  files.

## 3. Saves and the database differ (version 147 vs 145)

- The database has one extra `i32` after each person's identity.
- The player block length differs, because of an unknown conditional field.
- Database attributes are plain 1–20 values. Saves store them relative to CA,
  which made Vieira's finishing come out as 20 while the conversion was applied.
- **Next time:** port a save-editor reader, then check it on two different
  records (a star and a youth player), not one.

## 4. Anchor on a self-checking pattern when a block is unparsed

- The name header (`fn, sn, cn, date, nation`) is easy to find with a regex
  plus range checks.
- Walking records from header to header, while parsing the fixed tail
  exactly, read all 237,427 rows. The chain itself validates the parse: any
  mistake breaks it within a few rows.
- Allow for the unset value -1 (`ff ff ff ff`). The first anchor regex rejected
  nationality -1 and missed record 0.

## 5. Pattern scans collide

- **What happened:** a club-container scan matched a stray "Hinton" with index
  467, which is Manchester United's index.
- **Fix:** tables are contiguous, so resolve a duplicate index by position order.

## 6. Ground truth to check against

- **Arsenal 2003/04** (club 390):

  | # | Player | # | Player | # | Player |
  | --- | --- | --- | --- | --- | --- |
  | 1 | Lehmann | 10 | Bergkamp | 19 | Gilberto |
  | 3 | Ashley Cole | 11 | Wiltord | 22 | Clichy |
  | 4 | Vieira | 12 | Lauren | 23 | Campbell |
  | 5 | Keown | 14 | Henry | 24 | Shaaban |
  | 7 | Pires | 15 | Parlour | 25 | Kanu |
  | 8 | Ljungberg | 17 | Edu | 28 | Touré |
  | 9 | Jeffers | 18 | Cygan | | |

- **Birth dates:** Henry 1977-08-17, Vieira 1976-06-23, Gerrard 1980-05-30,
  van Nistelrooy 1976-07-01, Rooney 1985-10-24.
- **Attributes that should look right:** Vieira tackling 20 and finishing about 10;
  Henry dribbling 20; Lehmann handling 17.

## 7. Tooling notes

- On the Mac there is no Java (so no Ghidra yet), and no 7z or binwalk.
  `bsdtar` unpacks `Data1.cab` (LZX) but listed nothing for this ISO, so the
  ISO is read with Python (`tools/extract_retail_iso.py`).
- Use `zlib.decompress(b, -15)` for raw Deflate.
- A web-fetch of champman0102 returns 403. Do not retry; ask the user to
  paste the posts.
