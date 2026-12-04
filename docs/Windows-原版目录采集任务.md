# Windows 任务：采集 CM0304 原版 4.1.5 目录

给 Windows 上的 Claude Code 执行。2026-12-03 · v1

## 背景

我们在 Mac 上做 CM0304（冠军足球经理 03/04）的网页复刻。第一阶段需要**原版 4.1.5 Windows 版的完整游戏目录**，用途有三个：导入 2003/04 原版数据、反编译原版 `cm0304.exe` 获取关键公式、对照原版界面和赛制文件。

Mac 端已经从原版光盘镜像 `CM0304.iso` 中提取出 4.1.0 版的完整目录。7 个数据库文件里 6 个已和 4.1.5 一致，**还缺的是 4.1.5 版的 `cm0304.exe` 和 `lang_db.dat`**，它们只能靠 4.1.4、4.1.5 官方补丁得到。Mac 端另有社区补丁 CM 03/04 Modern 26.1.0，它会整体替换 exe 和数据库，**不能当原版用**。

这台 Windows 的任务是：用这张光盘装好原版并升级到 4.1.5，核对它确实是未经修改的原版，然后把目录、清单和报告打包带回 Mac。分析工作在 Mac 上做，这里不需要做。

光盘镜像 `CM0304.iso` 的 SHA-256 是 `8C486BB277A96F43CA2762E530BE5A5F6F703894578AE7F605B238EB2B63E779`，安装前先核对，是同一张盘才继续。

## 规则

- **不要从网上下载游戏、补丁或免 CD 程序。** 安装光盘镜像（ISO）和 4.1.4、4.1.5 官方补丁由用户提供；缺什么就停下来问用户要。
- **不要安装 CM 03/04 Modern 或其他任何 mod**，也不要在原版目录里运行它们的安装程序。
- **不改动游戏目录。** 所有核对只读；打包时复制，不移动。
- **游戏文件不上传到任何地方**（GitHub、网盘等），只放在本机输出目录，由用户手动拷回 Mac。
- 用 PowerShell 执行下面的命令。遇到与本文描述不符的情况，如实写进报告，不要猜。

## 第 1 步：记录环境

```powershell
$out = "$env:USERPROFILE\Desktop\CM0304-windows-output"
New-Item -ItemType Directory -Force $out | Out-Null
$os = Get-CimInstance Win32_OperatingSystem
"OS: $($os.Caption) $($os.Version)  Arch: $env:PROCESSOR_ARCHITECTURE" | Tee-Object "$out\env.txt"
```

如果是 ARM 版 Windows（例如 Mac 上的虚拟机），原版是 32 位 x86 程序，靠系统模拟运行，属于正常情况，记录即可。

## 第 2 步：找到或安装原版游戏

先找已有安装。常见位置：

```powershell
$candidates = @(
  "C:\Program Files (x86)\Eidos\CM 03-04",
  "C:\Program Files\Eidos\CM 03-04",
  "C:\Program Files (x86)\Eidos\Championship Manager 03-04",
  "C:\Program Files\Eidos\Championship Manager 03-04"
)
$candidates | Where-Object { Test-Path "$_\cm0304.exe" }
Get-ChildItem C:\ -Recurse -Filter cm0304.exe -ErrorAction SilentlyContinue | Select-Object FullName
```

找不到就安装：

1. 向用户要 `CM0304.iso`，先用 `Get-FileHash` 核对上面的哈希；右键“装载”后运行光盘里的 `setup.exe`，按默认路径安装（光盘版本 4.1.0）。
2. 按顺序安装官方补丁：**先 4.1.4，再 4.1.5**。补丁由用户提供；用户没有补丁时停在这里，照样完成后面的核对和打包，并在报告里写明“未打补丁，版本 4.1.0”。
3. 运行游戏一次，确认主菜单左下角显示版本 **4.1.5**，截图保存为 `$out\version-4.1.5.png`。运行原版需要保持 ISO 装载。

然后设定游戏目录变量，后面的命令都用它：

```powershell
$game = "C:\Program Files (x86)\Eidos\CM 03-04"   # 改成实际路径
```

**检查 VirtualStore。** 老游戏写入 Program Files 时，Windows 可能把写入重定向到用户目录。补丁或存档有可能落在这里，存在的话必须一并记录：

```powershell
$vs = Join-Path $env:LOCALAPPDATA ("VirtualStore\" + $game.Substring(3))
if (Test-Path $vs) { Get-ChildItem $vs -Recurse -File | Select-Object FullName, Length, LastWriteTime | Tee-Object "$out\virtualstore.txt" } else { "no VirtualStore copy" | Tee-Object "$out\virtualstore.txt" }
```

## 第 3 步：确认没有装过 Modern mod

```powershell
"CM0304-UpdateCheck.exe","cm_proxy.cfg","MSVCR71_real.dll","data\db\club_coef.dat","data\db\ccs_extra.dat","backup_pre_v25" |
  ForEach-Object { "{0}`t{1}" -f $_, (Test-Path (Join-Path $game $_)) } | Tee-Object "$out\mod-check.txt"
Get-ChildItem $game -Filter "Uninstall CM 03-04*" | Select-Object Name | Tee-Object -Append "$out\mod-check.txt"
```

- 全部为 `False`：没装过 Modern，继续第 4 步。
- 有 `True`：装过 Modern。**不要卸载、不要改动**，先停下告诉用户。原版文件可能在 `backup_pre_v25` 文件夹里，第 4 步也对它跑一遍哈希核对，结果写进报告。

## 第 4 步：核对原版数据库哈希

下面是原版 4.1.5 数据库文件的 SHA-256（取自 Modern 安装程序记录的“替换前原文件”）。7 个都是 PASS，才说明是未改动的原版数据。

```powershell
$expected = [ordered]@{
  'people_db.dat'     = 'BA83ED3E45C11A59BF76D1E7C57A4D83CDF24369ECA39DA50BBBA553D9835EBB'
  'server_db.dat'     = 'C5571F3E69AFEBFB35DDABC3A77D4C7E42AB6804823318D4F511C576F9FE2B67'
  'lang_db.dat'       = '845A12D8C675F6CBF4A33ED3F2C28AE38A78D27BACCEFFA86D5E80A56EAD6518'
  'client_db.dat'     = 'AF1FDCDE6BFB694CB88EDF6ACE1839967FF9FC7CCE35B891E9AC304267426963'
  'pl_hist_dt.dat'    = '50B4854C5FB742625AA032F858D1D14AD1BD9756958A3F31D2C57FB590F0E576'
  'pl_hist_id.dat'    = '4AFAA8F99058B27E4A958777EA20492F81F52430B53F2CC2C7F2C45CAB07BC5D'
  'pl_hist_index.dat' = 'EE750EDF42F19FE8080AE8323A7E36119EEC4933D4639D46D64ED4AC535BAE39'
}
function Test-Db($dir) {
  foreach ($k in $expected.Keys) {
    $p = Join-Path $dir $k
    if (Test-Path $p) {
      $h = (Get-FileHash $p -Algorithm SHA256).Hash
      "{0}`t{1}`t{2}" -f $k, $(if ($h -eq $expected[$k]) { 'PASS' } else { 'FAIL' }), $h
    } else { "$k`tMISSING" }
  }
}
Test-Db (Join-Path $game "data\db") | Tee-Object "$out\db-hash-check.txt"
```

有 FAIL 或 MISSING 时不要修复，如实写进报告。可能的原因：版本不是 4.1.5、装过数据补丁或编辑器改过数据。

参考：光盘原样安装（4.1.0）时，除 `lang_db.dat` 外 6 项都应 PASS，`lang_db.dat` 的哈希应为 `5023919071A42927…` 开头。打完补丁后 `lang_db.dat` 也 PASS，说明补丁生效。

`cm0304.exe` 没有已知的 4.1.5 哈希可比，记录下来即可。光盘原样安装的 4.1.0 exe 大小 9,695,232 字节，SHA-256 以 `F5963EBD6C9DF918` 开头；打补丁后应变成别的值：

```powershell
$exe = Get-Item (Join-Path $game "cm0304.exe")
"{0}`t{1}`t{2}`t{3}" -f $exe.Length, (Get-FileHash $exe.FullName -Algorithm SHA256).Hash, $exe.VersionInfo.FileVersion, $exe.LastWriteTime | Tee-Object "$out\exe-info.txt"
```

如果用户手上的 exe 是免 CD 版，在报告里注明，并问用户还有没有官方 4.1.5 补丁打出来的 exe。官方 exe 对反编译更有价值。

## 第 5 步：生成完整文件清单

```powershell
Get-ChildItem $game -Recurse -File | ForEach-Object {
  [pscustomobject]@{
    Path        = $_.FullName.Substring($game.Length + 1)
    Size        = $_.Length
    SHA256      = (Get-FileHash $_.FullName -Algorithm SHA256).Hash
    FileVersion = $_.VersionInfo.FileVersion
    Modified    = $_.LastWriteTime.ToString('s')
  }
} | Export-Csv "$out\inventory.csv" -NoTypeInformation -Encoding UTF8
(Import-Csv "$out\inventory.csv").Count
```

## 第 6 步：打包游戏目录

```powershell
tar -a -c -f "$out\cm0304-4.1.5-original.zip" -C (Split-Path $game) (Split-Path $game -Leaf)
Get-FileHash "$out\cm0304-4.1.5-original.zip" -Algorithm SHA256 | Tee-Object "$out\zip-sha256.txt"
```

`tar` 是 Windows 10/11 自带的，不受 `Compress-Archive` 的 2 GB 限制。如果 VirtualStore 里有文件，另外打一个 `virtualstore.zip`。

## 第 7 步（可选，等用户决定）：原版基准存档

用于以后对比赛季统计，耗时较长，用户同意后再做。需要用户在游戏里手动操作：

1. 新建存档：英格兰联赛，执教 Arsenal，数据库规模用默认。
2. 休假（Holiday）到赛季结束。
3. 截图：英超最终积分榜、射手榜、Arsenal 球员赛季统计。
4. 存档，记录存档文件所在的位置并一起打包。

## 第 8 步：写报告

写 `$out\report.md`，固定用下面的结构，方便 Mac 端对接：

```markdown
# Windows 采集报告

## 结论
一句话：是否拿到了 7 项哈希全部 PASS 的原版 4.1.5 目录。

## 环境
系统版本、架构、是否虚拟机。

## 游戏来源
已有安装还是新装；ISO 名称；装了哪些补丁、顺序；exe 是官方补丁版还是免 CD 版。

## 核对结果
- 游戏目录路径
- Modern mod 检查结果
- 数据库哈希：7 项各自 PASS / FAIL / MISSING
- cm0304.exe：大小、SHA-256、版本信息
- VirtualStore：有无文件
- 清单文件数、目录总大小

## 游戏能否运行
是否能进主菜单、左下角版本号；遇到的兼容问题。

## 异常与未完成项
与本文描述不符的地方、跳过的步骤和原因。
```

## 交付物

输出目录 `CM0304-windows-output` 里应有：

| 文件 | 必需 |
| --- | --- |
| `report.md` | 是 |
| `env.txt`、`mod-check.txt`、`db-hash-check.txt`、`exe-info.txt`、`virtualstore.txt` | 是 |
| `inventory.csv` | 是 |
| `cm0304-4.1.5-original.zip`、`zip-sha256.txt` | 是 |
| `version-4.1.5.png` | 能运行游戏时 |
| `virtualstore.zip` | VirtualStore 有文件时 |
| 基准存档和截图 | 做了第 7 步时 |

用户把整个输出目录拷到 Mac 的 `CM0304/copy/` 下（该目录不进 git）。
