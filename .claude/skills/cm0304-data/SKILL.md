---
name: cm0304-data
description: Extract, verify and parse Championship Manager 03/04 game files for this remake. Use when working with the retail CD image (CM0304.iso), the CM 03/04 Modern installer, the data/db files (people_db.dat, server_db.dat, client_db.dat, lang_db.dat, pl_hist_*.dat), when exporting players, clubs, nations or attributes, when reverse-engineering a new table or field, or when checking whether a game directory is the untouched 4.1.5 original.
---

# CM0304 data: extraction and parsing

This skill records what is known about the original CM 03/04 data files and how
to work with them. It is meant to grow: every session that learns something
new updates it (see "Keeping this skill current").

## Ground rules

- Game files are copyrighted data. Keep them and every export under `copy/`
  (gitignored) or the session scratchpad. Never commit or upload them.
- Run Python that reads game files with `python3 -I`. Keep scripts outside
  the directory of extracted files.
- Only read the files. Never run the installers or game executables on the Mac.
- Verify every new reading against facts you know independently (see
  "Verify against ground truth") before you trust it or build on it.

## What exists and where

| Item | Location (local, not in git) | Notes |
| --- | --- | --- |
| Retail CD image, v4.1.0 | `copy/CM0304.iso` | Eidos, 2003-11-03 |
| Install tree rebuilt from the ISO | `copy/cm0304-4.1.0-from-iso/install/` | 2,817 files |
| CM 03/04 Modern 26.1.0 installer | `copy/CM0304-Modern-26.1.0-Setup.exe` | 2026/27 data, modified exe |
| Images, audio, fonts, icons | `copy/assets/cm0304-4.1.0/` | output of `tools/extract_assets.py`, with `manifest.csv` |
| English-club player export | `copy/exports/england-club-players-0304.csv` | output of `tools/cm0304_db.py` |

The six data files other than `lang_db.dat` on the CD match 4.1.5 exactly. Only
`lang_db.dat` and `cm0304.exe` change with the 4.1.4 and 4.1.5 patches. Hashes
and versions: [references/sources.md](references/sources.md).

## Tools (in `tools/`)

| Script | Purpose |
| --- | --- |
| `extract_retail_iso.py <iso> <out>` | ISO (Joliet) → MSI tables + `Data1.cab` → installed tree. Needs `bsdtar` |
| `extract_modern_installer.py <exe> <out>` | .NET manifest resources (raw Deflate) of the Modern installer, named by manifest SHA-256 |
| `extract_assets.py <install> <out>` | Copies every image/WAV/TTF, converts PCX to PNG (ffmpeg), rebuilds .ico/.cur from exe resources, writes manifest.csv |
| `cm0304_db.py <data/db> <out.csv> [--club-nation England\|all]` | Name tables, clubs, nations, people, attributes → player CSV. About 3 s |
| `probe_name_table.py` | Legacy. Reads name entries with the old layout; its ids are off by one. Use `cm0304_db.name_tables` |

Reuse `cm0304_db.py` as a module (`importlib`) for new analysis instead of
copying its readers. Add new readers to it once they are verified.

## Data format in brief

Full layouts are in [references/format.md](references/format.md). The rules that matter most:

1. **The id comes last in every row.** Each row is `u8 type, fields…, i32 id, i32 uid`.
   Reading the id as the row's first field shifts every lookup by one. That bug once
   made Thierry Henry look like a fake "Randy van Nistelrooy"-style name. Nothing in
   the data is encrypted.
2. Strings are `i32 length, UTF-16LE chars, u16 0` (no terminator when the length is 0).
3. The shipped database is internal version **145**. Save games are 147. The
   community save editor's layouts apply, with the version-145 differences listed in
   format.md.
4. Attributes in the database are plain 1–20 values (0 means not set, generated
   when the game starts). Only save games store them relative to CA.
5. Negative PA (-1, -2, …) means the potential is generated when the game starts.

## Workflow for a new question about the data

1. **Look for prior work first.** Check this skill, then the community: GitHub
   repository search (`curl -s -G https://api.github.com/search/repositories
   --data-urlencode q=cm0304`), and especially the source of
   `leandrolsouza/cm0304-save-editor` (`crates/cm0304-core/src/database.rs`).
   The champman0102 forums block automated fetches (HTTP 403), so ask the user
   to paste those posts if a thread matters.
2. **Pin a known record.** Pick a famous player or club whose facts you know
   (Henry: born 1977-08-17, Arsenal #14). Find its bytes, then map the fields
   around it.
3. **Prove structure by consistency.** A layout is right when a whole table reads
   from start to end without drift, row ids run 0..n-1, and the count matches
   the header. Spot checks alone can mislead.
4. **Verify against ground truth.** Check a full squad (Arsenal 03/04, see
   references/lessons.md), birth dates, squad numbers and plausible attributes.
5. **Write it down.** Add the reader to `tools/cm0304_db.py`, add the layout to
   format.md, add the lesson to lessons.md, and add a line to the changelog below.

## Open questions

- Which league or division each club plays in: needs the teams and
  competitions tables in `server_db.dat`.
- The player block (between the type byte and the names): the exe's reader
  gives the full field order, including the version-dependent fields (see the
  `cm0304-exe-re` skill, references/findings.md). Port the sub-readers and check
  the result on the data.
- What the header counts 44,675 (staff data rows) and 140,331 in `people_db.dat` mean.
- How the game generates attributes that are 0. The rules for negative or
  missing PA, CA and reputation have been read from the exe (`cm0304-exe-re`
  skill), but not yet checked against a started game.
- The layout of `client_db.dat`, `lang_db.dat` and `pl_hist_*.dat`.
- Whether the Modern 2026 database parses with the same reader (phase 2).

## Keeping this skill current

After any session that touches these files:

- Move answered questions out of "Open questions" and into format.md.
- Add new pitfalls to references/lessons.md, with what you did wrong and how you found out.
- Keep SKILL.md short. Detail goes in references/.
- Add one changelog line: date, what changed, the commit.

## Changelog

- 2026-12-03: First version. ISO extraction, Modern installer extraction, name
  tables, people, attributes, clubs and nations, and the English-club export.
  Commits daee43a, daceee8, 77a12a8.
- 2026-12-04: Asset extraction (`tools/extract_assets.py`): 2,230 images, 70 WAV,
  4 fonts, 6 icons and 19 cursors. Layout notes in references/sources.md.
- 2026-12-04: Player-block field order and PA/CA initialisation rules found in
  the exe; see the `cm0304-exe-re` skill.
- 2026-12-04: Save-game container (`.cm4`) and game-file header in format.md;
  the installed 4.1.5 Chinese edition `copy/CM0304-MC` in sources.md.
