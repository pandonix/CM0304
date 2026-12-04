# Setting up the decompile environment

These steps were done on 2026-12-04 on an Apple-silicon Mac (macOS 26, 16 GB
RAM). Use them to rebuild the environment, or to update to a newer Ghidra.

## 1. Look for a JDK before installing one

```sh
/usr/libexec/java_home -V           # system-registered JDKs (none here)
ls /Library/Java/JavaVirtualMachines ~/Library/Java/JavaVirtualMachines
ls /opt/homebrew/opt | grep -i jdk  # Homebrew: openjdk (23.0.2) was present
ls -d ~/tools/jdk-*                 # our own unpacked JDKs
```

`/usr/bin/java` exists, but it is only a macOS stub that prints "Unable to
locate a Java Runtime". An editor extension also ships a JRE 21 (Cursor's Red
Hat Java extension), but a JRE is not enough: Ghidra compiles its Java scripts
and needs a full JDK.

## 2. Check the JDK version Ghidra needs

```sh
grep java ~/tools/ghidra_12.2_PUBLIC/Ghidra/application.properties   # application.java.min=25
```

Ghidra 12.x needs JDK 25. With an older JDK, headless mode fails with
"Unable to prompt user for JDK path, no TTY detected", which hides the real
cause.

## 3. Install JDK 25 without touching the system

`brew install openjdk@25` would also upgrade 22 already-installed libraries,
and its bottle downloads failed. Temurin's tarball needs no installer and
changes nothing outside `~/tools`:

```sh
curl -s 'https://api.adoptium.net/v3/assets/latest/25/hotspot?os=mac&architecture=aarch64&image_type=jdk'
# take binary.package.link and binary.package.checksum from the JSON, then:
curl -L -o ~/tools/jdk25.tar.gz <link>
echo "<checksum>  ~/tools/jdk25.tar.gz" | shasum -a 256 -c
tar xzf ~/tools/jdk25.tar.gz -C ~/tools && rm ~/tools/jdk25.tar.gz
```

## 4. Ghidra

```sh
curl -s https://api.github.com/repos/NationalSecurityAgency/ghidra/releases/latest   # zip URL; SHA-256 is in "body"
curl -L -o ~/tools/ghidra.zip <url> && shasum -a 256 ~/tools/ghidra.zip            # compare with the release notes
unzip -q ~/tools/ghidra.zip -d ~/tools
```

Homebrew's `ghidra` is a formula, not a cask. It pulls in openjdk@25 and about
30 graphics libraries, so use the zip instead.

## 5. Build the native decompiler (required on Apple silicon)

The release zip contains `os/linux_x86_64` and `os/win_x86_64` only. Without a
mac_arm_64 `decompile` binary, the auto-analysis decompiler passes and all
decompilation fail.

```sh
cd ~/tools/ghidra_12.2_PUBLIC/support/gradle
JAVA_HOME=<any JDK 17+> ./gradlew buildNatives      # about 3 min; needs Xcode CLT (clang, make, bison, flex)
cd ../..
for d in $(find . -type d -path '*/build/os/mac_arm_64'); do
  m=${d%/build/os/mac_arm_64}; mkdir -p $m/os/mac_arm_64 && cp $d/* $m/os/mac_arm_64/
done
```

This builds `decompile`, `sleigh`, `lzfse` and the GNU demanglers. Gradle
leaves about 170 MB in `~/.gradle`.

## 6. Smoke test

```sh
tools/ghidra/run_headless.sh analyze copy/cm0304-4.1.0-from-iso/install/cm0304.exe copy/re/cm0304-4.1.0
grep -E 'CmExport.java>' copy/re/cm0304-4.1.0/ghidra-analyze.log
```

The 2026-12-04 baseline:

| Measure | Value |
| --- | --- |
| Wall time | about 6 minutes |
| Functions | 48,220 |
| Defined strings | 18,425 |
| Decompile failures | 3 |
| Decompiled C size | 45 MB |

## Disk use

| Item | Size |
| --- | --- |
| Ghidra | 0.9 GB |
| JDK | 0.3 GB |
| Ghidra project and export per exe | about 0.5 GB, under `copy/re/` |
