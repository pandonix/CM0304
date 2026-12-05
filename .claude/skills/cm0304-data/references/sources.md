# Sources, versions and hashes

## Retail CD image `CM0304.iso`

- SHA-256 `8C486BB277A96F43CA2762E530BE5A5F6F703894578AE7F605B238EB2B63E779`, 213,370,880 bytes.
- ISO 9660 with Joliet; volume `CM0304`; Eidos Interactive; created 2003-11-03.
- Contents:
  - `CM 03-04.msi`: InstallShield 7, product version 4.1.0.
  - `Data1.cab`: a Microsoft CAB, LZX compressed, 2,818 files named by MSI File key.
  - DirectX 8.1, readmes, and a protected `cm0304.exe` in the root.
- Extraction (`tools/extract_retail_iso.py`):
  1. Walk the Joliet tree.
  2. Read the MSI (an OLE compound file) for its File, Component and Directory tables. Stream names use MSI's base-64 encoding: 0x3800–0x47FF holds two characters, 0x4800–0x483F one character, and 0x4840 is "!".
  3. Unpack the CAB with `bsdtar`.
  4. Move each file to its install path.
- Two MSI entries install to the same `data\graphics\backgrounds\config.xml`, with identical content. That is why 2,818 entries give 2,817 files.

## Assets in the 4.1.0 install tree

- Plain files, no packing: 1,893 PNG, 317 JPEG, 11 PCX (grass textures and
  borders), 9 GIF (pitch surface textures), 70 WAV, 4 TTF.
- Skins: `data/skins/ter` (default), `retro`, `alternative`, each with
  `graphics/` and `panels/` XML that reference the images by path. The data
  editor has its own copies under `editor data/skins`.
- `data/graphics/backgrounds/clubs/<club>/`: photos, some up to 2401x1801.
- WAV: all PCM. 53 are mono 22,050 Hz 16-bit; the rest are 44.1 kHz, stereo, or one 32 kHz 8-bit.
- The exes hold only icons and cursors (RT_GROUP_ICON 14, RT_GROUP_CURSOR 12);
  an .ico/.cur is rebuilt from the group entry plus the RT_ICON/RT_CURSOR
  blobs. Cursor blobs start with a u16 hotspot pair.
- No assets were found in the `.dat` files.

## Original database SHA-256 values

These are 4.1.5 values, taken from the Modern installer's manifest of the
files it replaces.

| File | SHA-256 | On the 4.1.0 CD |
| --- | --- | --- |
| people_db.dat | BA83ED3E45C11A59BF76D1E7C57A4D83CDF24369ECA39DA50BBBA553D9835EBB | same |
| server_db.dat | C5571F3E69AFEBFB35DDABC3A77D4C7E42AB6804823318D4F511C576F9FE2B67 | same |
| client_db.dat | AF1FDCDE6BFB694CB88EDF6ACE1839967FF9FC7CCE35B891E9AC304267426963 | same |
| pl_hist_dt.dat | 50B4854C5FB742625AA032F858D1D14AD1BD9756958A3F31D2C57FB590F0E576 | same |
| pl_hist_id.dat | 4AFAA8F99058B27E4A958777EA20492F81F52430B53F2CC2C7F2C45CAB07BC5D | same |
| pl_hist_index.dat | EE750EDF42F19FE8080AE8323A7E36119EEC4933D4639D46D64ED4AC535BAE39 | same |
| lang_db.dat | 845A12D8C675F6CBF4A33ED3F2C28AE38A78D27BACCEFFA86D5E80A56EAD6518 | differs: 4.1.0 starts 5023919071A42927 |

Executables:

| File | Size (bytes) | SHA-256 prefix | Notes |
| --- | --- | --- | --- |
| `cm0304.exe` 4.1.0, from the CAB | 9,695,232 | F5963EBD6C9DF918 | linked 2003-10-30, unpacked |
| `cm0304.exe` from the ISO root | 11,198,464 | E2469B77CACD2B97 | protected wrapper |
| `cm0304.exe` from Modern 26.1.0 | | E1C2FF6FC63CEED925AB89C48178CAE4E02AA251A6D76EBD1401AE44281B49EE (full) | modified |

## CM 03/04 Modern 26.1.0 installer

- A .NET program. Its payloads are manifest resources, each a `u32` length
  followed by raw Deflate, padded to 8-byte boundaries.
- The manifest lines read `path|action|origSHA|newSHA|pN`, and the manifest
  appears twice in the binary.
- It replaces the exe, four databases and three history files. It needs an
  installed 4.1.5.
- Its data: 2026/27 season, 30 nations, more than 140,000 players.

## Installed 4.1.5 Chinese edition `copy/CM0304-MC`

An installed game tree supplied by the user, with 23 save games in
`user data/games/`. Not an untouched original:

- `INSTALL.LOG`: "CM03-04 完全中文版" by Thor Interactive (thor.com.cn),
  installer `CHS41550.EXE`, version 4.1.5.51, upgrading 4.15.40.
- `cm0304.exe`: 9,781,248 bytes, SHA-256 prefix 87355D5434198F6F, linked
  2004-03-02, unpacked (.text, .rdata, .data, .rsrc). Its version resource
  still says 4,1,0,0, as the 4.1.0 exe's does, so do not use it to tell the
  versions apart. It writes match files with version 224 (4.1.0: 218).
  Decompiled export: `copy/re/cm0304-4.1.5-chs/`.
- Same as the 4.1.5 originals: `client_db.dat`, `pl_hist_dt.dat`,
  `pl_hist_id.dat`.
- Changed by the Chinese patch (2004-08): `people_db.dat` (3B17BE6C1CA9624F),
  `server_db.dat` (1EFE71EE15740250), `pl_hist_index.dat` (5D21B32078648C12),
  `lang_db.dat` (5032CE949360486E). Added: `cnname.dat`, `langdb_bk.dat`,
  `CMNameTool.exe`.
- Extras that are not part of the game: `3dm/`, `3dmConfig.ini` (a 3DM
  launcher), `SearchCM 03-04/`.

## Community resources

- `github.com/leandrolsouza/cm0304-save-editor`, MIT licence. Rust readers for
  save files (`game_db.dat`, internal version 147). This is the best reference
  for table layouts.
- `github.com/cm0304-modern/cm0304-modern`: Modern update documentation.
- `github.com/awesomeaidan76/Retro-FM-Workbench-for-CM0304` mentions
  "Nygreen CM4Pregame editor source" as a reference. That source has not been located yet.
- champman0102.co.uk / .net forums hold CM0304 tool threads, but they return
  HTTP 403 to automated fetches.
- The game ships its own `cm data editor.exe` (Windows). Its `editor data/panels/*.xml`
  files name many fields and can help identify unknown ones.
