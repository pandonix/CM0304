# Lessons

Each entry says what happened, how it was found, and what to do next time.
Add new entries at the end.

## 1. Look for an existing JDK, then check the version Ghidra needs

- **What happened:** Homebrew's JDK 23 was already installed but
  `/usr/bin/java` was only a stub, so headless mode failed with "no TTY
  detected". The real cause was that Ghidra 12.2 needs JDK 25.
- **How it was found:** `application.java.min` in `Ghidra/application.properties`.
- **Next time:** read `application.java.min` first. Prefer a JDK tarball in
  `~/tools` over Homebrew, which wanted to upgrade 22 unrelated libraries.

## 2. The Ghidra release has no macOS ARM decompiler

- **What happened:** `Ghidra/Features/Decompiler/os/` held only linux and windows binaries.
- **How it was found:** listed the directory after unzipping.
- **Next time:** run `support/gradle/gradlew buildNatives` right after
  unzipping, and copy `build/os/mac_arm_64` to `os/mac_arm_64`.

## 3. Ghidra's RTTI analyzer misses MSVC 7.1 vftables

- **What happened:** after full analysis only `type_info` had a vftable, although
  the binary holds 3,217 type descriptors.
- **Fix:** `msvc_rtti.py` walks the structures in this order: type descriptor,
  complete object locator, vftable, class hierarchy. It recovers 4,186 vftables.
- **Next time:** check the vftable count against the `.?AV` string count. If
  they differ widely, use the script.

## 4. Shared stubs need an ancestor check

- **What happened:** naming each shared virtual function after "the user class
  with the fewest bases" put `_purecall` and other empty stubs under unrelated
  classes, such as `CONTROL::vf0` with 560 callers.
- **Fix:** name a shared function only if the chosen class is an ancestor of
  every class that uses it. 770 stubs are now left unnamed.

## 5. Debug strings name their functions

- **What happened:** SI's messages include `CLASS::method()`. That gave about
  150 exact names, including the match engine's `MATCH_PLAYER::action`.
- **Next time:** harvest these first (`CmDebugNames.java`). Skip a function that
  mentions several methods; it is usually a shared helper.

## 6. Exported functions hold the nation rules

- The exe exports per-nation `<nat>_setup_comps` and similar functions. Read
  these for competition rules before searching for them.

## 7. Find fields through the loader, not by feature search

- **What happened:** searching for "negative constants + random + 200" found
  only scouting and morale code. The PA code turned up once the player-block
  reader showed PA at object offset `+0x16`. A grep for code that both writes
  `+ 0x16` and tests it against 0 matched exactly one function.
- **Next time:** for any database field:
  1. Find its reader (follow the file-name string to the loader).
  2. Map the field order to object offsets, adjusting for the vftable offset of `this`.
  3. Grep for the offset.

## 8. Shell pitfalls on this Mac

- zsh does not word-split `$VAR`, so `X="cmd args"; $X` fails. Use a shell function.
- macOS `strings` has no UTF-16 mode. Use a Python regex such as
  `(?:[\x20-\x7e]\x00){5,}`.
- The game stores its own file names in ASCII ("people_db" plus an extension
  that is added at run time), so search for the stem rather than for "people_db.dat".

## 9. The decompiler can drop a change of `this`

- **What happened:** the decompiled `attribute_with_modifiers` recursed on
  `this`; the port followed it and failed the oracle on the first case. The
  disassembly showed `mov ecx, ebp` (the captain) before the call.
- **Next time:** for every `__thiscall` call inside a ported function, check
  the instruction that sets ecx. Let the oracle decide when in doubt.

## 10. Use the oracle before writing findings as confirmed

- Two readings in findings.md were incomplete (the RNG's first draw after a
  twist; the captain blend). Both showed up only when the port was compared
  with the original function in Unicorn. Mark a rule "confirmed by the
  oracle" only after that comparison passes.

## 11. Run functions under the CPU state Windows gives them

- **What happened:** functions with an exception frame read `fs:[0]` and
  faulted in Unicorn; float code would have rounded at 64-bit precision.
  Resetting the image also undid the patched import table, so the next CRT
  call jumped into the exe's raw import data.
- **Next time:** the oracle sets a GDT with a TEB for fs, the x87 control
  word 0x27f (53-bit, as on Windows), and snapshots the image after the
  imports are patched. Keep page 0 unmapped so null reads still fault.

## 12. A surviving mutation is either equivalent or a gap in the inputs

- When a deliberate change to the port still passes, first check whether it
  can change the result at all (for example, a value clamped to at least 1
  makes a "== 0" branch dead). If it can, add the boundary to the generator
  (exact thresholds, a table filled by the real callers) and run again.
- `tools/match-oracle/calls.py <addr>` lists each call with the
  instruction that last set ecx: use it on every function before porting.
