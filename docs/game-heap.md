# 读档后的整局内存（W1-MAP 摸底）

本文件是 W1（数据导入）第一棒的结论：原版读档 `0043bb30` 在 Unicorn 里建出的整局内存里有什么、从哪个文件来、哪些字节不只取决于输入文件，以及 W1 怎么分棒。
只引用地址、类名（来自 exe 的 RTTI）、大小和数量；不含名单、原版文字或存档内容。逐块的原始数据在 `copy/game-oracle/heapmap/`（已 gitignore）。

标准答案：`copy/game-oracle/222/loaded.state`（W0 闸门，存档 222，4.1.5 简体中文版）。

## 1. 总量

| 项目 | 数值 |
| --- | --- |
| 堆跨度（`0x31000000` 到 brk） | 55.2 MB（55,200,560 字节） |
| 存活块 | 107,171 块；申请 40.5 MB，按分配器容量 52.9 MB |
| 已释放块（空闲表里） | 26,623 块，2.3 MB；其中 1.1 MB 仍留着旧内容（非 0） |
| 堆内覆盖 | 存活块容量 + 空闲块容量 = 堆跨度，无空洞 |
| 存活块的尾部空隙（申请大小到容量之间） | 全部为 0 |
| 堆里的指针 | 约 165 万个指向堆内的 32 位字（15.5 万指向块首，其余指向块内） |
| exe 的 `.data`+`.bss` | 2.67 MB；所有管理器、DATABASE（`0x00d54ec8`）、GAME（`0x00d4a700`）、RANDOM 等都是这里的全局对象，不在堆上 |

结论：整局状态 = **堆（55 MB）+ `.data`（2.7 MB）**，两者互相指。W1 要建的是这两块。

## 2. 堆里有什么

工具：`tools/game-oracle/heapmap.py`（只读快照，2–3 秒）。分类顺序：

1. **数据库对象池**（见 2.1），按槽位里的虚表认类；
2. 块首是某个类的主虚表 → 该类（RTTI 名）；同一虚表按固定步长重复 → 该类的数组；
3. 其余的块按指针图命名：被已命名块的某字段指向，记为 `父>字段偏移`（链表、分页链压成一个名字）；只被 `.data` 指向的记为 `g:<地址>`；以单个 0 结尾的 UTF-16 文本记为 `wstr`。

结果：除 2 个小块（52 字节）外全部有归属。

| 归属 | 块数 | 容量 |
| --- | --- | --- |
| 数据库对象池的页 | 852 | 13.3 MB |
| 有虚表的独立对象 | 44,224 | 5.3 MB |
| 有虚表的数组 | 5,821 | 0.3 MB |
| 按指针图命名 | 51,499 | 30.3 MB |
| 只被 `.data` 指向 | 346 | 1.2 MB |
| UTF-16 文本块 | 4,427 | 0.07 MB |

### 2.1 数据库对象池（`0071d440`）

数据库对象不是一个个 `malloc` 出来的，而是从**按对象大小分开的池**里取：

- `.data` `0x00d54da4` 是池表（以大小为下标，长度在 `0x00d54da8`）。每种大小一个池对象（类 `T_STEP_ARRAY_PAEJ_0CA`，0x28 字节）：+4 页数组，+8 页数，+0x10 每页槽数（= 0x4000 / 大小），+0x14 槽大小，+0x18 空闲槽链表头（空闲槽在 +4 链下一个），+0x1c 空闲槽数，+0x20 已用槽数。
- 每页一次 `malloc(槽大小 × 槽数)`，约 16 KB。池按**大小**而不按类分：同样大小的不同类混在同一页里（例如 0x20 的池里有 PERSON_NAME 和 PLAYER_TYPE，0x28 的池里有 NON_PLAYING_DATA、STARTING_INJURY、COMP_HISTORY）。
- 存档 222：33 种大小，852 页，已用槽 278,051，空闲槽 2,741。
- 新页的空闲链顺序（页初始化 `0071d050`）和取槽顺序决定每个对象落在哪个地址，必须照原版移植。

主要的类（槽数 = 对象个数）：

| 类 | 大小 | 个数 | 类 | 大小 | 个数 |
| --- | --- | --- | --- | --- | --- |
| PERSON_NAME | 0x20 | 215,701 | ACTUAL_PLAYER | 0x16c | 4,827 |
| CITY | 0x44 | 11,351 | NON_PLAYING_DATA | 0x28 | 2,327 |
| STADIUM | 0x4c | 11,123 | ACTUAL_NON_PLAYER | 0x100 | 2,292 |
| PERSON_DATA | 0x14 | 7,154 | TEAM | 0xd0 | 2,126 |
| VIRTUAL_PLAYER | 0x30 | 6,772 | RETIRED_PERSON | 0x38 | 1,921 |
| PLAYING_DATA | 0x50 | 4,861 | CLUB | 0x138 | 1,443 |
| OFFICIAL | 0xe0 | 1,094 | STARTING_INJURY | 0x28 | 1,076 |
| COMP（及各赛事子类，0x11c–0x144 各一页） | 0x68 | 805 | AWARD | 0x60 | 791 |
| NATIONAL_TEAM | 0xe8 | 666 | COMP_HISTORY | 0x28 | 592 |
| NATION | 0x1ec | 230 | STAGE_NAME | 0x40 | 163 |
| ACTUAL_PLAYER_AND_NON_PLAYER | 0x1a4 | 34 | HUMAN_NON_PLAYER | 0x2a4 | 1 |

### 2.2 池外的对象（独立 `malloc`，块首有虚表）

| 类 | 大小 | 个数 | 类 | 大小 | 个数 |
| --- | --- | --- | --- | --- | --- |
| STADIUM_CHOICE | 0xc | 11,007 | TEAM_LAST_TACTICS | 0x4bc | 2,792 |
| FULL_CONTRACT | 0x68 | 6,487 | AWARD_PERSON | 0x30 | 2,102 |
| PLAYER_STATS_INFO | 0x2c | 4,861 | FIXTURE | 0x64 | 1,425 |
| PLAYER_STATS | 0x3c | 3,280 | CLUB_FINANCE_BASE | 0xc | 1,312 |
| T_ARRAY_VRELATIONSHIP_D | 0xc | 3,274 | LOAN_CONTRACT | 0x40 | 564 |
| T_DEL_STEP_ARRAY_PAVFIXTURE_F_04 | 0x10 | 2,928 | HALL_OF_FAME_ENTRY | 0x30 | 500 |
| RESULT | 0x74 | 310 | SI_DATE | 0x14 | 264 |
| TRAINING_ACTIVITY | 0x34 | 193 | CLUB_FINANCE | 0x1e8 | 131 |
| FULL_TRANSFER_OFFER | 0x98 | 138 | TACTICS | 0x3c8 | 29 |

另有约 200 个类各几个到几十个（规则组设置、联赛/杯赛阶段、新闻、过滤规则、报价等），全表见 `copy/game-oracle/heapmap/objects.tsv`。

### 2.3 文本（占堆的三分之一以上）

| 归属 | 容量 |
| --- | --- |
| `T_COMMON_STRING_INTERRED_HEAP_G` 的页（32,772 字节一页，127 页） | 8.0 MB |
| PERSON_NAME +0x10 指向的文本页（20,480 字节一页） | 7.0 MB |
| `.data` `0x00d23320` 起的文本页链 | 4.1 MB |
| `T_COMMON_STRING_GARBAGE_COLLECTED_HEAP_G`、`T_COMMON_STRING_DICTIONARY_G`、`0x00d543f0` 起的页链 | 约 2.2 MB |

这些是游戏自己的字符串驻留和分页机制（类 `T_COMMON_STRING_*`，函数在 `009c5470`–`009c68d0` 一带），页内节点互相指（哈希链）。比赛模块已移植了 STRING 和文本池的一部分（`src/core/string-alloc.js`、`string-pool.js`，P3-E/P3-H），W1 在它们上面扩展。

注意：32,772 字节的页比 32 KB 多 4 字节，按分配器规则（4 KB 以上取 2 的幂）占 64 KB，这一项让堆多出约 8 MB。这是 Unicorn 分配器替身的规则，不是原版 msvcr71 的（见 4.2）。

### 2.4 指针图（摘要）

完整表 `copy/game-oracle/heapmap/edges.tsv`（源类、字段偏移、目标类、指向块首/块内/池槽、次数）。主干：

- 每个表有一个指针数组（`T_DEL_STEP_ARRAY_PAV<类>_J_0DC` +4），逐项指向池槽：PERSON_NAME、CITY、STADIUM、PERSON_DATA、PERSON（VIRTUAL_PLAYER 等）……
- PERSON_NAME +0x18 → NATION；+0x10 → 文本。
- CITY +0x20 → NATION，+0x30 → WEATHER，+0x38 → 一个小块；STADIUM +0x20 → CITY；STADIUM_CHOICE +4 → STADIUM，+8 → NATION。
- VIRTUAL_PLAYER +0xc → TEAM；FULL_CONTRACT +8 → CLUB，+0x5c → 一个 24 字节块。
- CLUB +0x4c、+0x50 → 各一个 984 字节块，+0x54 → 108 字节块；NATION 同样有 +0x4c、+0x50 两个 984 字节块。
- ACTUAL_PLAYER +0x2c → 28 字节块，+0x108 → 小数组；ACTUAL_NON_PLAYER +0x2c → 240 字节块。

### 2.5 `.data` 里的全局对象

`.data` 中块首是主虚表的位置有 7,397 处（大多是类型描述和小静态对象）。与整局状态有关的：GAME `0x00d4a700`，各管理器 `0x00d51438`（AWARD_MANAGER）到 `0x00d548f8`（WEATHER_MANAGER），DATABASE `0x00d54ec8`，RULE_GROUP_MANAGER `0x00d55328`，池表 `0x00d54da4`，RANDOM 与 RANDOM_SEED（`0x00d543f0`、`0x00eeeee8` 附近）。`.data` 里有 1,216 个指向堆的指针（`roots.tsv`）。

### 2.6 启动留下的部分

`tools/game-oracle/heapmap_boot.py` 只跑启动（静态初始化、类注册、替身 KERNEL、各进程槽 1），存 `copy/game-oracle/heapmap/boot.state`：

- 堆 1,278 块 / 1.6 MB：字符串字典（`T_COMMON_STRING_DICTIONARY_G`，0.62 MB）、`0x00eecc70` 的 512 KB 表、垃圾回收文本堆首页、RAW_STRING、属性表、FOLDER 等。其中 1,277 块读档后仍存活，1,233 块内容不变。语言文件 `.ltf` 的文字在这里（原版文字，只能在用户机器上由用户的文件建出）。
- 读档只改 `.data` 的 5,855 字节（GAME、各管理器的表头和计数、RANDOM 状态、临时目录名、池表等），`.data` 的其余部分是启动的结果。
- 所以 W1 的标准答案可以拆成两段：**启动镜像**（`boot.state`）和**读档增量**（`loaded.state` 相对它）。

## 3. 读档的调用树和文件

工具：`tools/game-oracle/heapmap_sites.py` 把 W0 的读档重跑一遍（经 `heavy.sh`，带钩子约 36 分钟），记录每次分配、释放、打开文件和外部输入；在 `0043bb30`、`00749ae0`、`007b0e80`、`007b0730` 的每条 call 指令上挂钩，记下“当前在哪一步”。钩子只读：结束状态与 `loaded.state` 逐字节相同（`same_as_loaded: True`）。`heapmap_load.py` 据此写 `steps.tsv`（每一步留在堆里的块、字节、类）、`opens.tsv`、`outside.tsv`。

### 3.1 读的是存档，不是 `data/db`

读档时数据库**全部来自存档里的 `game_db.dat`**（12.3 MB，内部版本见 DATABASE +0xae），不读 `data/db/people_db.dat`、`server_db.dat`、`client_db.dat`。`data/` 下只读：`db/lang_db.dat`（两次）、`db/pl_hist_index.dat`、`init.cfg`、两个 `.ltf` 语言文件、`match events/events.cfg`、`hall_of_fame.dat`。新开局读 `data/db/*.dat` 是另一条路（`00749ae0` 先找 `game_db`，找不到再找 `server_database`），属于 W2 的新建存档，本次没有走到。

`.cm4` 由原版代码解到临时目录 `temp\<time 十六进制>-<tick 十六进制>\`（W0 里是 `3FCA8480-00018700`），各成员读完即删。

### 3.2 各步留下的内容（存档 222）

`0043bb30` 依次调用（括号内：该步结束后仍存活的块数 / 容量）：

| 调用处 | 被调函数 | 读的文件 | 留下的主要内容 |
| --- | --- | --- | --- |
| 启动（读档之前） | 静态初始化、`00447f20`、各进程槽 1 | `init.cfg`、两个 `.ltf`、锁文件 | 1,281 块 / 1.6 MB：字符串字典和垃圾回收堆的首页、`0x00eecc70` 的 512 KB 表等 |
| `0043bf63` | `0099b730` | `222.cm4` | 解包成员到临时目录（只留 VFS 文件，不留堆块） |
| `0043c171`、`0043c2da` | `009750a0` | `game_info.dat`、`save_game_summary.dat` | 头部信息（不留堆块；`0043c2fa` 另留 1 个 64 KB 块） |
| `0043c34d` | `00749ae0` DATABASE 读取 | `game_db.dat`、`lang_db.dat`、`pl_hist_index.dat` | **53,459 块 / 40.1 MB**（见 3.3） |
| `0043c385` | `007b0e80` RULE_GROUP_MANAGER::load | `rgman\*.dat`（31 个赛事文件等）、`fixtures_*.cmt`、`stadium.cmt` | 31,388 块 / 1.5 MB：赛事、赛程、规则组设置 |
| `0043c3b1` | `008ef950` MATCH_EVENT_HANDLER::load_config | `events.cfg` | 4,586 块 / 0.8 MB |
| `0043c3de` | `006071b0` HUMAN_NON_PLAYER_MANAGER::load | `humans.dat` | 1 块 |
| `0043c416` | `0064f630` NEWS::load | `news.dat` | 49 块：各类新闻对象 |
| `0043c449` | `006d5600`（转会） | `transfer_man.dat` | 987 块：FULL_TRANSFER_OFFER、TRANSFER_OFFER、COOWN_OFFER |
| `0043c48b` | `006963a0` SHORTLIST_MAN | `shortlist_man.dat` | 214 块 / 0.45 MB |
| `0043c4c3` | `005da650` CONTRACT_MANAGER::load | `contract_man.dat` | 60 块 |
| `0043c4fb` | `006126b0`（MANAGER_MANAGER） | `manager_manager.dat` | 1 块 / 128 KB |
| `0043c52b` | `00606530`（名人堂） | `data\hall_of_fame.dat` | 502 块：HALL_OF_FAME_ENTRY |
| `0043c53c` | `006b4980` TEAM_CONTAINER_RECORD_MANAGER::load | `tc_record_man.dat` | 5,030 块 / 3.4 MB：CLUB、NATION 名下的记录块（CLUB +0x4c/+0x50/+0x54） |
| `0043c571` | `006a88d0`（战术） | `tactics_man.dat` | 2,834 块 / 3.5 MB：TEAM_LAST_TACTICS ×2,792、TACTICS |
| `0043c5a9` | `005e1d40` EDIT_SESSION_MANAGER::load | `edit_session_man.dat` | 0 |
| `0043c5de` | `0066d250` REGENERATION_MANAGER::load | `regeneration_manager.dat` | 326 块 |
| `0043c616` | `006df250` WEATHER_MANAGER::load | — | 1 块 / 64 KB |
| `0043c64b` | `005ecfa0` FOG_OF_WAR_MANAGER::load | `fog_of_war.sav.dat` | 0 |
| `0043c683` | `00610d40`（名字表标作 INJURY_MANAGER::save，这里是读） | `injury_manager.dat` | 149 块：RECOVERY |
| `0043c6b8` | `00674d30` SCOUT_MANAGER::load | `scout_man.dat` | 36 块 |
| `0043c6f2` | `006bf870` TRAINING_MANAGER | `training_man.dat` | 245 块 |
| `0043c738` | `005d7d50` AWOL_MANAGER::load | `awol.dat` | 3 块 |
| `0043c76d` | `005d5550` AWARD_MANAGER::load | `award_man.dat` | 2,144 块：AWARD_PERSON 等 |
| `0043c7a5` | `006508f0` NOTES_MANAGER::load | `notes_manager.dat` | 0 |
| `0043c7dd` | `005eb600`（罚款） | `fine.dat.dat` | 3 块 |
| `0043c80a` | `006578a0` PERSON_RECORD_MANAGER::load | `person_record_manager.dat` | 2,328 块 / 0.56 MB：ACTUAL_NON_PLAYER +0x2c 的记录块 |
| `0043c834` | `006a5920` SIMULATED_STATS_MANAGER::create | `sim_stats.dat` | 180 块 |
| `0043c85e` | `00653810` | — | 1,330 块：`.data` `0x00d51bc4`、`0x00d51bd4` 一带（OFFICIAL_MANAGER）下的表 |
| `0043c884` | `005e00e0`（争议） | `dispute.dat` | 1 块 |
| `0043c8aa` | `005e9270` FINANCE_MANAGER::load | `finance_manager.dat` | 32 块 |
| `0043c8d4` | `0061d240` MEDIA_COMMENT_MANAGER::load | `media_comment_manager.dat` | 0 |
| 之后 | `00436750`、`GetTickCount`、`0061c970`、`00996260`（跳过）等 | — | 写 GAME 的字段 |

存档里的 `player_stats.dat`、`*_dt.cmt/*_id.cmt` 历史文件、`match_*.pkm` 在读档时只被移到临时目录（按需再读），不进堆。

### 3.3 DATABASE 读取 `00749ae0` 的各表

每张表由一个约 970 字节的模板函数读：读条数 u32、每条读类型字节 u8，按类型从对象池 `0071d440` 取槽、调构造函数，再调对象的虚函数从流里读字段。表顺序与留下的内容：

| 调用处 | 表函数 | 池（槽大小） | 内容 | 块 / 容量 |
| --- | --- | --- | --- | --- |
| `00749b4d` | `0071d440` | 0x100 | 池表和第一个池 | 4 / 19 KB |
| `00749d29` | `00742600` | 0x60 | AWARD | 8 / 85 KB |
| `00749d43` | `00743220` | 0x44 | CITY | 51 / 0.85 MB |
| `00749d80` | `00742e10` | 0x138 | CLUB（含 CLUB_FINANCE、CLUB_FINANCE_BASE、各类子表） | 6,301 / 0.83 MB |
| `00749dc1` | `00743620` | 0x68 | COMP | 9 / 0.10 MB |
| `00749ddb` | `00743a20` | 0x74 | CONTINENT | 4 |
| `00749df5` | `00743e20` | 0x38 | INJURY | 4 |
| `00749e19` | `00744220` | 0x40 | MEDIA_SOURCE（DATABASE 版本 > 0x24 才读） | 73 |
| `00749e33` | `00744620` | 0x2c | LANGUAGE | 4 |
| `00749e74` | `00744a20` | 0x1ec | NATION（含 STARTING_PLAYER_RECORD_INFO） | 2,060 / 0.28 MB |
| `00749e8e`、`00749ea8`、`00749ec2` | `00744e30` ×3 | 0x20 | PERSON_NAME 三张名字表，连同驻留文本 | 197 / 6.1 MB、486 / 16.2 MB、68 / 2.3 MB |
| `00749edc` | `00745640` | 0x30 | REGION | 4 |
| `00749f1d` | `00745a40` | 0x30 | SPONSOR | 1 |
| `00749f37` | `00745e40` | 0x4c | STADIUM | 55 / 0.92 MB |
| `00749f51` | `00747a40` | 0x34 | STADIUM_CHANGE | 4 |
| `00749f6b` | `00746240` | 0x40 | STAGE_NAME | 1 |
| `00749f85` | `00746a40` | 0xd0、0xe8 | TEAM、NATIONAL_TEAM | 2,294 / 0.74 MB |
| `00749f9f` | `00747e40` | 0x70 | WEATHER | 6 |
| `00749fc3` | `00745230` | 0x20 | PLAYER_TYPE | 1 |
| `0074a004` | `00742a00` | 0x16c、0x100、0x1a4、0xe0、0x30、0x38 …（按类型字节） | 人员：ACTUAL_PLAYER、ACTUAL_NON_PLAYER、OFFICIAL、VIRTUAL_PLAYER、RETIRED_PERSON，连同 FULL_CONTRACT、PLAYER_STATS_INFO、SI_SHORT_DATE 数组 | **38,220 / 4.75 MB** |
| `0074a01e` | `00747630` | 0x14 | PERSON_DATA | 12 |
| `0074a038` | `00747230` | 0x50 | PLAYING_DATA | 27 |
| `0074a052` | `00746e40` | 0x28 | NON_PLAYING_DATA | 9 |
| `0074a06c` | `00746640` | 0x28 | COMP_HISTORY | 3 |
| `0074a0d5` | `00748a20` | 0x28 | STARTING_INJURY | 3 |
| `0074a0f2` | `00748e10` | 0x14 | STARTING_CONFIDENCE | 1 |
| `0074a18a` | `007303c0` | — | 打开 `pl_hist_index.dat` | 0 |
| `0074a1ab` | `007856d0` | — | 人员语言关联（3,301 个小块） | 3,301 / 69 KB |
| `0074a240`、`0074a2b9` | `0072fce0`、`0072e070` | — | `lang_db.dat`：城市、球场、国家、赛事等的本地化名字 | 247 / 5.8 MB |

### 3.4 与现有解析器的关系

- `tools/cm0304_db.py` 读 `data/db/people_db.dat`（版本 145），靠名字头定位记录，只导出球员的部分字段；**不读存档里的 `game_db.dat`**，也不覆盖俱乐部、赛事、城市等表的全部字段。W1 不能直接沿用它做按原版布局的导入，只能用来交叉核对（球员属性、俱乐部归属）。
- `tools/cm0304_pkm.py extract` 能把 `.cm4` 拆成成员文件（本次用它列出了 140 个成员，`copy/game-oracle/heapmap/cm4-222/`）；`read_pkm` 只解比赛归档。
- 结论：W1 的解析器要**照 `00749ae0` 下各表函数和各类的虚读函数移植**（字段顺序、版本门都由函数决定），而不是按现有解析器的格式推测。原版的“读一个对象”就是“构造 + 虚函数读流”，移植后直接写进原版布局的内存，没有中间格式。

## 4. 哪些字节不只取决于输入文件

### 4.1 实验：换掉所有非文件输入再读一次

`heapmap_sites.py --variant perturbed`：`time()` 改为晚 400 天又 5 小时，tick 从 7,777,777 起，内存状态报 100 MB 可用（W0 是 768 MB），其余不变。两次读档的分配次数和顺序完全一样（223,766 个事件一一对应），但从第 2,020 个事件起**地址整体错开**：

- 解包 `.cm4` 的 `0099b350` 按 `GlobalMemoryStatus`（`009b06d0` 取可用物理内存 MB 数）决定缓冲区大小：W0 是 393,216 字节，改后 102,400 字节。缓冲区用完释放，但它占用的堆末尾不同，之后每个新块的地址都跟着移动（堆末 52.6 MB → 52.1 MB）。

所以比较要按分配顺序配对（`heapmap_cmp.py` 的 `pair_blocks` + `compare_relocated`：块按分配次序配对，指针按“目标块的配对 + 同一偏移”换算后再比，指针允许出现在任意字节偏移，因为有的记录是紧凑排列的）。反向对照：同一状态自配对 0 差异；把 FULL_CONTRACT +8 的俱乐部指针改指下一个 CLUB 槽、并改 +0x30 一个字节，报出 3 个字节、都在 FULL_CONTRACT。

换算指针（约 207 万处）之后仍不同的：

| 位置 | 不同字节 | 来源 |
| --- | --- | --- |
| `.data` GLOBAL_RANDOM `0x00eee510`（2.5 KB） | 624 个字 | 启动时 `RANDOM::RANDOM`（`00982870`）用 `srand(time())` 再 `rand()` 播种；读档**不**覆盖它 |
| WEATHER_MANAGER +0x18 指向的 64 KB 块（`0x00d54910`） | 41,095 | WEATHER_MANAGER::load 不读文件，按 GLOBAL_RANDOM 生成 |
| SHORTLIST_MAN +0x68（`0x00d53358`）的 CLUB 指针表（6,000 字节） | 4,102 | 顺序随 GLOBAL_RANDOM 变（同一批俱乐部，次序不同） |
| 临时目录名（FOLDER 的路径文本 11 块、`0x00d55330` 下 2 块、`.data` RAW_STRING `0x00eedc54`） | 约 200 | 目录名 = `time()` 十六进制 + tick 十六进制 |
| FILE_TYPE +0x5c（2 块） | 6 | 文件日期：`_stat`/`_findfirst` 的时间经 `localtime`（`0097ff20`）转成日期 |
| GAME +0xb4（`0x00d4a7b4`）、HUMAN_NON_PLAYER +0x140 下的块 +4、`0x00d4a400`、`0x00d4bf48`/`0x00d4bf64` | 各几字节 | `GetTickCount`（GAME 读档末尾存 tick/1000） |
| `localtime` 的结果缓冲（36 字节，替身分配） | 9 | 替身本身 |
| COMP_TO_SETUP 数组、一个 ACTUAL_NON_PLAYER +0x70 | 7 | 未查明：值像指向块内非对齐位置的指针，可能是配对规则没覆盖的指针（例如指向已释放块） |

RANDOM `0x00d53ecc`（比赛和日常用的随机数）两次相同：读档从存档恢复它。

### 4.2 分配器本身

- 地址由 Unicorn 里的**分配器替身**（`gamevm.py GameVM.alloc/free/_realloc`）决定，不是 msvcr71 的真实堆：16 字节对齐；4 KB 以内按 16 字节分级，以上取 2 的幂；按容量分级的空闲表，后进先出；复用时清零；`realloc` 容量不变时原地，末块可原地增长，否则新分配再拷贝。
- 替身也会分配：每次 `fopen` 一个 0x20 的 FILE 块（`fclose` 释放；读档结束时锁文件仍开着，所以有一个存活）；`localtime` 第一次分配 0x24 的结果缓冲。
- 堆的第一块地址、启动的分配顺序都影响之后的每个地址。

W1 的 JS 内存要**照这个替身实现分配器**（比赛模块的 `src/core/mem.js` 是只增不减的分配器，不能直接用），并在同样的时刻做替身的那两种分配；这样地址才能和标准答案逐字节相同。若改用别的分配器，只能用 4.1 的按序配对比较，而且还有少数指针需要逐个确认（见 4.1 表最后一行）。

### 4.3 未初始化和填充字节

- 存活块尾部空隙全为 0（107,171 块全部检查）。新块总是清零的，所以“没写过的字段”在标准答案里是 0，JS 也清零即可。
- 已释放块保留旧内容（1.1 MB 非 0）：比较时不比，但如果原版之后读到这些块（被重新分配时已清零，不会读到），也不影响。
- 比赛模块遇到过“栈上残留被拷进堆的填充字节”（历史记录的填充，`readcheck.py` 的规则）。读档里同样可能出现：结构体在栈上组装再整块拷进对象时，填充字节带着栈上旧值。本次没有单独测出它们（扰动实验里没有出现这类差异，因为两次的栈历史相同）。各棒对比时若遇到“只在填充字节上的差异”，照比赛模块的做法按函数地址写规则排除，不放宽比较本身。

### 4.4 结论：JS 重建能做到多精确

1. **只取决于输入文件和分配器的部分（绝大多数）可以逐字节相同**：数据库各表、规则组、各管理器、文本驻留结构，只要分配器和替身分配照 4.2 做。
2. **取决于时间和 tick 的少数字段**：JS 用和 Unicorn 同样的固定值（`FIXED_TIME`、tick 起点 100000、每次 +16）即可逐字节相同；真玩时换成真实时间，这些字段就会不同（与原版在真机上一样）。
3. **取决于内存状态的缓冲区大小**：JS 报和 Unicorn 同样的内存状态（768 MB 可用），地址就相同。
4. **GLOBAL_RANDOM** 由时间播种：同上，固定时间则一致。它影响天气表和一个俱乐部次序；是否还影响推进一天，需要在 W2 查（见第 7 节）。

## 5. 比较方法（W1 的验收工具）

`tools/game-oracle/heapmap_cmp.py A.state B.state`：逐块比较，规则：

1. 两边的存活块表必须相同（地址和申请大小）；
2. 存活块内每个字节都比（字段、对齐填充，全部）；
3. 存活块的尾部空隙两边都必须是 0；
4. 已释放的块是“死的”，内容不比，只计数；
5. `.data` 逐字节比，可用 `--ignore-data lo:hi` 排除运行库自己的数据；
6. 差异按所在对象归类：池槽按槽里的类、数组按元素，报“类 +字段偏移: 次数”。

反向对照（`--check`）：在一个 CLUB 槽 +0x5c、一个空闲块、一个尾部空隙和 `.data` 日期字节各植入 1 字节：CLUB 那处报为 `CLUB +0x5c:1`，尾部空隙和 `.data` 都报出，空闲块只计为“死块不同”；未改动的状态报相等。通过。

`heapmap.py --check`：把一个对象的虚表换成另一个类、在一个文本块里植入指针，两处都被分类结果反映；同一状态分类两次结果相同。通过。

## 6. W1 分棒建议

### 6.1 总体做法

- **标准答案按步切开。** 新做一个“分步快照”工具：照 `heapmap_sites.py` 的办法在 `0043bb30` / `00749ae0` / `007b0730` 的 call 指令上挂钩，在每一步返回后存一次状态（只存相对上一步变化的块，约 40 份）。每棒只需把“上一步之后的状态”交给 JS，跑自己那一步，与“这一步之后的状态”比。这样各棒互不等待，也不用每次从头读档。
- **JS 内存** 新建 `src/game/`（或类似）下的整局内存：堆从 `0x31000000` 起，分配器照 4.2；`.data` 段从用户自己的 `cm0304.exe` 映射初值（比赛模块 `quick-run.js` 已这样取代码段），再叠加启动结果。
- **移植粒度** 照比赛模块：逐函数移植、台账（`tools/game-oracle/` 下新建，格式同 `port-ledger.tsv`）、分步对比通过后再做 fn-verified 五条。数据库表函数是同一模板的 29 个实例，先移植模板和一个实例，其余按“构造 + 虚读函数”逐类补。
- **验收方法**：`heapmap_cmp.py` 的规则（地址一致时直接比；不一致时按序配对比），差异报到“类 +偏移”。

- **工作量**：`heapmap_calls.py` 对读档计调用（不含启动）：执行了 **1,693 个原版函数，344 KB 代码**；其中 85 个已在比赛台账里，391 个也出现在 W0 推进一天的台账里（共用的流、字符串、容器、日期函数）。最热的是流读取：`FILE_STREAM` vf5 `00974a30` 和 `DATA_STREAM` vf6 `009746d0` 各 1,057 万次，`read_u16` 410 万、`read_u8` 379 万、`read_u32` 234 万，文本的 `009c68d0` 370 万，对象池 `0071d440` 27.8 万次（= 已用槽数）、新页 `0071d050` 852 次（= 页数）。29 个表函数各约 970 字节、各调用 1 次（PERSON_NAME 的 `00744e30` 3 次）。
  - 各步各自用到多少函数的分摊表本次只有粗略版（`load-calls-v1.tsv`）：W0 的 `calltrace.CallCounter` 在兄弟调用 esp 相同时不出栈，会把下一个兄弟调用记到上一个根名下（见第 7 节）。`heapmap_calls.py` 里的 `StepCounter` 改正了这一点，但因 `heavy.sh` 队列等待，本棒没有重跑；W1-A 开工时先重跑一次（约 10 分钟）得到 `load-calls.tsv`，按步分摊函数后再细化 6.2 的分棒。

### 6.2 分棒（每棒约 1–2 小时；括号内是该步在存档 222 留下的块数 / 容量）

| 棒 | 内容 | 主要原版函数 | 比较 | 依赖 |
| --- | --- | --- | --- | --- |
| W1-A 底座 | 分步快照工具（Python）；JS 整局内存：分配器照 4.2、替身分配（FILE 0x20、tm 0x24）、`.data` 映射；JS 版比较器（规则同 `heapmap_cmp.py`）；VFS 和固定时间/tick/内存状态 | 无原版函数 | 反向对照：植入错误报出、未改动不误报；JS 分配器对同一分配序列给出与替身相同的地址（用 `sites-base.pkl` 的 22 万个事件回放） | — |
| W1-B 启动镜像 | 静态初始化里改状态的部分、类注册 `00447f20`、各进程槽 1（GAME 的槽 1 读 `init.cfg` 和 `.ltf`，占启动大部分时间）；建出 1,278 块和 `.data` | 静态初始化表 `0xd09000`（2,391 项，多数只是给全局对象填虚表）、`00447f20`、各管理器槽 1 | 与 `boot.state` 比 | A；文本部分依赖 C |
| W1-C 文本 | STRING / RAW_STRING、`T_COMMON_STRING_*` 驻留堆、字典、垃圾回收堆、分页链（扩展 `string-alloc.js`/`string-pool.js`） | `009c5470`–`009c68d0` 一带、`0097f010` 等 | 先用单元用例（从分步快照截取），再随 D/E 整体比 | A |
| W1-D 流和存档包 | FILE_STREAM / DATA_STREAM 读、FOLDER / FILE_NAME / FILE_TYPE、`.cm4` 解包 `0099b730`→`0099b350`（缓冲区大小取内存状态）、临时目录命名 | `00974xxx`、`00975390`、`009750a0`、`0099b730` | `0043bf63` 一步之后的状态和 VFS | A、C |
| W1-E 对象池和小表 | 池 `0071d440` / 页初始化 `0071d050`、表模板、AWARD、CONTINENT、INJURY、MEDIA_SOURCE、LANGUAGE、REGION、SPONSOR、STADIUM_CHANGE、STAGE_NAME、WEATHER、PLAYER_TYPE、PERSON_DATA、PLAYING_DATA、NON_PLAYING_DATA、COMP_HISTORY、STARTING_INJURY、STARTING_CONFIDENCE | 3.3 表中对应行 | 每张表一步 | C、D |
| W1-F 地理与俱乐部 | CITY（51 / 0.85 MB）、STADIUM（55 / 0.92 MB）、NATION（2,060 / 0.28 MB）、COMP（9）、CLUB（6,301 / 0.83 MB，含财务子对象） | `00743220`、`00745e40`、`00744a20`、`00743620`、`00742e10` 及各类虚读函数 | 每张表一步 | E |
| W1-G 名字表 | PERSON_NAME 三张表（6.1 + 16.2 + 2.3 MB，绝大部分是驻留文本） | `00744e30`、PERSON_NAME 的虚读函数 | 三步 | C、E；最吃文本驻留的正确性 |
| W1-H 人员 | 人员表 `00742a00`（38,220 块 / 4.75 MB：球员、非球员、官员、虚拟球员、退役人员，合同、统计信息、日期数组）；TEAM / NATIONAL_TEAM `00746a40`（2,294 块） | 人员各类的虚读函数（类型字节 0–9 分支） | 两步；可能要分两棒（球员一棒、其余一棒） | E、F、G |
| W1-I 本地化与收尾 | `lang_db.dat`（`0072fce0`、`0072e070`，5.8 MB）、`pl_hist_index.dat`（`007303c0`）、人员语言关联 `007856d0`、`00749ae0` 剩余部分 | 同左 | 三步，之后整个 DATABASE 一步（`0043c34d`）整体比 | F、G、H |
| W1-J 规则组和赛事 | RULE_GROUP_MANAGER::load `007b0e80`：设置 `007aff50`、`load_rule_groups` `007b0730`、COMP_MANAGER::load `007d0dd0`（27,997 块）、赛事文件 `007aa150`、赛程 | 同左 | 各子步 | I（规则组引用数据库对象） |
| W1-K 比赛事件配置 | MATCH_EVENT_HANDLER::load_config `008ef950`（6.2 KB 的大函数）+ `events.cfg` | 同左 | 一步 | C、D |
| W1-L 大管理器 | TEAM_CONTAINER_RECORD_MANAGER（5,030 / 3.4 MB）、战术 `006a88d0`（2,834 / 3.5 MB）、PERSON_RECORD_MANAGER（2,328）、AWARD_MANAGER（2,144）、转会 `006d5600`（987） | 同左 | 各一步 | I、J |
| W1-M 小管理器 | 其余 20 个左右（新闻、合同、候选名单、经理、名人堂、再生、天气、伤病、球探、训练、AWOL、笔记、罚款、模拟统计、`00653810`、争议、财务、媒体评论、人类经理）和 `0043bb30` 读完之后的收尾（GAME 字段、`0061c970` 等） | 同左 | 各一步，最后整份 `loaded.state` | L |
| W1-N 验收 | 从用户文件在 JS 里完整读档，与 `loaded.state` 整体 0 差异（规则见第 5 节）；第二个存档；与 `tools/cm0304_db.py` 交叉核对球员属性和俱乐部归属；浏览器里的内存和耗时 | — | 整体 | 全部 |

E–I 可以在 D 之后分两三路并行（各自只碰自己的表函数），J、K 与 I 并行。

### 6.3 浏览器的内存和耗时

- **内存**：堆跨度 55 MB（存档 222；更大的数据库规模会更大，按人数大致线性）+ `.data` 2.7 MB，用一个 `Uint8Array` 足够；预留增长空间（W0 推进一周后堆约 53–54 MB）。桌面浏览器没有问题。存进浏览器本地存储（G4）时压缩后约 12–13 MB（与 `loaded.state` 的 zlib 大小相当）。
- **耗时**：原版读档在 Unicorn 里 260 秒（约 50 亿条指令的量级），其中大头是文本：启动时 `.ltf` 的 675 万次 `fgetwc`，读档时 380 万次 `__RTDynamicCast`、54 万次 `wcscoll`、18 万次 `bsearch`。逐函数移植的 JS 按比赛模块的经验（逐字节 DataView 访问）估计在几秒到二十秒之间；只在首次导入存档时付出，之后从本地存储恢复内存镜像。
- **风险**：如果首次导入太慢，先在 W1-N 量出来再优化热点（文本驻留的哈希、按字节读流），不要提前改布局。

## 7. 未解决的问题

1. **启动镜像怎么来**（W1-B）：启动时 2,391 个静态初始化加各进程槽 1，建出 `.data` 大部分内容和 1.6 MB 堆。全部移植工作量不小；也可以只移植“写了状态的部分”。需要先量出静态初始化里真正改状态的有多少（本次没量）。
2. **GLOBAL_RANDOM 是否影响推进一天**：读档后它仍是启动时按时间播种的状态。若推进一天时也用它，那么 W2 的逐位对比需要和 Unicorn 用同一固定时间，真实游戏里每次开档的结果都会不同（与原版一致）。
3. **新开局**读 `data/db/*.dat`（版本 145）是另一条路，本次没有走到；第二阶段的 2026 数据包也走那条路。W1 的表函数可以复用，但入口和版本门要另做一次对照。
4. **只测了存档 222**（较小的数据库：4,827 名球员，1,443 个俱乐部）。数据库规模选项更大的存档会让表更大、可能走到不同的版本门；W1-N 要再测一个大存档。
5. 第 4.1 节最后一行的 7 个字节没有查明来源。
6. 栈上残留进入堆的填充字节本次没有单独测出（见 4.3），需要在各棒对比时留意。
7. **W0 工具的一处归属错误**：`tools/game-oracle/calltrace.py` 的 `CallCounter._block` 只在 esp 严格更高时出栈（`esp > st[-1][0]`）。一个根返回后，调用者紧接着以相同 esp 调用的兄弟函数仍算在这个根名下，调用次数本身不受影响。对 W0 的 `calls.tsv` 影响可能有限：那里的根是各进程的槽函数，各自由 Python 以同一 esp 调起，后一个根会压在前一个之上；受影响的是同一 esp 下的非根调用，例如 KERNEL 的投递 `009984b0` 及其下层会记到上一个进程名下（未核实具体数量）。应改成 `>=`（本棒没有改共享文件，自己的 `heapmap_calls.py` 用子类改了）。需要协调者决定是否修 `calltrace.py` 并重算 `w0-ledger.tsv` 的子系统归属。
8. `opens.tsv` 里的“打开者”取自栈上扫描到的返回地址，偶尔会是陈旧的返回地址，只作参考；各步的文件归属以 `steps.tsv`（call 钩子）为准。

## 8. 文件和命令

新增（未提交）：

- `tools/game-oracle/heapmap.py`：读快照分类、指针图、对象表；`--check` 反向对照。
- `tools/game-oracle/heapmap_cmp.py`：按规则比较两个状态；`pair_blocks` / `compare_relocated` 按分配顺序配对比较；`--check` 反向对照。
- `tools/game-oracle/heapmap_sites.py`：带分配和步骤钩子重跑读档（经 `heavy.sh`，约 36 分钟）；`--variant perturbed` 换掉非文件输入。
- `tools/game-oracle/heapmap_load.py`：由分配记录写每一步的内容、打开的文件、外部输入。
- `tools/game-oracle/heapmap_boot.py`：只跑启动，存 `boot.state`。
- `tools/game-oracle/heapmap_calls.py`：带调用计数重跑读档，按步统计执行的原版函数。

```sh
H=/private/tmp/claude-501/s/899991667832/heavy.sh
copy/venv-oracle/bin/python -I tools/game-oracle/heapmap.py [--check]          # 2–3 s，只读快照
copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_cmp.py --check
$H copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_sites.py --save 222 [--variant perturbed]
copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_load.py
$H copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_boot.py
$H copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_calls.py --save 222
```

`copy/game-oracle/heapmap/` 下的数据：`blocks.tsv`（每块地址、大小、归属、分配处、当时打开的文件、阶段）、`labels.tsv`、`objects.tsv`、`edges.tsv`、`roots.tsv`、`sites.tsv`、`files.tsv`、`steps.tsv`、`opens.tsv`、`outside.tsv`、`perturbed-diff.json`、`summary.json`、`boot.state`、`sites-*.pkl`、`run-perturbed/loaded.state`、`cm4-222/`（存档成员）。
