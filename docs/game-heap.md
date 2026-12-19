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
3. 存活块的尾部空隙（申请大小到容量之间）两边必须逐字节相同（W2-SLK，2026-12-19 改）。原来要求两边都是 0；但 realloc 在容量不变时缩小，只改大小、不清尾部（原版替身 `gamevm._realloc` 和 `game-mem.js` 都这样），所以第 226 天的起点就有 3 个块的尾部不是 0（`docs/game-day.md` 13.4）。现在尾部仍然要比，只是对照另一边而不是对照 0：`slack_differs` 是尾部不同的块数（每块一行 `first`，写第一个不同的字节，格式 `地址 标签 slack +块内偏移: a != b`），参与 `equal`；`slack_nonzero [a, b]` 仍是各边尾部非 0 的块数，只作信息，不参与 `equal`；
4. 已释放的块是“死的”，内容不比，只计数；
5. `.data` 逐字节比，可用 `--ignore-data lo:hi` 排除运行库自己的数据；
6. 差异按所在对象归类：池槽按槽里的类、数组按元素，报“类 +字段偏移: 次数”。

反向对照（`--check`）：在一个 CLUB 槽 +0x5c、一个空闲块、一个尾部空隙和 `.data` 日期字节各植入 1 字节：CLUB 那处报为 `CLUB +0x5c:1`，尾部空隙（`slack_differs 1`）和 `.data` 都报出，空闲块只计为“死块不同”；未改动的状态报相等；两边在同一尾部植入相同的非 0 字节，报相等（`slack_differs 0`、`slack_nonzero [1,1]`）。通过。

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

### 6.2.1 按步分摊的工作量（W1-A 重跑 `heapmap_calls.py` 后细化）

`load-calls.tsv`（`StepCounter`，兄弟调用出栈已改正）：读档执行 1,693 个函数、336 KB 代码，与 W1-MAP 的总数相同。一个函数被几步共用时，只记在**最先执行它的那一步**（按读档顺序：`0043bb30` 的各调用按地址，`00749ae0`、`007b0e80`、`007b0730` 在原处展开；`GAME:load` 是各步之间读档函数自己的代码，最先运行）。这就是移植顺序下每棒真正要新写的量。工具 `tools/game-oracle/w1a_legs.py`。

| 棒 | 新函数 | 新代码 KB | 执行到的全部函数 / KB |
| --- | --- | --- | --- |
| C+D（`GAME:load` 本身 210 个 / 29.3 KB，加 `.cm4` 解包、头部） | 231 | 32.7 | 231 / 32.7 |
| E（`00749ae0` 本身 98 个 / 15.5 KB，池、各小表各 2–10 个） | 160 | 38.1 | 238 / 46.1 |
| F（CLUB 33 个 / 7.6 KB，NATION 12，CITY/STADIUM/COMP 各 3–4） | 56 | 15.4 | 103 / 20.4 |
| G（名字表） | 4 | 1.2 | 41 / 5.5 |
| H（人员 `00742a00` 114 个 / 19.7 KB，TEAM 12 个） | 126 | 22.8 | 186 / 29.2 |
| I（`lang_db` 的 `0072e070` 134 个 / 22.4 KB） | 139 | 23.8 | 242 / 34.7 |
| **J 规则组和赛事** | **640** | **109.4** | 825 / 129.7 |
| K（比赛事件配置） | 17 | 8.0 | 94 / 15.3 |
| L（战术 49、AWARD_MANAGER 40、TCR 24、转会 18、PRM 10） | 141 | 37.5 | 301 / 55.1 |
| M（NEWS::load 42 个 / 15.2 KB 最大；训练 41、球探 23、`00653810` 20、再生 14，其余 1–7） | 179 | 47.6 | 383 / 71.0 |

与 6.2 的估计相比：

1. **J 占读档代码的三分之一**，一棒做不完，拆成四棒：J1 设置 `007aff50`（301 个 / 34.6 KB，最大的一块）；J2 `load_rule_groups` 本身 + `007d5000` + `007a6990`（103 个 / 20.4 KB）；J3 COMP_MANAGER::load `007d0dd0`（112 个 / 34.3 KB）；J4 赛事文件 `007aa150` + `007f9e00`（122 个 / 19.2 KB）。J1 不依赖数据库的表，可以和 E–I 并行。
2. **G 名字表几乎不新增函数**（4 个），它的难点全在文本驻留（C）；G 可以并入 C 之后的第一棒，或与 E 合做。
3. **I 的 `0072e070` 单独就是一棒**（134 个），与 H 的分量相当。
4. **C+D 合计 231 个**：`GAME:load` 在各步之间先执行，流、字符串、容器、文件名等共用函数都最先出现在这里，C 和 D 的分界按函数地址段而不是按步。
5. M 拆两棒：M1 NEWS::load、训练、球探、再生（120 个 / 31.9 KB）；M2 其余小管理器和读档收尾（59 个 / 15.7 KB）。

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

## 8. W1-A 底座（已建）

W1-A 只建工具和 JS 底座，不移植原版函数。各部分和后续各棒的用法如下。

### 8.1 状态文件格式 CMGS（Python 和 JS 都能读）

`tools/game-oracle/gstate.py` 定义，`src/game/game-state.js` 读写。文件 = zlib(`CMGS` + 版本 + JSON 头 + 二进制负载)。一条记录是完整状态（full）或相对上一条的变化（delta）；完整状态就是“相对空状态的变化”，所以两种记录用同一个函数应用。记录里有：四个区域（`.data`、堆、栈、TEB）变化的字节段（16 字节粒度）、分配器（存活块表的增删、各容量的空闲表按原顺序全量、brk、live）、替身的计数（tick、rand、tm 缓冲地址、find 句柄）、打开的文件（FILE 地址、路径、模式、位置、缓冲）、文件覆盖层（解包和写出的文件）和自由格式的 `meta`。

### 8.2 分步快照 `w1a_steps.py`

照 `heapmap_sites.py` 的办法在 `0043bb30`、`00749ae0`、`007b0e80`、`007b0730` 的 call 指令上挂只读钩子。只读的通用助手（同一函数里从两处以上调用的被调函数：字符串、文件名、流读取）不切开，它们的改动并入下一条记录。每个切开的调用记两次：

- `pre`：到达 call 指令时（这一步的输入），meta 里有 ecx、esp、栈上 6 个参数、被调函数（间接调用在运行时解出目标）；
- `post`：以同一 esp 到达返回地址时（这一步的输出），meta 里有 eax 和对应 `pre` 的编号。

第 0 条 `start` 是第一次调用读档时的完整状态（启动、替身 KERNEL、`w0.load` 自己建的文件夹和文件名对象）；最后一条 `end` 是读档循环结束后的状态，即 `loaded.state`。输出在 `copy/game-oracle/steps/<存档>/`：`NNN.cmgs` 和 `index.json`（每条的种类、所在步骤函数、call 地址、被调函数、第几次读档调用、寄存器、新增/释放的块数、改动字节数）。

自检（结果写在 `index.json` 的 `result`）：

- 每写一条，立即从文件读回、叠加到回放状态上，与此刻机器的状态逐项比较（`gstate.same`：四个区域逐字节、存活块表、空闲表顺序、计数、文件、覆盖层）；
- 全部记录从头回放，与 `copy/game-oracle/222/loaded.state` 逐项相同，`heapmap_cmp.compare` 也报相等；
- 第 0 条与 `heapmap/boot.state` 的差别（`w0.load` 的三个小块）；
- 新建机器在运行任何代码之前的 `.data` 与 exe 文件里 `.data` 节（补零到虚拟大小）的差别，这是 JS 从用户 exe 映射 `.data` 的依据。

结果见 8.6。

### 8.3 JS 整局内存 `src/game/`

| 文件 | 内容 |
| --- | --- |
| `game-mem.js` | `GameMem`（继承 `src/core/mem.js` 的 `Mem`，只复用字节访问、段和视图；`Mem` 本身没改，比赛引擎仍是只增不减的分配器）。堆从 `0x31000000` 起，缓冲按需翻倍（地址不变），分配器照 4.2 的替身逐条移植：`capacity`、末尾释放先用、复用时清零整个容量、`realloc` 的三种情况（同容量原地且不清零、末块原地增长、否则新块拷贝再释放）。`.data` 从用户自己的 `copy/CM0304-MC/cm0304.exe` 映射（浏览器里由调用者传 exe 字节），也可映射 `.rdata`；`GameMem.fromState` 从状态建内存（可带栈和 TEB）。 |
| `game-state.js` | CMGS 解码（node 用 zlib；浏览器用 `inflateAsync`/DecompressionStream）、应用记录、`replaySteps(目录, 到第几条)`、`encodeFull`、`stateOf(内存, 环境)`、`sameState`。 |
| `game-cmp.js` | 比较器，规则与 `heapmap_cmp.compare` 相同（第 5 节），输出字段和文字也相同；标签取自 `heapmap.py` 对 `loaded.state` 的分类（池槽按槽里的类、数组按元素报偏移）。 |
| `game-env.js` | VFS（路径折成小写的 `c:\cm0304\…`，底层只读：node 用 `copy/CM0304-MC`，浏览器用提供者对象；覆盖层存写出、解包、删除）和替身：`fopen` 取 0x20 的 FILE 块（读不存在的文件不取）、`fclose` 释放、EOF 写进 FILE+0xc、`localtime` 第一次取 0x24 的结果块；固定的时间 `FIXED_TIME`、tick 起点 100000 每次 +16、`GlobalMemoryStatus`（768 MB 可用）、`GetSystemInfo`、键盘布局、msvcr71 的 rand。测试直接从 `gamevm.py` 源码读这些常数比对，两边不会漂移。 |

四个模块都是 IIFE + `module.exports` 双出口，浏览器全局名 `CMGameMem`、`CMGameState`、`CMGameCmp`、`CMGameEnv`（测试在无 `require` 的 vm 上下文里加载过）。

### 8.4 导出 `w1a_export.py`（不跑原版）

写 `copy/game-oracle/w1a/`：`loaded-222.cmgs`、`boot.cmgs`、`alloc-222.cmgs`（`sites-base.pkl` 里启动加读档的 223,043 个分配/释放/realloc 事件）、`labels-222.cmgs`（107,171 块的标签，池页按槽给类）、`planted-222.cmgs` 和 `planted-222-py.json`（在 `loaded.state` 上植入 6 处错误后 Python 比较器的报告）。

### 8.5 测试（`src/test/game-*.test.js`，无 `copy/` 数据时跳过）

- `game-mem.test.js`：容量规则、复用顺序和清零、`realloc` 各分支、堆增长不搬地址、视图共用一个堆、`Mem` 仍是只增不减；`.data` 映射；**回放 223,043 个事件，每次分配和 realloc 的地址都与替身相同，结束时 brk、存活块表、空闲表（含顺序）、live 都与 `loaded.state` 相同**；反向对照：把复用顺序改成先进先出，回放立即报出；浏览器全局名。
- `game-cmp.test.js`：`loaded` 自比相等（状态和由它建的 `GameMem` 两种视图）；JS 侧植入 CLUB 池槽 +0x5c、FULL_CONTRACT +0x31、TEAM_LAST_TACTICS 尾部空隙、缺一个 STADIUM_CHOICE 块、`.data` 日期字节、一个空闲块，分别报为 `CLUB +0x5c:1`、`FULL_CONTRACT +0x30:1`（行内偏移 +0x31）、`slack_differs 1`（`slack_nonzero [0,1]`，`first` 里有 `TEAM_LAST_TACTICS slack` 一行）、`blocks_only_a 1`、`.data 0x00d54f9c`、死块计数，忽略区间生效；两边尾部相同的非 0 字节报相等，一边多一个尾部字节或同一字节值不同都报 `slack_differs 1`（W2-SLK）；Python 植入的同一组错误，JS 报告与 `heapmap_cmp.compare` 的逐字段相同（含 `slack_differs`、`first` 文字和标签顺序）。
- `game-state.test.js`：`loaded` 经 `GameMem` + `GameEnv` + CMGS 往返后逐项相同；反向对照（改一个堆字节、tick、覆盖层，三处都报出）；替身的 FILE 和 tm 块确实在原版堆里；分步记录回放到 `loaded`。
- `game-env.test.js`：常数与 `gamevm.py` 一致；时间、tick、rand、内存状态；文件的打开、读、EOF 标志、关闭后 FILE 块复用、写出进覆盖层、`_stat`、`_findfirst`；用户游戏目录大小写不敏感。

### 8.6 结果

存档 222（`copy/game-oracle/steps/222/index.json` 的 `result`，日志 `copy/game-oracle/steps-222.log`）：

| 项目 | 结果 |
| --- | --- |
| 挂钩的 call 指令 | 124 处（四个步骤函数里去掉通用助手和 ≤200 字节的小函数后） |
| 记录 | 316 条：`start` 1、`pre` 157、`post` 157、`end` 1；没有配不上 `post` 的 `pre`。第一次读档调用（参数 1）只做了 2 步，几乎全部步骤在第二次调用里；赛事文件 `007aa150` 在循环里调用 51 次，每次一对 |
| 文件 | 46 MB（打开着的文件缓冲只在变化时存；第一版每条都存 12 MB 的 `game_db.dat`，233 MB） |
| 耗时 | 1,697 秒（带钩子的 Unicorn 本身变慢，快照只占 11 秒），经 `heavy.sh` |
| 每条写入后读回与机器比较 | 316 条全部相同 |
| 全部回放 vs `loaded.state` | 逐项相同（`exact_differs: []`），`heapmap_cmp` 相等（0 块、0 字节、尾部空隙 0、死块 0、`.data` 0） |
| 反向对照（`--check`，`copy/game-oracle/steps-222-check.json`） | 在最后一条改堆的记录里改 1 个堆字节：报 `mem.heap`、`live_bytes 1`；最后一条改 1 个 `.data` 字节：报 `mem.data`、`data_bytes 1`；未改动：相等。注意：植入在较早记录里的字节可能被后面的记录覆盖，所以植入点选最后改堆的那条 |
| 第 0 条 vs `boot.state` | 多 4 个块（`w0.load` 的文件夹 0x10、存档名 4 字节、文件名对象 0x40，以及文件名构造时的一个 1,000 字节块），其余块内容不变，`.data` 0 差异 |
| 新建机器的 `.data` vs exe 的 `.data` 节 | 0 字节不同：JS 从用户 exe 映射 `.data` 就是原版运行前的初值 |
| JS 分配器回放 `sites-base.pkl` 的 223,043 个事件 | 129,678 次分配、46,163 次释放、47,202 次 realloc 的地址全部与替身相同；结束时 brk `0x344a4b30`、存活块表、空闲表顺序、live 都与 `loaded.state` 相同 |
| JS 比较器 vs Python 比较器 | 同一组植入（CLUB +0x5c、FULL_CONTRACT +0x30、尾部空隙、空闲块、`.data` 日期、缺 STADIUM_CHOICE 块）的报告逐字段相同 |

做法上的两处修正（第一、二次运行发现）：

1. `post` 的判定原来要求 esp 与 call 时相同，漏掉了被调函数自己弹参数的情况（thiscall/stdcall；`.cm4` 解包 `0099b730` 还按值传了一个 54 字节的结构，返回时 esp 高 0x50）。改为 esp 在 call 时的值到其上 0x200 之间。
2. 循环里被反复调用的小助手（字符串、文件列表，`009c9640`、`0079e100`、`00980740` 等）第一版各切出几十对记录（559 条），改为不切开。

### 8.7 后续各棒怎么用

```js
const GS = require('../game/game-state.js');
const { GameMem } = require('../game/game-mem.js');
const { GameEnv } = require('../game/game-env.js');
const { compare, loadLabels } = require('../game/game-cmp.js');
const dir = 'copy/game-oracle/steps/222';
const idx = GS.stepIndex(dir).records;            // 找到本棒那一步的 pre 和 post 编号
const before = GS.replaySteps(dir, pre);          // 这一步的输入
const m = GameMem.fromState(before); m.mapRdata();
const env = GameEnv.fromState(m, before);         // 覆盖层里有解包出的存档成员
// 用 idx[pre].ecx / args 调移植的函数 …
const after = GS.replaySteps(dir, post);
const r = compare(after, GS.stateOf(m, env, before), { labels });   // 0 差异为通过
```

- 标签来自 `loaded.state`：中间状态里后来被释放或复用的块会标错或标 `?`，按地址再查即可；需要时可对任意中间状态重跑 `heapmap.py --state`。
- 步与步之间的通用助手（字符串、文件名）改动并入下一条记录；一棒若要从某步 `pre` 精确起步，应从 `pre` 记录起步，而不是上一步的 `post`。
- 比较时 `.data` 若有运行库自身的数据，用 `ignoreData` 写明范围；栈和 TEB 不在比较规则里（第 5 节），只在需要读未初始化栈的函数里用 `GameMem.fromState(st, {withStack: true})`。

## 9. 文件和命令

新增（未提交）：

- `tools/game-oracle/heapmap.py`：读快照分类、指针图、对象表；`--check` 反向对照。
- `tools/game-oracle/heapmap_cmp.py`：按规则比较两个状态；`pair_blocks` / `compare_relocated` 按分配顺序配对比较；`--check` 反向对照。
- `tools/game-oracle/heapmap_sites.py`：带分配和步骤钩子重跑读档（经 `heavy.sh`，约 36 分钟）；`--variant perturbed` 换掉非文件输入。
- `tools/game-oracle/heapmap_load.py`：由分配记录写每一步的内容、打开的文件、外部输入。
- `tools/game-oracle/heapmap_boot.py`：只跑启动，存 `boot.state`。
- `tools/game-oracle/heapmap_calls.py`：带调用计数重跑读档，按步统计执行的原版函数。
- W1-A：`tools/game-oracle/gstate.py`（CMGS 格式）、`w1a_steps.py`（分步快照，`--verify`、`--check`）、`w1a_export.py`（JS 测试的输入）、`w1a_legs.py`（按步和按棒的工作量）；`src/game/game-mem.js`、`game-state.js`、`game-cmp.js`、`game-env.js`；`src/test/game-{mem,cmp,state,env}.test.js`。

```sh
H=/private/tmp/claude-501/s/899991667832/heavy.sh
copy/venv-oracle/bin/python -I tools/game-oracle/heapmap.py [--check]          # 2–3 s，只读快照
copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_cmp.py --check
$H copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_sites.py --save 222 [--variant perturbed]
copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_load.py
$H copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_boot.py
$H copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_calls.py --save 222
$H copy/venv-oracle/bin/python -I tools/game-oracle/w1a_steps.py --save 222     # 约 28 分钟，写 steps/222/
copy/venv-oracle/bin/python -I tools/game-oracle/w1a_steps.py --save 222 --verify|--check
copy/venv-oracle/bin/python -I tools/game-oracle/w1a_export.py --save 222      # 约 5 秒，写 w1a/
copy/venv-oracle/bin/python -I tools/game-oracle/w1a_legs.py
cd src && node --test test/game-*.test.js
```

`copy/game-oracle/heapmap/` 下的数据：`blocks.tsv`（每块地址、大小、归属、分配处、当时打开的文件、阶段）、`labels.tsv`、`objects.tsv`、`edges.tsv`、`roots.tsv`、`sites.tsv`、`files.tsv`、`steps.tsv`、`opens.tsv`、`outside.tsv`、`perturbed-diff.json`、`summary.json`、`boot.state`、`sites-*.pkl`、`run-perturbed/loaded.state`、`cm4-222/`（存档成员）。

## 10. W1-C 文本和字符串

W1-C 把认领表 `tools/game-oracle/w1cd-claims.tsv` 里 C 棒的 47 个函数放到整局内存（`GameMem`）上，以原版在真实启动 + 读档里的调用为标准答案逐个比对。台账：`tools/game-oracle/ledger-w1c.tsv`。

### 10.1 代码

- 比赛模块已移植的 STRING 部分（`src/core/string-alloc.js`、`string-pool.js`、`outer-strings.js`）不改行为，直接在 `GameMem` 上运行：它们的内存来自 `m.malloc` / `m.free`，在整局内存上就是 4.2 的分配器替身。文本池用的是存档的真实状态（7 个池、真实大小和计数），不是比赛引擎的缩减版。
- `src/core/string-alloc.js` 只加了一处（向后兼容）：`initEmpty`（`0097abc0`）在文本池还没建时，若 `api.stringSetup` 已设就调用它，否则照旧报“未移植”。`src/game/game-text.js` 加载时把它设为 `009c6b20` 的移植。比赛引擎不加载 `game-text.js`，行为不变。
- 新移植在 `src/game/game-text.js`：`009c6b20`（建 7 个文本池和共享空节点，含 `009c5fc0`、`009c64c0`、`009c54b0`、`00979f40`）、`0048c9c0`（5 单元小写代码，含 CRT 的 `towlower` / `wcslen` / `wcsncpy`）、`0097ac30`、`0097a690`、`0097aa40`、`0047bd50`、`0097b030`、`0097b290`、`0097cc10`、`0097cf10`、`0097cdd0`、`0097ce90`、`0097efa0`、`0097f010`（RAW_STRING 读）、`0097a030`（RAW_STRING 写）。`PORTS` 按地址列出 C 棒全部函数（含复用的）。
- W1-D 的函数不在本棒移植：流读写 `00974210`、`009741b0`、`00974440`、`00974410` 以参数 `io`（以这四个地址为键的对象）传入；operator new `009740c0` 按 `string-alloc.js` 原有做法即 `malloc`（它的 new-handler 循环只在 malloc 失败时运行，分配器替身不会失败）。

### 10.2 标准答案：真实运行里截下的调用

`tools/game-oracle/w1c_trace.py`（经 `heavy.sh`，每次约 43 分钟）在真实启动 + 读档（存档 222，`w0.load`）里给 C 棒函数的入口和每条 `ret` 挂钩。没有别的文本函数在运行时进入的调用记为“顶层调用”并编号（两次运行编号相同）。

1. `--select`：在文本函数的代码范围挂块钩子，记每条条件跳转走过的方向和第一次走它的调用。保留：每个函数的前 3 次和第 2^k 次顶层调用、走出新方向的调用、以及 GAME:load 本身（不在 `w1a_steps` 的任何一步之内）的全部顶层调用。
2. `--record`：再跑一次，在保留的调用入口（`pre`：ecx、esp、寄存器、8 个栈字）和返回（`post`：eax、edx）各存一条 CMGS 记录；它调用流函数时在调用指令和返回处各存一条（`dpre`/`dpost`）。输出 `copy/game-oracle/w1c/222/`。

注意两处 Ghidra 导出的函数大小不准：`0047a710` 末尾的第二条 `ret` 和 `009c5fc0` 的结尾都在导出大小之外；`009c58d0` 只有一条 `ret`（入口即返回）。挂钩按反汇编读到 int3 填充为止。第一次运行漏了这些，导致顶层判定和 `post` 时刻错误，已改正后重跑。

`tools/game-oracle/w1c_cases.py`：真实运行没走到的方向，在 `loaded.state` 上用 Unicorn 调用原版函数、给定输入（暂存块里的文本和 STRING、少数人工节点和驻留项、按脚本返回的流函数替身）补出，同样格式记在 `copy/game-oracle/w1c/222-cases/`。

### 10.3 比较（`src/game/game-text-fixtures.js`）

一个 `GameMem` 逐条跟随记录。到一次 `pre` 时，在它上面运行 JS 移植（写入全部记录旧值），流调用由原版的 `dpre`/`dpost` 记录替代（核对流对象和参数，写入它的改动，返回它的 al，不许分配）。到 `post` 时比较：

- 原版在调用内改过的每个字节、JS 写过的每个字节，最终都等于原版的值；
- 被调函数自己的帧（入口 esp 以下、返回地址和参数槽，`0097a6f0` 把参数槽当局部变量用）和线程块（SEH 链，返回时复原）不比；
- 返回值（u32，或只比 al）；
- 分配器：存活块表、空闲表（含顺序）、brk、live。

然后把内存设回原版的 `post` 状态，一个移植错了不会连累下一个。


### 10.4 结果（存档 222）

- **真实运行：** 9,790,242 次顶层调用中保留 2577 次（启动 272、GAME:load 2130、分步 175），JS 全部一致：2577/2577。GAME:load 本身的全部顶层文本调用 2130/2130 一致。证据：`copy/game-oracle/w1c/222/report.json`（`node tools/game-oracle/w1c_report.js 222`）。
- **补充用例：** `222-cases` 112/112、`222-cases-b` 4/4 一致。
- **分支方向：** 文本函数里 260 个条件跳转方向，真实运行走到 170 个，加上用例 223 个。其余 37 个的不可达理由：
  - 分配失败分支（operator new 不返回 0）：`009c6b20` 7 处、`00480dd6`、`004b17e8`、`0097b0a9`、`009c6448`/`009c646a`、`009be4c3`；
  - `0097a05b` 取（长度 movzx 后 ≥0）、`0097a069` 取（写的过程中文本不会变短）、`0097b0d7` 不取（共享路径上引用数 ≥1）、`0097f0d7` 取（k = min(剩余, 0x400) > 0）；
  - 复用的比赛模块函数（`0097a6f0`、`0097ab00`、`0097b4b0`/`b580`/`cbb0` 的“源在自身文本内”、`009c60e0` 整理路径、`004b1817`、`009be530`）：由比赛模块用例覆盖，见 `tools/match-oracle/port-ledger.tsv`；`009be4e0`（节点池用尽时加块）未移植，运行中没走到。
- **读检查：** 抽 198 次调用，在新的 GameVM 里从 `pre` 状态重跑原版并记录读到的地址；194 次重跑到达原版的 `post`，移植版多读 0 次（`copy/game-oracle/w1c/222/reads.json`，`src/test/game-text-read.test.js`）。4 次重跑的堆与原版不同而未纳入（`0097cd70`、`009be490`、`0097a6f0`、`0097f010` 各一次），是待查项。
- **变异（`src/game/game-text.js` 整文件，冻结副本）：** 861 个变异体，每个在独立进程中运行。788 个被用例、真实调用或结构检查抓到（每个记有抓到它的用例，`copy/game-oracle/w1c/mutate-*.log`）；7 个超时（死循环），在两个独立进程中各超时一次，记为抓到；66 个等价或不可达，逐条理由见 `copy/game-oracle/w1c/mutate-verdicts.tsv`。用例重新生成后，靠用例抓到的 462 个重跑，仍全部抓到（`mutate-d.log`）。
  - 结构检查（`w1c_mutate.js` 先于回放运行）：`PORTS` 的地址等于认领表 C 棒（去掉 3 个 CRT 导入）加 5 个未认领的被调函数；`RET` 的键都是移植；作为浏览器脚本加载后全局名正确；`rawRead` 不给帧时使用自己的暂存帧。
  - `src/core/string-alloc.js` 中 `009c65f0` 和新增的 `initEmpty` 分支：27 个变异体全部抓到（`mutate-sa.log`）。
  - 复用的比赛模块文件没有在整局内存上重做变异，沿用比赛模块账本的结论。

### 10.5 替身和待办

- 替身（只在测试工具里）：流函数 `00974210`、`009741b0`、`00974440`、`00974410` 由原版记录的 `dpre`/`dpost` 代替（W1-D 移植后换掉）；operator new `009740c0` 即 `malloc`；`towlower` 是 oracle 的 “C” 区域替身（只转 A–Z），与真实 msvcr71 在非 ASCII 字符上可能不同。
- 待办：`009be4e0` 未移植；读检查有 4 次重跑不一致；真实运行只比了一个存档、2577 次调用的样本（GAME:load 部分是全量）；`0048c9c0` 等函数只在 4.1.5 上验证，本棒函数没有版本门。

### 10.6 文件和命令

- 代码：`src/game/game-text.js`；测试工具 `src/game/game-text-fixtures.js`；测试 `src/test/game-text.test.js`、`src/test/game-text-read.test.js`（无 `copy/` 数据时跳过）。
- 工具：`tools/game-oracle/w1c_trace.py`（`--select` / `--record`）、`w1c_cases.py`（`--part a|b`）、`w1c_readcheck.py`、`w1c_report.js`、`w1c_mutate.js`。
- 台账：`tools/game-oracle/ledger-w1c.tsv`。

```sh
H=/path/to/heavy.sh   # Unicorn 和全量测试都经它排队
$H copy/venv-oracle/bin/python -I tools/game-oracle/w1c_trace.py --select --save-name 222
$H copy/venv-oracle/bin/python -I tools/game-oracle/w1c_trace.py --record --save-name 222
$H copy/venv-oracle/bin/python -I tools/game-oracle/w1c_cases.py --save-name 222 --part a   # 再 --part b
$H copy/venv-oracle/bin/python -I tools/game-oracle/w1c_readcheck.py --save-name 222
node tools/game-oracle/w1c_report.js 222
cp src/game/game-text.js /tmp/frozen.js
$H node tools/game-oracle/w1c_mutate.js --frozen /tmp/frozen.js --target src/game/game-text.js --from 0 --to 430
```

## 11. W1-D：流、文件和 .cm4 解包（D 路）

### 11.1 分工

`tools/game-oracle/w1cd-claims.tsv`：读档步（GAME:load）首次执行的 231 个函数，加上 `0099b730`（.cm4 解包）和 `00435ec0` 两步的函数，分给 C 路 47 个（字符串、文本堆、字典、GC 堆、宽字符工具、语言文本），D 路 184 个（流、FOLDER/FILE_NAME/FILE_TYPE、.cm4 解包、临时目录命名、容器、日期和其余，包括 GAME:load 本体；共用的归 D）。

### 11.2 移植（`src/game/`）

- `game-rt.js`：运行时。按地址登记移植函数，`call` / `vcall`（按内存里的虚表槽找函数），`alloca`（栈上局部，填 0xcd），CRT 和外部函数接到 `game-env.js` 的替身。浏览器全局名 `CMGameRt`。
- `game-stream.js`：FILE_STREAM（`00401110` 构造、`00401170` 析构、`00974e40` 清空、`00975020` 冲刷、`00975390` 关闭、`00974730` 结尾、读写字节/u32/UTF-16 单元、`00974a30` / `00974bf0` 带 0x400 缓冲的读写、`00974e90` / `00974f90` 读写文件头、`009748e0` 无头打开、`009750a0` 带头打开）。`CMGameStream`。
- `game-files.js`：FOLDER（拷贝构造、析构、上一级、建子目录并进入）、路径工具（去掉最后一段、追加名字、是否目录、`_stat` / `_mkdir` 的宽字符包装）、FILE_NAME / FILE_TYPE（由窄串设置、从流读、类型比较）、文件全路径 `0097fc00`、窄路径 `009890e0` 和 `009891b0`（在目录里 fopen）。`CMGameFiles`。
- `game-cm4.js`：`009b06d0` 空闲内存、`0099b350` 拷贝缓冲（空闲物理内存 KB 数的一半，100 KB 到 2 MB）、`0099b450` 按长度拷贝、`0099b4f0` 逐条解包、`0099b730` 解包入口。`CMGameCm4`。

共 47 个函数，加上运行时的 `009740c0`（operator new）。

.cm4 的格式（从代码看）：文件头（字节序、签名、版本、标志），然后若干条目：版本 > 1 时先有 u32 魔数，然后类型字节；0 = 目录（FILE_NAME，建立并进入），1 = 回上一级，2 = 文件（FILE_NAME、FILE_TYPE、u32 长度、内容）。FILE_TYPE 原样接在名字后面（不加点）。

### 11.3 对照方法

- **调用级轨迹** `tools/game-oracle/w1d_trace.py`：在 Unicorn 里重跑一步，在每个 D 函数的入口和每个 `ret` 处记一条 CMGS 增量（栈只记 esp 以上 64 KB；只追加的文件只记尾部）。`--step 5`（.cm4 步）的重跑与该步的 post 快照一致（`rerun_differs` 为空）。
- **测试** `src/test/game-w1d.test.js`（辅助 `game-trace.js`、`game-w1d-spec.js`）：对每条轨迹，在每个已移植函数的每次入口，从当时的状态起跑 JS 移植，在对应出口比较：`.data`、堆、分配器（块、空闲表顺序、brk、live）、替身计数、打开的文件（路径、模式、位置、内容）、find 句柄、文件覆盖层、调用者的栈帧（参数之上），以及返回值（按调用方使用的宽度）。被调函数自己的栈帧和 TEB 不比。esp 以下的死栈填 0xcd。
- **读检查** `tools/game-oracle/w1d_readcheck.py`：带内存读钩子重跑同样的调用，记下每次调用原版读过的字节（栈和 TEB 除外）；测试要求移植版读的字节（替身内部除外）都在其中。它查出一处：`00974745` 只测 FILE 标志的一个字节，移植版原来读了 4 个字节，已改。
- **整步**：`0043bf63` 步（`0099b730`）从 pre 快照（记录 5）起跑 JS，结果与 post 快照（记录 6）用 `game-cmp.js` 比较为 0 差异，`sameState` 除栈和 TEB 外全同，解包出的文件覆盖层逐字节相同。
- **轨迹**（`copy/game-oracle/w1d/`，不进 git）：真实一步 `cm4`；变体 `w1d_variants.py`（版本 1/2/3、字节序、坏魔数、未知类型、文件头截断、只有文件头、文件缺失、各条目中途截断、目录名与已有文件同名、空闲内存 0/100/199/200/201/4095 MB）；其他读档步 `step9`、`step11`、`step22`（`009750a0`）；定向调用 `w1d_cases.py`（`cases`、`cases2`：写模式、缓冲边界、文本 BOM、无头打开、字节序、目录边界、长路径、非 ASCII 单元）。定向调用的对象放在调用者栈区，先填 0xcd，名字和内容是自编的。

### 11.4 变异

`tools/game-oracle/w1d_mutate.js`，在冻结副本里逐个变异体开新进程跑，按轨迹从小到大，报第一个不一致的轨迹和函数。每个变异体的结论记在 `tools/game-oracle/w1d-mutants.tsv`（杀死的写明是哪条轨迹的哪个函数；存活的写明理由）。共 2160 个：

| 文件 | 变异体 | 杀死 | 等价 | 不可达 |
| --- | --- | --- | --- | --- |
| `game-stream.js` | 1078 | 996 | 56 | 26 |
| `game-files.js` | 624 | 568 | 54 | 2 |
| `game-cm4.js` | 287 | 221 | 53 | 13 |
| `game-rt.js` | 171 | 135 | 36 | 0 |

- “杀死”里有 10 个是死循环或崩溃，都在新进程里复跑确认过。
- “不可达”多是 fwrite 失败、malloc 失败、打开写文件失败和拷贝缓冲上限（可用物理内存右移 20 位后不超过 4095，缓冲不会到 2 MB），在替身和真实数据下都走不到。
- “等价”多是移植版自己栈帧里局部变量的大小、随后被覆盖的写，以及只比较是否为 0 的返回值。
- 有几条只在替身下等价，换到真实 Windows 会有区别，见 11.6。
- 依赖 `cases2` 的击杀在最后一次重新生成用例后都复跑过。

### 11.5 命令

```sh
H=/private/tmp/claude-501/s/899991667832/heavy.sh
$H copy/venv-oracle/bin/python -I tools/game-oracle/w1d_trace.py --step 5 --name cm4      # 约 10 s
$H copy/venv-oracle/bin/python -I tools/game-oracle/w1d_variants.py [name ...]
$H copy/venv-oracle/bin/python -I tools/game-oracle/w1d_cases.py [cases2]
$H copy/venv-oracle/bin/python -I tools/game-oracle/w1d_readcheck.py <name ...>
cd src && node --test test/game-w1d.test.js
node tools/game-oracle/w1d_mutate.js --file src/game/game-stream.js [--from N --to M | --ids f]   # 在冻结副本里
```

### 11.6 未完成

- **替身语义：** 有几条变异只在替身下等价，换到真实 Windows 会有区别：
  - `_stat("")` 在替身里返回游戏目录，在 Windows 上返回失败；
  - stat 的 mode 里没有执行位（真实的 .exe 有）；
  - FILE 标志里只有 eof 位（msvcr71 还有 _IOREAD）。

  移植版与原版的读法一致，所以只影响变异是否等价，不影响对照结果。
- **只在定向用例里跑过：** `00974400`（写一个字节）和 `00974f90`（写文件头）在真实读档里不执行，只有定向用例覆盖，账本记为 ported。

D 路 184 个函数中，本棒只做了 .cm4 步和流/文件部分；GAME:load 本体 `0043bb30`、经理重置、容器、日期、RANDOM、MESSAGE、属性表等仍是 todo（`tools/game-oracle/ledger-w1d.tsv`）。

## 12. W1-D2：GAME:load 的其余部分（D 路第二棒）

### 12.1 范围

第一棒剩下的 137 个 D 行（`tools/game-oracle/ledger-w1d.tsv`）：GAME:load（`0043bb30`）各步之间自己的代码、经理重置、容器、日期、RANDOM、MESSAGE、属性表、CRT 辅助函数、`00435ec0` 一步和其余。

### 12.2 移植（`src/game/`，新文件）

- `game-util.js`（`CMGameUtil`）：数组取元素（8/16/32 位下标）和清空/重置、单链表释放、日期（闰年、月天数、设日期含星期、加天数含静态缓存、短日期读和赋值）、RANDOM（梅森旋转的 twist/seed/设种子）、MESSAGE（构造、按 0x400 扩容、写、析构）、属性表（注册表查找、按键查值、持有者）。另有 `00984f30`（属性类型 vf +0x34，取指针值；导出里没有它的函数入口，所以不在账本里）。
- `game-folders.js`（`CMGameFolders`）：FOLDER 的虚函数（进入、列目录 `00980200`、删文件、删子目录、改名、写注册表）、宽字符的 remove/rename/_findfirst/_findnext、exe 目录（寄存器参数 esi）、FILE_DESC 和它的列表、`00981d60`（递归清空目录）。
- `game-load.js`（`CMGameLoad`）：读档摘要（`00435ec0` 读、`00435110` 清空、构造和析构）、进度通知（`00437d30` / `00437ba0` / `00437c90`）、临时目录清理（`0043ac70`）、经理重置（`004364a0` 和它调的 20 多个 vf2）、注册表写（`00994b90` / `00994f90`）、赛程查找（`007d6480` / `007d7150` / `007d9b40` / `0061c430`）、比赛日初始化（`0061c970`）、编译器的向量构造/析构迭代器和几个 CRT 跳板。`textPorts(GT)` 把 W1-C 的文本移植接成运行时的调用形式。
- `game-stream.js` 增加读写 u16/u32 的几个；`game-rt.js` 增加 realloc、remove、rename、_wrmdir、_findfirst/_findnext/_findclose、localtime、wcscmp、GetModuleFileNameA 的替身（只增不改）。

### 12.3 原版的怪行为（照搬）

- `009868b0` / `00986980`：查找失败时仍把自己栈上未初始化的 `_finddata` 的名字扩成宽字符。规格标 `keepDead`，测试时保留死栈不填 0xcd。
- `007d6480`：循环下标是一个 dword 局部里的一个字节，高 3 字节从未写过，整个 dword 传给数组的 vf9。数组 `009c9640` 只用低字节，所以结果不受影响。也标 `keepDead`。
- `00994f90`：在 Unicorn 里 `[00eef0f0]`（产品信息）为 0，`00994b90` 直接返回 0，注册表写入走不到；替身里也没有 RegCreateKeyExA。移植版走到写入就抛 Unported。
- `00996260`（局域网广播）在 oracle 里被跳过（`gamevm.SKIP`），未移植。

### 12.4 对照方法

- **整次读档的抽样轨迹** `tools/game-oracle/w1d_load.py`：在整个 w0 读档（两次 GAME:load）里挂钩所有未验证的 D 函数，每个函数记前 25 次调用，再均匀抽约 25 次。轨迹 170 MB，约 32 分钟。
- **单步轨迹** `w1d_trace.py --step N`：3（`00437d30`）、7（`0043ac70`）、13（`00435ec0`）、309（`0061c970`）、313（`00994f90`）；临时目录变体 `w1d_variants.py tmp-one|tmp-three|tmp-other`（第 7 步前在临时目录里放 .cmt 文件，真实存档里没有）。
- **整步**（`src/test/game-w1d.test.js`）：第 3、7、13、309、313 步从 pre 快照跑 JS，与 post 快照比较：`game-cmp` 0 差异、`sameState` 除栈和 TEB 外全同，另外比较调用者的栈帧（参数之上，摘要和字符串都在 GAME:load 的栈帧里；原来的 .cm4 整步测试不比这一块）。反向对照：在第 3、7、13、309 步各植入一处错误，测试都报出。
- **W1-C 替身换成真实移植**：`src/game/game-text-fixtures.js` 里流函数的替身改为先跑 W1-D 的移植，再与原版记录比较字节和返回值；只有缓冲区要从文件补读（这里没有文件）或定向用例里的流不在记录里时，才按记录回放。存档 222 的 2577 次文本调用全部通过，122 次流调用用真实移植，1 次回放。植入错误（读 u16 的值、读 u32 的返回值）会被报出。

## 13. W1-E：对象池和小表（E 路）

### 13.1 范围

`tools/game-oracle/w1e-claims.tsv`：E 路的 160 行。本棒做的是 DATABASE 读档 `00749ae0` 前半段的各步：对象池、人物持有者、清空各表、表模板和 20 个小表（存档 222 的第 16–96 号快照记录）。

其余 89 行在人物表之后的读档尾部，需要 F–H 路的表先读进来，建议划给 I 路。按首次执行的步分：
- 后处理链接 `007350f0`（`0074a1fb`）：约 80 个函数，222 里共 160 多万次调用；
- `0072fec0`（`0074a292`）；
- 按 id 查找 `004043e0`（`0074a2b1`，bsearch + `__RTDynamicCast`）；
- 另有 6 个在已计数的步里没有执行到。

每行的理由写在 claims 里。

### 13.2 移植（`src/game/`，新文件）

- `game-db-pool.js`（`CMGameDbPool`）：
  - 按槽大小取对象池 `0071d440`、页初始化 `0071d050`、页表追加 `0071d320`；
  - realloc 失败时重试 `00401050`；
  - 记录 id 读 `0071d0b0`；
  - 表数组的置位 `0079e770` 和放入 `0073a6d0`（容量按 0x32 增长）；
  - 删槽 `0073d8b0`。
- `game-db-table.js`（`CMGameDbTable`）：表模板。20 个实例只有类型 0 的分支不同（槽大小，以及调构造函数还是内联写字段）：
  - 实例表 `INSTANCES`；
  - `tools/game-oracle/w1e_template_check.py` 沿控制流比较 20 个实例与 `00742600` 的入口和 1–12 号分支，结果全同。
- `game-db-small.js`（`CMGameDbSmall`）：
  - 小表各类的构造函数和读方法（vf3）。类：AWARD、CONTINENT、INJURY、MEDIA_SOURCE、LANGUAGE、REGION、SPONSOR、STADIUM_CHANGE、STAGE_NAME、WEATHER、PLAYER_TYPE、PERSON_DATA、PLAYING_DATA、NON_PLAYING_DATA、COMP_HISTORY、STARTING_INJURY、STARTING_CONFIDENCE；
  - 颜色读 `009ad9f0` / `0079cb90`；
  - 持有者放入 `00775af0`；
  - 人物持有者 `00791550` → `00726270` → `0075eba0`。
- `game-db-clear.js`（`CMGameDbClear`）：
  - 清空数据库 `00740ef0`：32 张表的两个数组各调 vf6(1,1)；
  - 人物语言链接数组的三层析构 `0073f230` / `0073d250` / `00739430`，然后新建一个 0x10 字节的空数组；
  - 数组清空 `007c0020` / `0072f9d0` / `0078a050`。
- `game-db-link.js`（`CMGameDbLink`）：
  - 登记 W1-D 的流和文件移植、W1-C 文本移植的运行时适配（`textPorts`）和 E 路全部移植；
  - 适配部分可以移到 `game-rt.js`，那是 W1-D2 的文件，本棒没改。

共 71 个函数。版本门以 `.data` `0x00d54f76`（DATABASE +0xae）为准，另有流版本（FILE_STREAM +0x42a）。

### 13.3 对照方法

- **整步**（`src/test/game-db.test.js`）：23 步，各自从 pre 快照跑 JS 后与 post 快照比较，`game-cmp` 0 差异、`dead_bytes` 0、`sameState` 除栈和 TEB 外全同，返回值也比较。23 步是：
  - 对象池 `00749b4d`、人物持有者 `00749b69`、清空 `00749b82`；
  - 20 个表步 `00749d29`…`0074a12c`，其中 `0074a0bb`、`0074a10f`、`0074a12c` 在 222 里是空表。

  反向对照：跳过 AWARD 一步，测试报出；在 PLAYING_DATA 第 1000 次读里翻转一个字节，测试也报出。
- **抽样调用轨迹** `tools/game-oracle/w1e_trace.py`（复用 `w1d_trace.py` 的 Tracer 和 game-trace.js 的 `check`）：
  - 每步跑两遍：第一遍只计数，并记下每个条件跳转方向第一次出现在第几次调用；第二遍只记下以下调用的进出：每个函数的前 4 次、2 的幂次、最后一次，以及首次走某方向的那次。
  - 两遍调用数一致，重跑结果与 post 快照一致。
  - PLAYING_DATA 一步约 35 万次调用。
- **读检查**：`w1e_trace.py --reads` 带内存读钩子重跑同一抽样，得到 `<表>.reads.json`；测试要求移植版读的字节都在原版读过的范围里。反向对照：在 `recordEnd` 里多读一个 u32，INJURY 和 LANGUAGE 轨迹报出 `reads 0xd550c8`。
- **定向用例** `tools/game-oracle/w1e_cases.py`（检查在 `src/test/game-db-check.js`）：以轨迹里某次调用入口的状态为底，改输入后在 Unicorn 里跑原版，记下原版的改动。可改的输入有：
  - 数据库版本，每个门取 K-1、K、K+1；
  - 流版本；
  - 第六个参数置 0；
  - 读失败：把流缓冲截在 POS+k，文件放到末尾，k 取遍该次调用读的每个字节；
  - 版本与读失败组合；
  - 缓冲区字节改值；
  - 字节序取反。

  JS 侧从同一底状态加同样的改动后跑移植，比较状态和返回值。
- **分支覆盖** `tools/game-oracle/w1e_cover.py`：把轨迹和用例走过的方向合起来，列出没走到的方向，写入 `copy/game-oracle/w1e/cover.json`。

### 13.4 替身（测试侧，`src/test/game-db-standins.js`）

E 步里用到、但别的路还没提交移植的函数，在测试里用替身。每个替身都和 E 函数在同一轨迹里逐次与原版比较过：
- `009741b0` / `009741e0`（读 u16）、`009742a0`（读 u32）；
- `009757f0`（短日期读）；
- `009be450`（另一种页初始化）；
- `0079e100`（数组取元素）；
- `009740b0`（operator delete）。

W1-D2 未提交的 `game-stream.js` / `game-util.js` 里已有 `009741b0`、`009741e0`、`009757f0`、`0079e100`。用它们换掉这四个替身后，E 的全部轨迹和定向用例仍然通过。

### 13.5 变异

工具是 `tools/game-oracle/w1e_mutate.js`：在冻结副本里运行，每个变异体单开一个新进程，按以下顺序检查，报出第一个不一致：整步（`step:<call>`）→ 定向用例（`cases:<函数>#<编号>`）→ 抽样轨迹（`<轨迹>#<函数>`）。

因为排队太慢，分两遍跑：第一遍 `--no-traces`，只查整步和用例；第二遍只把第一遍的幸存者放到完整检查（含轨迹）里重跑。目前只有 pool 和 link 跑过第二遍。

结论记在 `tools/game-oracle/w1e-mutants.tsv`。

| 文件 | 变异体 | 杀死 | 等价 | 不可达 | 未定 |
| --- | --- | --- | --- | --- | --- |
| `game-db-pool.js` | 429 | 309 | 0 | 0 | 120 |
| `game-db-link.js` | 24 | 11 | 7 | 6 | 0 |
| `game-db-table.js` | 402 | 172 | 0 | 0 | 230（只跑了第一遍） |
| `game-db-clear.js` | 289 | 71 | 0 | 0 | 218（只跑了第一遍） |
| `game-db-small.js` | 1560 | — | — | — | 未跑 |

- pool 的 2 个超时在两个新进程里都超时：`put` 的扩容循环把容量写成常数后死循环，记为杀死。
- “未定”大多落在存档 222 的读档没有走到的路径上：
  - 模板里类型 1–12 的分支（人物类，属于 H 路）和检查分支；
  - 清空时数组非空的情况（222 里清空的是空表，析构循环不执行）；
  - 对象池 realloc 失败、在非空空闲表上初始化页；
  - 数组置位时越过末尾不止一格；
  - 等等。

  这些要么补定向用例，要么逐条写明理由。

### 13.6 命令

```sh
H=/private/tmp/claude-501/s/899991667832/heavy.sh
$H copy/venv-oracle/bin/python -I tools/game-oracle/w1e_trace.py --table award [--table ...] | --all   # 轨迹
$H copy/venv-oracle/bin/python -I tools/game-oracle/w1e_trace.py --reads --table award                 # 读检查
$H copy/venv-oracle/bin/python -I tools/game-oracle/w1e_cases.py [function ...]                        # 定向用例
$H copy/venv-oracle/bin/python -I tools/game-oracle/w1e_trace.py --count 18 20 106                     # 只计数
copy/venv-oracle/bin/python -I tools/game-oracle/w1e_template_check.py                                 # 模板实例比较（不跑原版）
python3 -I tools/game-oracle/w1e_cover.py                                                              # 分支覆盖
cd src && node --test test/game-db.test.js
node tools/game-oracle/w1e_mutate.js --file src/game/game-db-small.js [--no-traces] [--from N --to M]   # 在冻结副本里
python3 -I tools/game-oracle/w1e_mutants.py <log ...>; python3 -I tools/game-oracle/w1e_ledger.py
```

### 13.7 结果和未完成

- 账本 `tools/game-oracle/ledger-w1e.tsv`：
  - 23 个 step-verified：上面 23 步的根，即 `0071d440`、`00791550`、`00740ef0` 和 20 个模板实例；
  - 48 个 ported：调用轨迹、读检查和定向用例都通过，但变异或分支覆盖还没收尾，所以没有记 fn-verified；
  - 89 个 todo：建议划给 I 路，见 13.1。
- 分支覆盖（`w1e_cover.py`）：E 函数里没走到的方向大多是以下几类：
  - 调完 `this` 的虚函数之后再判 `this` 是否为 0；
  - 短日期读 `009757f0` 和记录 id 读 `0071d0b0` 恒返回 1 后的失败分支；
  - 跳转表数据被反汇编成的假跳转。

  这几类可以论证走不到，但还没逐条写进账本。真正可达而没覆盖的有：
  - WEATHER 修正的另一侧（`0079c3c9`）；
  - AWARD 在版本 < 0x50 时读失败（`0074c3be`）；
  - 数组置位和放入时 i 在容量内但超出计数的情况。
- `0072be60`（数据库文件头检查）和 `00749ae0` 本体没有移植。表 `00748630` 的类型 0 构造函数 `0072cd10` 也没有移植，因为 222 里这张表是空的。

## 14. W1-J1：规则组设置步（J1 路）

### 14.1 范围

读档里 RULE_GROUP_MANAGER::load（`007b0e80`）在 `007b1025` 调用的一步 `007aff50`：清空规则组数组，建 9 个固定规则组，重建各级别最少球队数表，然后对每个国家按代号查找“设置”“转会规则”“洲际杯种子”三类函数（在 exe 自己的导出表或登记表里按名字找），有设置函数的国家各建一个规则组。这一步不读文件，全部由内存里已有的数据驱动。前后快照是 `copy/game-oracle/steps/222/` 的记录 124 和 125。

`tools/game-oracle/w1j1-claims.tsv`：这一步执行到、在 `w1-ledger.tsv` 里归 J1 的 301 个函数，每行写明归属理由；通用的（日期、文本、模块查找、qsort、比较函数、数组、COMP 查找、容器）在理由列标为“通用”。调用树由 `w1j1_trace.py --map` 得到（382 个函数，其中 J1 301，C 24，D 26，E 8，F 6，I 17）。

### 14.2 分块（先叶后根）

| 块 | 内容 | 文件 |
| --- | --- | --- |
| A | 通用叶子：日期（`00975ee0` 相差天数、`00976090` 星期、`009762d0` 往前若干天、`00995b80`）、文本和宽字符工具、模块载入和按名查找（`009dcda0`/`009dcdc0`/`009dcf40`/`009dd060`）、qsort（`00a4010e`，接 `src/core/qsort.js`）、`00404230`（按 id 在 COMP 容器里二分查找）、数组和容器 | `game-rules-base.js`（`CMGameRulesBase`） |
| B | 规则组和设置结构：`007a8dc0`、`007aa020`、`007a6020`（按名找函数）、`007a67b0`（建代号、调设置函数）、`007a6960`、`007a1ee0`、`007412c0` / `007a1dc0`（级别最少球队数表）、`007306d0`、子条目 `008209a0`/`00820a40`/`00820ae0`，以及顶层 `007aff50` | `game-rules-settings.js`（`CMGameRulesSettings`） |
| C | 转会规则：窗口日期（`00806120`、`007cee40`、`008088a0`、`008089d0`）、时段条目（`00806a10`、`008069c0`、`00808c50`、`008098e0`、`00809940`）、其他条目（`00806190`、`008061d0`、`00808b70`/`bb0`/`c00`）、`00808d50`（按年份建立）、`006cb590`（语言对象的转会日期表）、基类和种子对象的构造 | `game-rules-transfer.js`（`CMGameRulesTransfer`） |
| D | 232 个按国家的函数（设置、最少球队数、转会规则 vf0、构造、工厂）：223 个由 `w1j1_xlate.py` 从机器码逐条译出，9 个有分支的手写 | `game-rules-nations.js`（`CMGameRulesNations`） |

`00806160`（`006cb590` 调用的小函数）不在台账里（Ghidra 没切出来），在 `006cb590` 里内联。

### 14.3 对照方法

- **轨迹** `tools/game-oracle/w1j1_trace.py --trace --name step`：在 Unicorn 里从记录 124 重跑这一步，在每个 J1 函数的入口和出口、以及 J1 函数直接调用的非 J1 函数的入口和出口记一条 CMGS 增量（脏页跟踪，1 字节粒度）。空闲表很长（四万多块），只记变化的表（`free_delta`）；文件和覆盖层不变（断言），只在第一条记。尾跳到 Python 替身（`00979980` → towlower）的出口由替身包装补记。
- **逐调用比较** `src/game/game-rules-replay.js` + `src/test/game-rules.test.js`：在每个 J1 移植函数的入口状态起跑 JS，被调的非 J1 函数按轨迹重放其效果并返回原版的 eax；移植版发出的每次调用都要与原版记录的子调用按顺序一一对应（地址、ecx、前 7 个参数）；出口处比较内存、分配器、计数器和返回值。热函数抽样（前 4 次、2 的幂次、最后一次），`W1J1_ALL=1` 全比。
- **栈帧位置与原版相同：** 移植版把要传地址的局部变量放在原版的帧偏移上（入口 esp 减偏移），调用被调函数时 `R.sp` 设为原版的入口 esp（`at` / `vat` / `pat`），重放替身的栈上效果才对得上。
- **读未初始化栈：** `00806a10`（标志字节后的一字节）、`007a1dc0`（第二次 resize 参数的低半字）、`006cb590`（压栈的时段序号字节之上三字节、按值传的 6 字节日期之后两字节）照搬原版，读到什么传什么。这几个函数的规格标了 `rawStack`：比较时其入口以下的栈用原版当时的内容，不填 0xcd。
- **原版栈上的“残留字节”：** 上面几处读到的是更早的调用留下的字节：压栈的参数、SEH 帧（状态 -1、处理函数、上一个 fs:[0]）、保存的寄存器、返回地址。移植版因此做了三件事：`at` / `vat` 把栈参数写到原版压栈的位置；有 SEH 帧的 19 个函数（`game-rules-base.js` 的 `SEH` 表）在原位写帧并把 fs:[0]（TEB 第一个字）链上、返回时恢复；`007fe700` 写入调用者保存的 esi（所有调用者在 esi 里放的都是设置对象，也就是本次的 ecx）。返回地址和其余保存寄存器没有模拟。
- **台账外的函数：** Ghidra 没有切出几个被调用的函数（`004c70d0`、`0072f520`、`007a7640`、两个转会规则 vf0 `00899930` / `007fed90`、比较函数 `006c2b50`、`00806160`），轨迹里没有它们的记录。移植版照样实现，规格标 `inline`：比较时不占一条记录，它们的被调函数算在调用者名下。qsort（DLL 跳板，轨迹看不到它返回）同样处理。

### 14.4 结果（第一棒交回时）

- 轨迹：`w1j1_trace.py --trace --name step2` → `copy/game-oracle/w1j1/step2.trace`（243 MB，约 5 分钟，`rerun_differs` 为空，eax 1）。栈按 4 字节记增量，并在每个重放函数（非 J1）出口记下它整个栈帧（入口 esp 以下 0x400 字节和参数）：读者的栈没有原版的返回地址和保存寄存器，后面的代码读未初始化的栈时要读到原版的字节。测试、台账和变异工具都用这份轨迹；旧的 `step.trace` 不再使用。
- 台账 `tools/game-oracle/ledger-w1j1.tsv`（`w1j1_ledger.js` 生成）：301 行中 300 行 `ported`（有移植、轨迹里抽查的调用与原版全同；qsort `00a4010e` 没有自己的记录，按唯一调用者 `006cb590` 判），1 行 `todo`：`00404230`（见 14.5）。还没有行达到 fn-verified。
- 抽查：每个函数前 4 次、2 的幂次和最后一次调用（16 次以下全查）；全查（`W1J1_ALL=1`）每次调用都要比较整个堆，十几万次调用跑不完，没有做。
- 整步：`007aff50` 从轨迹第 0 条记录（步入口）跑到它的出口，0 差异（内存、分配器、计数器、vfs、返回值）。被调的其他路函数按轨迹重放，见 14.6。
- 变异：`tools/game-oracle/w1j1_mutate.js`（冻结副本、每个变异体一个新进程、`--own` 只查本文件的函数）。本棒只跑了 `game-rules-transfer.js` 1892 个中每隔 63 个取一个，共 30 个（在旧轨迹上）：20 已杀（各记抓到的记录号）、2 等价（理由在表里）、8 未解决。结果在 `tools/game-oracle/w1j1-mutants.tsv`。其余文件和其余变异体未跑。

### 14.5 未解决

- **`00404230`：** 需要 CRT 的 `__RTDynamicCast`（含虚继承的情形）和 `bsearch`，这两行在 W1-E 的认领表里；比较函数 `0071d120` / `0071d170` 不在台账。比较时按轨迹重放。
- **未初始化栈的来源：** 现在靠轨迹里重放函数出口的整帧拿到原版的残留字节。移植版自己调用自己（J1 调 J1）时，残留来自移植版写的栈；已模拟压栈参数、SEH 帧和 `007fe700` 的保存 esi，返回地址和其余保存寄存器没有模拟。这份存档里没有因此出错的调用，换存档可能出现。
- **分支覆盖、版本门、读检查和整文件变异都还没做。** 只有这份存档走到的分支被比较过；`007a8e80`、`0097a6a0`、`0097bd00`、`007fcd60`、`00a40140`（atexit）所在的分支这份存档没有走到。

### 14.6 替身

J1 的移植调用的其他路函数在比较时按轨迹重放（调用顺序、ecx 和参数要与原版一致，效果取原版的）：`009740c0`、`00401050`、`004a30b0`、`009c9640`、`0097ac30` / `0097ac50` / `0097acb0` / `0097ab00` / `0097cd70` / `0097b290` / `0097a7e0`、`009773e0`、`009761a0`、`00975bd0`、`009824d0`、`00418180`、`004570d0`、`0072e070`、`00995c20`、`00401760` / `00401680`、`006cbac0` 等。台账外的 inline 函数见上文。

## 15. W1-D3：D 路验证收尾（第三棒，未完成）

### 15.1 新工具

- **按覆盖挑调用的变异** `tools/game-oracle/w1d_cov.js` + `w1d_mutate.js --cov`：对未改动的移植，在每条轨迹的每次 `in` 前后取 V8 块覆盖（inspector 精确覆盖），记下“哪一行在哪条轨迹的哪个函数的调用里跑过”；模块加载时跑的行和列单独记。变异体只在跑过它那一行的调用上检查（`check` 的 `only`），从最小的轨迹起；变异落在模块加载时跑的列上则全量检查；没有任何调用跑过的行报 `unreached`（先编译，编译失败算杀死）。整次读档轨迹仍要解码（约 1 秒、0.6 GB），但只为相关调用复制运行时，所以每个变异体从约 25 秒降到 1–2 秒（模块级的仍要全量，约 30 秒）。覆盖文件带源码的 sha256，源码变了拒绝使用。同时输出每个文件“从未跑过的代码段”（`unrun`），即没走到的分支方向。
- **另一路未移植的被调函数**：整次读档里有 35 次调用停在别路未移植的函数上（测试里 tolerate）。变异时只在“同一次调用、同一个理由”时才容忍（`w1d_cov.js` 记下的 `foreign`）。`game-trace.js` 的 `tolerate(why, rec)` 多传了调用的记录号（只增不改）。
- `w1d_mutrun.py`（两个子进程并行）和 heavy-par 的命令文件（`scratchpad/w1d3/mkcmd.py`、`collect.py`）跑变异；`w1d_verdicts.py` 把日志并入 `w1d-mutants.tsv`。
- **反向对照**：`game-cm4.js` 287 个变异体用新工具重跑，与第一棒的慢速结论逐个对比：219 个杀死仍杀死，47 个等价、13 个不可达仍存活；两个原记为死循环的仍超时；6 个原记等价的第一次被报为杀死在 `load` 上，查出是新工具的错误（容忍的调用没有计入，`r.ok + r.foreign`），改正后复跑全部存活。`game-load.js` 0–706 号与上一棒对比：上一棒杀死的 153 个全部仍杀死。未改动源码由 `w1d_cov.js` 的整轮运行确认（所有轨迹 0 不一致）。
- **整次读档的读检查** `w1d_loadreads.py`：沿用 `w1d_load.py` 的挂钩和抽样，读钩子只在有记录的调用打开时才挂上。`--step step13` 与 `w1d_readcheck.py` 的结果相同（198 次调用，0 差异）。整次读档没有跑完：第一版在钩子里清翻译缓存，Unicorn 崩溃；改为在钩子里请求停下、恢复前再切换后，100 秒试跑正常，但长的被记录调用使 Python 读钩子长时间打开（每块约 15 秒），一个 60 分钟的时段跑不完。**第 3 项（整次读档的读检查）仍未完成。**
- **定向用例** `w1d_cases3.py`（日期、链表、赛程查找、`00436750` 各周期、`00436be0` 有客户端）**还没跑成**：第一版最后对已填满的各经理调用 `004364a0`，轨迹超过 4 GB，已停止并删除；文件里已去掉这一项和整年范围，待下一棒运行。`w1d_readcheck.py` 认识 `cases3`。

### 15.2 变异结果（`tools/game-oracle/w1d-mutants.tsv`）

| 文件 | 变异体 | 杀死 | 等价 | 不可达 | 未决 | 未跑 |
| --- | --- | --- | --- | --- | --- | --- |
| `game-cm4.js` | 287 | 221 | 53 | 13 | 0 | 0 |
| `game-files.js` | 624 | 568 | 54 | 2 | 0 | 0 |
| `game-stream.js` | 1166 | 1022 | 56 | 26 | 62 | 0 |
| `game-rt.js` | 202 | 147 | 36 | 0 | 19 | 0 |
| `game-load.js` | 2083 | 553 | 32 | 52 | 551 | 895（1188–2082） |
| `game-util.js` | 1030 | 541 | 0 | 0 | 315 | 174（856–1029） |
| `game-folders.js` | 1356 | 0 | 0 | 0 | 0 | 1356 |

- `game-stream.js` / `game-rt.js` 第二棒改动后变异体编号变了：按变异后的行文本对齐，第一棒的 1131 / 171 个结论照搬（杀死的仍写第一棒的轨迹），新增的 88 / 31 个用新工具跑。
- `game-load.js` 0–706 号用新工具重跑；707–1187 号保留上一棒的结论。新给出的理由只有几类，都写到地址或行：`009824d0` 不读 ecx（第一条指令从 `[00eee4fc]` 取 ecx）所以第一个参数无关；端口自己帧里局部变量的大小；网络通知（注册表第 2 项 `+0x2c` 在 oracle 里始终为 0，局域网未建模）；守卫位在读档前已置位，重跑守卫块写回同样的值；FILE_TYPE 局部的虚表从不被分派。
- 未决的大部分是真实数据走不到的方向：经理重置里的字段在读档时都是空的（`dropOwned` 偏移、释放分支），摘要、赛程筛选、`i32` 只在计数为正时有区别等，要靠定向用例（`cases3` 和“对已填满的经理重置”的抽样版本）。
- `game-util.js` 3 个变异体在 300 秒时被终止（`#530` `#564` `#578`，日期加天数的循环），记未决，待新进程复跑。

### 15.3 部分移植（第 4 项，结论写进账本 note）

- `007d6480`：筛选路径（match / club / competition）抛 Unported。读档里唯一调用者 `007d9b40`（由 `0061c430` 调）传 0、0、0，调用 1 次；筛选路径调用别路的 `0074d2f0`、`007a6120`、`007d58f0`、`007d5950`。只在读档范围内走不到，一般情况可达。
- `0061c430`：存档日有赛程时抛 Unported（处理赛程要调比赛日的别路函数）。在比赛日存的档会走到。
- `00994f90` / `00994b90`：`[00eef0f0]` 只由 `00986a00` 写，其调用者 `009ade50` / `009ae090`（来自 `00998120` / `00996120`）在 oracle 的启动和读档里都不运行，所以 `00994b90` 返回 0，注册表写入在 oracle 里走不到；`00994b90` 的主体已移植但从未运行。
- `009c9640` / `004a30b0` / `0079e100` / `00985740`：下标越界时原版调错误日志 `00981500` 后返回 0；移植抛 Unported（`00981500` → `00981390` 拼消息写日志，未移植）。
- `004364a0`：前六个重置之后调别路未移植的 `009c58d0`、`00740ef0`，每次调用都停在那里（被容忍），之后的代码只能靠各 vf2 自己的调用检查。

### 15.4 本棒没做完的

账本没有新增 fn-verified（46 → 46）：每个候选函数都还有未决的变异体，或缺整次读档的读检查。下一棒：

1. 跑 `w1d_cases3.py`（先在小时段里确认轨迹大小）和它的读检查，重新收集覆盖（`w1d_cov.js`），再复跑所有存活体；
2. 变异：`game-folders.js` 全部、`game-util.js` 856–1029、`game-load.js` 1188–2082，三个超时复跑；逐个给存活体写理由；
3. 整次读档的读检查：减少采集的调用（只采每个函数的前几次）或分两个时段跑；
4. `0043bb30` 未开始。

## 17. W1-J1-2：J1 的验证收尾（J1 路第二棒）

本棒不新移植函数（`00404230` 仍等 W1-E2 的 `__RTDynamicCast` / `bsearch`），只补第 14 节留下的五项验证，并据此把台账行升为 fn-verified。

### 17.1 比较器加强（`src/game/game-rules-replay.js`）

两处加强都先做了反向对照（未改动的移植全过；植入的错误被报出）：

- **被调函数的入口 esp：** 移植版调用任何函数（J1 移植或重放的替身）时，`R.sp` 必须等于原版该次调用的入口 esp（轨迹 `in` 记录的 `esp`）。移植版本来就按原版帧偏移放局部变量和参数（14.3），但以前没有检查，偏移写错只要不影响被比较的字节就看不出来。加上后查出 3 处偏移差 4 的调用并改正：`007a1dc0` 调 `00732240`（`E - 0x1c` → `E - 0x20`），`008910e0` 调 `00808bb0`、`008061d0`（各差 4）。唯一例外：qsort（`00a4010e`，msvcr71 的移植 `src/core/qsort.js` 不模拟原版的栈帧）发出的调用不查（规格 `espFree`）。
- **重放替身时不覆盖调用者帧：** 替身出口记录里有它整个栈帧和参数（入口 esp 上方 0x20 字节内），会盖到被测函数的调用者帧上，把移植版写错的字节换回原版的值。现在调用者帧（被测调用的参数区以上）只写原版在这次调用里真正改过的字节（`applyEffect` 的 `guard`）。
- `check()` 可以从给定状态和记录号起跑、只查给定的调用（快速变异工具用），`stop` 时出错的调用立即返回。

### 17.2 分支覆盖（`w1j1_cov.py`、`w1j1_cases.py`、`w1j1_branches.py`）

- `w1j1_cov.py` 在 Unicorn 里重跑整步，入口和出口钩子与 `w1j1_trace.py` 相同（记录号一一对应，337,070 条），另在 J1 函数和被内联的 7 个函数（`004c70d0`、`0072f520`、`007a7640`、`00899930`、`007fed90`、`006c2b50`、`00806160`）的每条条件跳转、setcc、cmov 上挂钩，执行前按标志位算出方向；同一次运行记下每个 J1 调用读过的字节（读检查用）。共 374 个分支点，748 个方向。
- `w1j1_cases.py`：定向用例。整步在 Unicorn 里跑到某函数的第 n 次入口停下，按用例改内存或栈参数，再只跑这一次调用，按 `w1j1_trace.py` 的格式记轨迹（第一条为完整状态，寄存器取原版在入口时的值），同时记分支方向。没有函数的用例改整步的输入状态、跑整步。`src/test/game-rules-cases.test.js` 对每个用例轨迹逐调用比较所有移植（整步用例按抽样）。
- `w1j1_branches.py` 汇总成 `tools/game-oracle/w1j1_branches.tsv`：每个方向的整步次数、结论（step / case / unreachable / open）和用例名或理由。不可达理由三类：
  - **new0**：`operator new`（`009740c0`）对非零大小循环调用 malloc（`009740d6`–`009740e8`）直到成功，永不返回 0，所以其后“结果为 0”的方向不可达（移植版在那里抛错）；
  - **sign**：`and r, 0x80000001/3` 之后的 `jns`，r 由 16 位零扩展而来，符号位为 0；
  - 手写理由在 `w1j1_branches_notes.tsv`（如 `00976102`：除以 7 的余数加 1 不会大于 7；`007a7680`/`007a7be0` 非零大小 realloc 失败后的重试）。

结果：748 个方向中整步走到 393 个，用例走到 71 个，不可达 135 个，**仍 open 149 个**（`006cb590` 68 个——“已有规则的日期清空后重用”一路，两个用例 `b6cb590-again*` 在移植版上与原版的调用顺序不一致，未查明原因，已从用例表撤下；`007306d0` 11、`007aff50` 8、`007412c0` 6、`00863b40` 5，其余 23 个函数各 1–4 个）。用例 68 个（`src/test/game-rules-cases.test.js` 全过）。

### 17.3 版本门

J1 不读数据库版本（`.data` `0x00d54f76`）也不读流版本（FILE_STREAM +0x42a）：反汇编（`copy/game-oracle/w1j1/j1.dis`）里没有这两个地址的读。和版本门同类的阈值只有年份：`00855410`（年份 ≤2003 推 8，=2004 推 6，否则 5）和 `008910e0`（年份 <2003 多一个时段）。整步里两者各调用一次，年份 2003（K）；用例 `y855410-2002/2004/2005`、`y8910e0-2002/2004` 补上 K-1、K+1（2004 的门也是 K、K±1），其他条件与整步相同（同一对象、同一状态，只改年份参数）。

另有两个全局字（`.data` `0x00d24740`、`0x00d24744`，exe 里初值 11）在 `00879750`、`0087ba90`（`> 10` / `<= 10`）和 `008636c0`（`>= 8`）、`00867d30`（`>= 6`）里当阈值用，同样补了 K-1、K、K+1 用例（`g879750-*`、`g87ba90-*`、`g8636c0-*`、`g867d30-*`）。年份和全局字的用例全部通过，并抓到了这些分支上原先存活的变异体（95 个）。

### 17.4 读检查和逐调用全查

`tools/game-oracle/w1j1_all.js`：整步轨迹里每个 J1 移植的每次调用都比较（不再抽样），同时查读：移植版读的字节（栈和 TEB 以外）必须在原版这次调用（含其被调函数）读过的字节之内。原版读集来自 `w1j1_cov.py`（`copy/game-oracle/w1j1/step2.cov.json`）。第一次全查时 5 个移植（`007306d0`、`007a67b0`、`007aff50`、`0097a3d0`、`009dcf40`，共 119 次调用）报“多读”：多读的都是文字，由 msvcr71 / KERNEL32 的 Python 替身（`wcscoll`、`LoadLibraryA`、`GetProcAddress`）读——替身经 `mc.read` 读内存，Unicorn 的读钩子看不到。`w1j1_cov.py` 现在把替身里的 `mc.read` 也记进当前调用的读集（`_cstr` 改为逐字节读，读集止于结尾的 0），重算后再查这 5 个。

结果：299 个移植、64,303 次调用全部与原版相同，无多读。修复了一个真实的多读：`007a67b0` 无条件读了 `+0x10`（赛事），原版只在 `+0xc`（国家）为 0 时才读（51 次调用中 42 次多读）。

### 17.5 整文件变异和快速工具（`w1j1_fast.js`、`w1j1_fastrun.py`、`w1j1_mutclass.js`）

慢工具（`w1j1_mutate.js`）每个变异体要从头回放整份轨迹，约 18–25 秒。快速工具：

- `--build` 建索引（`copy/game-oracle/w1j1/fast/`，98 MB）：每条记录在轨迹文件里的位置、每个函数的入口记录、每个入口的外层调用，以及 414 个检查点（每个函数的第一次调用前、每 4000 条记录）——检查点存相对第 0 条记录的变化页和完整的分配器表、计数器。`--verify-index`：414 个检查点逐个与从头回放的状态比较，0 个不同。
- 运行：自 12-16 起在 `heavy-par.sh` 下分片（每片一个 `w1j1_fastrun.py --jobs 1 --heap 1300 --shard k/n`，最多 3 片并行），仍是每个变异体一个新进程。
- 每个变异体一个新进程：只读第 0 条记录、最近的检查点和需要的那段记录，检查变异行所在函数的调用（前 4 次、2 的幂次、最后一次；16 次以内全查），全同时查该函数的全部调用（2000 次以内），再查这些调用的外层 J1 调用，最后查调用该函数的定向用例。行到函数的对应：`def()` 体内的行归该函数；文件内部的辅助函数和常量归引用它们的函数（经其他辅助函数传递）；以地址为键的表归表里的地址；导出给其他文件的辅助函数和其余共享行走慢路径（全部移植、整份轨迹）。
- 验证：干净源码在四个文件的全部函数上都报 alive（无误报）；植入错误被报出；与慢工具对照：抽样 nations 12 个、base 8 个、settings 6 个、transfer 30 个，结论一致，只有两处差别：base#2257 快工具经 `006cb590`（另一文件里调用该共享行的移植）杀死而慢工具 `--own` 未杀（快工具更强）；transfer#68、#383 旧表记“已杀”是在旧轨迹上，现在快慢工具都判存活（见手写理由）。
- `w1j1_fastrun.py` 两个 node 子进程并行、按时间预算分块、可续跑；`w1j1_mutclass.js` 给结论：已杀写抓到的记录号和函数；存活的按四种形状自动给理由（init：寄存器初值在同一层先被赋值再读；text：只改了抛出错误的文字；zero：`+ 0` 与 `- 0`；const：从函数体开头到变异行是直线代码，用到的寄存器都是字面常数算出的，原式和变异式在实际用到的字节上相同——存储看存储宽度，寄存器看到下次赋值前的每次使用都是 `& 0xff` / `& 0xffff`；寄存器值未知（指针）而式子只有位运算时，对低字节的 256 种值和三种高位都算一遍），其余逐个手写（`tools/game-oracle/w1j1_mut_notes.tsv`）。
- 自动理由的反向对照：把全部已杀的变异体当作存活交给 `w1j1_mutclass.js`（`killed-as-alive`），四种规则一条也不应给出理由——已杀说明行为可见，若规则说它等价，规则就错了。nations 的 17,679 个已杀变异体：0 个被判等价。

结果（`tools/game-oracle/w1j1-mutants.tsv`）：

| 文件 | 变异体 | 已杀 | 等价/不可达 | open | 未跑 |
|---|---|---|---|---|---|
| nations | 20,985 | 17,774 | 3,133 | 78（其中 56 个是从未被调用的 `00899930`/`007fed90`） | 0 |
| transfer | 1,892 | 1,088 | 11 | 522（大多在 `006cb590`，即上面 open 分支那一路；#3 只被撤下的用例杀过，改回 open） | 271 |
| settings | 1,203 | – | – | – | 1,203 |
| base | 2,280 | – | – | – | 2,280 |

settings、base 未跑：本棒末尾为修多读（`007a67b0`）和 atexit 改了这两个文件，旧的变异结果作废。

### 17.6 台账

`tools/game-oracle/w1j1_verify.js` 按以上证据文件逐行判定 fn-verified（分支无 open、变异无 open/notrun、全查全同且无多读、年份门用例通过）。

本棒结束时 **fn-verified 仍为 0**：base 的共享行（`at`、`vat` 等，每个移植都用）还没有变异结论，按规则挡住全部 300 行。

### 17.7 未解决

1. base（2,280）、settings（1,203）全文件变异和 transfer 余下 271 个；
2. `006cb590` 重用一路：68 个 open 分支和对应存活变异体，需要能复现原版调用顺序的用例；
3. 其余 open 分支 81 个（见 `w1j1_branches.tsv`），nations 存活 22 个（写到堆块之外的 `esi - 6` 等），transfer 存活逐个写理由；
4. `00404230` 仍等 W1-E2；`00863b40` 因调用它也无法验证；
5. 栈上残留字节（14.5）未加用例。

## 16. W1-E2：E 路验证收尾（第二棒）

### 16.1 移植和替身

- 新增 `src/game/game-db-head.js`（全局名 `CMGameDbHead`）：`0072be60`（数据库头：版本号、可选的日期块）、`00995a30`（日期读取：先读一个字节，再走 `009757f0`）、`0072cd10`（日期块的构造）。`00995a30` 在认领表里记作“只在尾部用到”，实际由 `0072be60` 调用，所以一并移植。
- 新增 `src/game/game-db-crt.js`（全局名 `CMGameDbCrt`）：按 msvcr71 原样移植 `bsearch`（导入桩 `00a400a6`，DLL 内 7c36679d）和 `__RTDynamicCast`（导入桩 `00a40114`；单继承、多继承、虚继承三条查找路径，引用形式失败时抛出），另有比较函数 `0071d170`（按 +4 的 id 相减）。导出：`PORTS`、`bsearch`、`byId`。J1 通过 `game-db-link.js` 的 `register` / `E_PORTS` 使用这三个地址。
- `game-db-clear.js` 增加 `0040ae00`（释放槽位上的链接并清零），只供 `0073f230` 的用例使用，不是台账行。
- 替身 `0079e100`、`009741b0`、`009741e0`、`009757f0` 换成 D2 的移植（`game-util.js` 的 `PORTS`）。仍在用的替身：`009740b0`、`009742a0`、`009be450`。

### 16.2 用例和覆盖

- `w1e_cases.py` 增加：`target`（从同一入口状态调用另一个函数）、`stack`、`gen`（按原版内存生成成组用例）、`fcut`（流在第 k 字节处截断）。DLL 内的分支方向也记录（`directions_all`）。新用例组见脚本里的 `EXTRA`（脏槽位、版本 0x4f 的读取失败、WEATHER 修正的另一侧、页初始化 0xff、容量内超出计数、析构链上的非空数组、`bsearch` 和 `__RTDynamicCast` 的成组用例等）。
- 走不到的方向逐条写在 `tools/game-oracle/w1e-directions.tsv`，每条给出地址和理由。`w1e_cover.py` 从未覆盖方向中减去这些，并报告“论证为走不到但实际走到”的冲突。
- 依赖“分配器返回清零内存”的论证：替身分配器新页为零、复用时清掉整个容量、从不失败；这几条单独写明，不和普通的走不到混在一起。

### 16.3 变异的提速

- `w1e_mutate.js --cover`：父进程对每个检查单元（23 个步、每个用例文件、每个轨迹）各跑一次 V8 精确覆盖；每个变异体只跑覆盖到其首个改动字符的单元，没有单元执行到的变异体直接记为存活（“no check executes it”）。
- `--emit <cmdfile> --deadline <t>` 为每个变异体写一行独立进程命令，交给 `heavy-par.sh` 并行；`--collect` 把各行日志合成标准日志。超时（rc 142）记为未解决。
- 反向对照：`game-db-link.js` 24 个变异体（11 杀 13 活）与旧的全量检查一致；池文件抽 30 个（20 个旧杀、10 个旧活）分类全部一致。
- 没有另做“按函数切轨迹”的工具：按单元的覆盖剪枝已经让每个变异体只加载会执行到它的轨迹。
- （W1-E3 补记）这一剪枝在父进程开着优化编译时会漏掉单元，small 文件的存活体因此不可信，见 19.3；已修。

### 16.4 结果和未完成

- 台账（交回时）：fn-verified 0、step-verified 23、ported 52、todo 85。新增 ported 的四行是 `0072be60`、`00995a30`、`00a400a6`、`00a40114`。
- 头部轨迹（`w1e_trace.py --header`）：`0072be60` 跑完后数据库和流与下一个快照完全一致，读检查记录了 17 次调用。
- 变异：`game-db-small.js`、`game-db-head.js`、`game-db-crt.js` 还没跑；池文件 120 个、表 230 个、清空 218 个存活体还没有复跑或给出结论。所以目前没有一个函数达到 fn-verified。
- 没覆盖的方向：20 个表实例的类型 1–12 和检查路径（要用 H 路的构造和删除析构），`0073d8b9:0`，`0072be60` 的六个读失败方向（截断用例要在重新生成后才有效）。
- 交回时有三组用例文件是旧的：`00791550-x`、`0079c1e0-w2`、`00a40114-x`。生成器已经改好，重新生成之前 `game-db.test.js` 在这三组上失败。重新生成、整套测试和 small 文件的变异都在已排队的 job B（`scratchpad/w1e2/jobB.sh`）里。

## 19. W1-E3：E 路验证收尾（第三棒）

### 19.1 用例生成的三处崩溃（已修，`tools/game-oracle/w1e_cases.py`）

- `0071d320-x`（写未映射内存）：录下的那次调用里列表还没有块（+4 为 0），“计数 5、容量 0x20”等用例直接往 0 + 4k 写。改为借一个 ≥0x80 字节的活堆块当列表块；“无块、计数 = 容量”的扩容用例保留。
- `00a40114-x`（读未映射内存）：这组用例借 `0071d440` 的入口状态调用 `__RTDynamicCast`，“按录下的参数原样调用”一条把池函数的栈参数当指针读。新增 `no_plain`，这组不做原样调用（其余用例把五个参数都设好）。
- `0079c1e0-w2`（KeyError）：第一次 WEATHER 读调用要从文件补缓冲，调用后的 POS 小于调用前，算出的偏移为负，改字节时写坏了流的文件指针。改为挑一次记录整条落在缓冲区里的调用。重新生成后 `0079c3c9` 两个方向都走到。
- 生成器先写 `<名>.cases.tmp`，成功后再改名：生成失败不再留下半截或空文件（`00a40114-x.cases` 原来就是这样变成 0 字节的）。

### 19.2 新增用例组

| 用例组 | 内容 | 覆盖 |
| --- | --- | --- |
| `007e5dc0-x` 加一条 | 有块时 realloc 到 0：返回 0，不重试 | `00401069:0`、`00401072:1` |
| `0073d8b0-x` | 槽里有对象 A（其 vf0 指向 `0071d320`），丢弃时 A 的列表多一个 1，槽清 0 | `0073d8b9:0` |
| `<读函数>-o`（17 组） | 读函数的下标 i 改成 0（数组里已有对象）：放入时先经数组 vf10 丢弃旧对象 | 放入的 drop 参数 |
| `00726270-d` | 人物部分 0xc8 字节先填 0xff，带标志 / 不带标志 | 构造的每个写入 |
| `00a40114-f` | 自造 RTTI（类型名相同但描述符不同、非公有基类、cd 偏移、MI、VI 二义） | DLL 内 86 个方向中 85 个 |

反向对照（`scratchpad/w1e3/rev1.js`、`rev2.js`）：
- 让 `0079e770` 忽略 drop：17 组 `-o` 用例报出；
- 让 `0073d8b0` 不清槽：`0073d8b0-x` 报出；
- 在 `__RTDynamicCast` 里去掉 VI 的二义检查、改成只按描述符比类型、忽略 cd 偏移：`00a40114-f` 分别报出 1、4、1 条；
- 未改动的代码：全部通过。

剩下的 `7c35a323:0` 是引用形式转换失败时抛 bad_cast，移植版没有实现（抛“not ported”），所以 `00a40114` 仍是 ported。

`0072be60` 的四个读失败方向写进 `w1e-directions.tsv`：这四个日期对象的 vftable 是 `00add61c`，其 vf4 `00995a30` 返回 `009757f0` 的结果，后者恒为 1（`0097580f`）。

### 19.3 变异工具的覆盖剪枝有误（已修，`w1e_mutate.js`）

- W1-E2 的 `--cover` 剪枝在 small 文件上漏了检查：例如 `r32` 的变异体 #33 只被派去跑 8 个单元，不含 AWARD 的两组用例；单独用这两组跑，立即杀死（`cases:0074c280-v4f#32`）。
- 原因：父进程打开了优化编译。前面的整步把 `r32` 这类小函数内联进热代码后，后面单元里它的计数为 0。复现：同一组用例先跑 40 遍，之后的取样里 `r32` 没有计数；加 `--no-turbofan --no-maglev` 后计数正常。
- 修法：`--cover` 的父进程关掉两个优化编译器（子进程不受影响）。另加 `--cover-cache <文件>`：一次父进程算出 E 路七个文件的逐单元覆盖，其余文件的 `--emit` 直接用；`--emit` 也接受 `--ids`。
- 结论：W1-E2 small 运行的 1706 个“杀死”有效，199 个“存活”和 4 个“没有检查执行到”不可信，全部用修好的剪枝重跑。
- 另见：small 运行的 7 个 error 不是变异体的结果。命令行里出现了重复字符（`--max-old-space--size`、`clauude`、`w11e2`），是 `heavy-par.sh` 读命令文件时出的错。这是共享工具，本棒没有改，已报给协调者。

### 19.4 第二批用例组（针对存活的变异体）

| 用例组 | 内容 | 针对 |
| --- | --- | --- |
| `00775b20-v4d`、`00775b20-a`、`0079d5b0-b`、`0071ec90-d`、`00788a70-d`、`007e5dc0-c`、`00791550-d2` | 版本 0x4d 的逐字节读失败；对象字段先弄脏再读；有旧元素时扩容复制 | small 的存活体 |
| `00a40114-g` | 19 条自造 RTTI：基类属性只有 1 或只有 2、源类型在非公有目标基类里（第一个 / 第二个位置）、两个目标基类在不同偏移、vfDelta 4、pdisp 0、完整类型作目标、源 = 目标 | crt 的 `findMI` / `findVI` / `pmdOffset` |
| `00a400a6-d` | bsearch 在有重复 id 的数组上查（找到哪一个取决于探测顺序） | crt 的 `bsearch` |
| `0072be60-w0` | 不读日期（参数 2 = 0），文件在 0–4 字节处截断 | head 第 25 行 |
| `0071d440-y`、`0079e770-y`、`0073a6d0-y` | 已有池时的取槽、空闲表空而计数非 0；drop 为 0 / 1 / 0x100 / 0x101；i 与容量相差整 0x32 步 | pool |
| `007c0020-y`、`0072f9d0-y`、`0078a050-y` | 槽里放对象 A（vf0 = `0071d320`，每丢一次 A 的列表加一个 1），数组对象前后的字、容量、越界槽都非 0 | clear 的 `dropAll` / `clear` / 容量 |
| `0073f230-y`、`0073d250-y`、`00739430-y` | 析构链：槽里有块；后两组直接从中间入口进（基类 vftable 的 vf10 是 `_purecall`，所以只放不需要丢弃的数组） | clear 的析构 |

- `0071d440-y` 借用 `gen_take`：它在堆顶之上新分配的块不在状态里，改动只保留堆顶以下的部分。
- 反向对照（`scratchpad/w1e3/rev3.js`、`rev4.js`）：pool 植入三处（`0079e770` 的 drop 测试 `&` 改 `|`、`0073a6d0` 扩容循环 `i >= cap` 改 `i > cap`、`0071d440` 清表项循环 `<=` 改 `<`），分别由 `0079e770-y`（2/5）、`0073a6d0-y`（2/5）、`0071d440-y`（2/9）报出；clear 植入 `dropAll` 多丢一个、清容量不看 release、析构清容量偏一字节，分别报出；未改动的代码全部通过。
- `0073d250`、`00739430` 有三个方向原来论证为不可达（真实调用时 +4 已是 0）。直接入口的用例现在走到了它们，所以从 `w1e-directions.tsv` 删掉这 6 行论证，改由用例覆盖。

### 19.5 变异结果（`w1e-mutants.tsv`）

运行（都在冻结副本里，经 `heavy.sh`，`--cover` 用修好的剪枝，`--cover-cache` 一次算覆盖）：

1. job2（`frozen4`）：small 的 223 个待重跑号、crt 全部 313 个、head 全部 140 个、pool 的 120 个待定号、clear 全部 300 个（clear 文件在 E1 之后改过，E1 的 clear 记录不再用）、table 全部 402 个（期限内跑完 244 个）。
2. job3（`frozen5`，含 19.4 的用例）：上面仍存活的号、超时号、table 剩余号、link 全部 31 个（W1-F 在 link 里加了 `F_PORTS`，行号已变，E1 的 link 记录不再用）。
3. job4（`frozen6`）：最后几个存活号和 table 剩余号，见 19.6。

另外，W1-E2 small 运行里有 13 个“已杀”引用的用例组（`007e5dc0-x`、`0079c1e0-w2`）之后重新生成过，按规则放进 job3 重跑，全部仍被杀死。

存活体的结论写在 `w1e_mutants.py` 的规则里，每条带地址或行号。主要几类：

- **只经 `>>` 的 u32、只在 node/浏览器之间切换的 `node` 判断：** 值都小于 2^31；两种环境下两个操作数同真同假。
- **替身分配器：** 新内存为 0，非零大小从不失败。所以“新池 / 新链接数组里偏一个字节写 0”、“重试分支”是等价或不可达。
- **被后面覆盖的写：** 析构链里后一个析构再写一次计数和 vftable；`dropAll` 的下一行把槽清 0。
- **日期对象的 vf4 恒为 1：** `00add61c`/`00ab53bc` 的 vf4 返回 `009757f0` 的 al，恒为 1（`0097580f`），所以 head 和 starting injury 里“日期读失败”的分支走不到。
- **比较函数不读 ecx：** `0071d170` 先写 ecx 再用；`009740b0` 是跳到 msvcr71 operator delete 的导入跳板（cdecl）。
- **bsearch 的 hi：** 每步之后 lo + (num - 1) * width = hi 都成立，所以 hi 的变异不会提前结束。

被杀的变异体逐个记了用例（`cases:<组>#<号>`）。crt #16（`num >>> 0`，死循环）在两个新进程里都超时，记为“已杀（挂起）”。

### 19.6 结果和台账

变异表（`w1e-mutants.tsv`，每个文件全部变异体）：

| 文件 | 变异体 | 已杀 | 等价 | 不可达 | 未定 | 未运行 |
| --- | --- | --- | --- | --- | --- | --- |
| pool | 429 | 395 | 32 | 2 | 0 | 0 |
| small | 1916 | 1811 | 87 | 18 | 0 | 0 |
| clear | 300 | 223 | 61 | 16 | 0 | 0 |
| head | 140 | 122 | 6 | 12 | 0 | 0 |
| crt | 313 | 299 | 14 | 0 | 0 | 0 |
| link | 31 | 11 | 7 | 13 | 0 | 0 |
| table | 402 | 145 | 3 | 0 | 179 | 75 |

- table 的未定行集中在类型 1–12 的表项（第 32–43 行）、读取失败时的检查路径（第 100–121 行）、内联构造里被读取覆盖或只在读取失败时可见的字节（第 64–68 行），以及存档 222 里没有记录的三个实例（第 48、74 行）。没有任何用例走到这些代码，属于模板实例的剩余工作（见 19.7）。
- 未运行的 75 个 table 变异体：table 的每个变异体都要跑全部 20 个表实例单元，一小时的期限内跑不完。

台账（`ledger-w1e.tsv`，`w1e_ledger.py`）：fn-verified 从 0 增加到 53；step-verified 20（20 个表实例，卡在模板方向）；ported 2；todo 85（未动）。

- `00a400a6`（bsearch）：方向和变异都已了结，但只有定向用例走到，没有读检查，所以仍是 ported。
- `00a40114`（`__RTDynamicCast`）：剩 `7c35a323:0`（引用转换失败时抛 bad_cast，没有移植），仍是 ported。

### 19.7 剩余

- 20 个表实例（`00742600` 等）：类型 1–12 和检查路径的方向（每个实例 44–68 个），以及 table 的 179 个未定、75 个未运行变异体。需要为这些路径造用例（读取失败、检查标志为 1、各类型的工厂），可能要等 H 路。
- `00a40114`：要么移植 bad_cast 的抛出，要么论证没有调用方传引用标志。
- `00a400a6`：只由用例走到，读检查需要一条真实调用（或接受“定向用例 + 读检查不适用”的说法，由协调者决定）。
- 共享工具 `heavy-par.sh` 偶尔把命令行里的字符写重（19.3），本棒没有改。

全套测试（2026-12-16 16:31，经 `heavy.sh`）：10287 个，通过 10281，失败 4，跳过 1。E 路的 `game-db.test.js` 全部通过。4 个失败都不在 E 路文件里：`game-dbg.test.js:54`（`00744e30` 用例）、`game-dbk.test.js:32`、`game-dbk.test.js:98`（W1-GK），`ui-bar.test.js:342`（页面）。
全套测试（2026-12-16 16:31，经 `heavy.sh`）：10287 个，通过 10281，失败 4，跳过 1。E 路的 `game-db.test.js` 全部通过。4 个失败都不在 E 路文件里：`game-dbg.test.js:54`（`00744e30` 用例）、`game-dbk.test.js:32`、`game-dbk.test.js:98`（W1-GK），`ui-bar.test.js:342`（页面）。

## 18. W1-F：地理和俱乐部（F 路，第一棒）

### 18.1 范围

- 五张表：CITY（`00743220`）、CLUB（`00742e10`）、COMP（`00743620`）、NATION（`00744a20`）、STADIUM（`00745e40`），以及它们的记录类、CLUB 的财务子对象、各种小数组和工厂 `00796830`。认领表 `tools/game-oracle/w1f-claims.tsv`，56 行。
- 模板复核：`tools/game-oracle/w1f_template_check.py`（`w1e_template_check.py` 的副本，加了五个实例），五个实例都与 E 路模板一致，只是类型 0 的构造不同。

### 18.2 移植（`src/game/`，新文件）

- `game-db-club.js`（全局名 `CMGameDbClub`）：数组和小对象、工厂、财务、TEAM_CONTAINER、CLUB、LEAGUE_BODY_CLUB，以及五个表实例 `tableLoadF`（E 路模板的副本，在原版的栈深度上调用构造和读取，读取方法的帧内局部变量因此落在与原版相同的位置）。没有加进 `game-db-table.js` 的 `INSTANCES`，因为 E 路测试断言那里有 20 个实例。
- `game-db-geo.js`（全局名 `CMGameDbGeo`）：CITY、STADIUM、COMP、NATION 的构造和读取，NATION 的 `0075e630`。
- `game-db-link.js` 只加了 `F_PORTS` 并在 `register` 里注册（含 `game-load.js` 的向量构造 `00a400ac`）。
- 不在 Ghidra 函数表里的被调函数也一并移植：`0075e630`、`00795e90`、`00752b10`、`0075b020`、`0075e4f0`、`00796420`、`00796540`（后四个在存档 222 里没有执行，只有用例走到）。
- `_ftol`（`00a40030`，M2 路）在文件里内联：截断、取 64 位整数的低 32 位；乘法按 53 位双精度。

### 18.3 原版的怪行为（照搬）

- 读取方法里有在读取失败时才会被读到的未初始化局部变量（CLUB 读取的财务类型字节、计数等）。移植把它们放在与入口 esp 相同偏移的位置，不填 0xcd（`frame`）；读进流参数所在栈槽的计数，按“初值为流指针的局部变量”建模（`argSlot`）。所以调用这些读取的移植（`007a1c10`、表实例）必须在原版的栈深度上调用它们：`007a1c10` 少压四个寄存器时，读取失败的用例会多分配一个 12 字节块。
- 很多读取忽略失败继续往下读，照搬。
- x87：单精度值经 fld/fstp 时，信号 NaN 变成安静 NaN（`f32copy`）。

### 18.4 对照方法和结果

- 整步：五个表从快照 222 的前一记录重放到后一记录，`compare` 相等、死字节 0 差异、`sameState`、eax 一致。反向对照：每步各植入一个错误（CITY 记录字段、CLUB 财务表读取、COMP 颜色、NATION 环形数组的值、STADIUM 记录字段），都会被报出。
- 轨迹：`w1f_trace.py` 对五步各录一份按调用抽样的轨迹，带读检查；全部记录的调用与原版一致，读检查通过。
- 用例：`w1f_cases.py`（借用 `w1e_cases.py` 的构建器，不改它）。覆盖版本门 K-1/K/K+1、a6、逐字节读取失败、缓冲区字节扫描、字节序、数组增长、工厂的各类型、表实例的计数 0 和 -1。反向对照：在 CITY 的版本门、环形数组、表实例上各植入一个错误，都会被报出。
- 已知缺口（测试里逐条列出）：表实例在检查标志为 1 时会走记录类的删除析构（`004b44f0`、`00401890`、`0075ea40`、`00793600`），属于其他路且没有移植，所以这四个用例停在那里。

### 18.5 未完成（第一棒交回时；第二棒的进展见第 21 节）

- 变异测试还没跑：`tools/game-oracle/w1f_mutate.js`（`w1e_mutate.js` 的副本，带 `--list`）、`w1f_mutants.py`、`w1f-mutants.tsv` 已就位。注意 19.3 节说的覆盖剪枝问题，用之前先确认副本已同步那次修复。
- 没覆盖的方向还没逐条论证（`w1f-directions.tsv` 目前为空），主要是：数组扩容中 realloc 失败后的重试（替身分配器不会失败），表实例的类型 1–12 和检查路径，工厂的其余类型。
- 台账 `tools/game-oracle/ledger-w1f.tsv`：step-verified 5、ported 51，fn-verified 0。

## 21. W1-F2：F 路验证收尾（第二棒）

### 21.1 工具

- `w1f_mutate.js` 接过 W1-E3 的修复（19.3）：`--cover` 的父进程关掉 TurboFan 和 Maglev；`--cover-cache` 一次算出 club、geo 两个文件的逐单元覆盖；`--emit` 接受 `--ids`。
- 关掉优化后，父进程跑完 F 路全部单元要一个多小时，超过一次重任务轮次。新增：每个单元跑完就把覆盖追加到 `<cache>.part`，下次跳过已有的单元；`--cover-budget S` 到时不再开新单元，以退出码 3 结束（“COVER PARTIAL”），下一轮接着算。
- 用例检查的已知缺口（四个表实例在检查标志为 1 时停在其他路的删除析构）从测试文件移到 `src/test/game-dbf-check.js` 的 `GAPS` / `knownGap`。测试和变异工具共用它：原来变异工具用 `stop` 跑用例，在这四个用例上直接判为“未改动源码失败”，没法开跑。
- `game-db-club.js` 补移植工厂类型 3、4 的构造 `007966f0`、`00796720`（不在函数表里，无台账行；存档 222 里没有执行）。工厂原来在这两个类型上调用“not ported”。

### 21.2 新用例组（`w1f_cases.py`，新键名，旧文件和旧的击杀记录不变）

| 用例组 | 内容 | 覆盖 |
| --- | --- | --- |
| 七个数组 `<resize>-z` | 有块时缩到 0（realloc(p, 0) 返回 0，不重试）、无块时增长 | realloc 返回 0 和大小为 0 两个方向 |
| `0075e0e0-z`、`0099bf90-z` | 容量大于计数（不增长）；空数组从无块开始增长 | “不增长”方向 |
| `00752b10-y` | 俱乐部 +0x58 的元素放在另一个堆块里（旧的 `00752b10-x` 借到的块就是俱乐部本身，把计数写成 0，所有用例都走了“空”分支） | 全部 6 个方向 |
| `00796830-t` | 工厂类型 3、4（及高位字节非 0） | 类型 3、4 |
| `009be450-z` | 字符串池每块节点数 0、-1、1 | 计数 ≤ 0 |
| `00776640-f` | 版本 0x23、0x25 时的逐字节读取失败 | 版本窗口内的读取失败 |
| `0072af80-k` | COMP 第一条记录的 +0x63 设为 4（位置由原版读到它时的流位置确定：第 11 字节），流在其后各处结束；其后字节清 0 再截断 | 两个子对象读取失败 |
| `007581e0-l` | CLUB 记录 507（版本 0x93）上的四个循环：给一个元素再在其中截断；+0xb0 置 0 且 +0x58 放 id 0 / 2 的元素（参考值查到） | CLUB 读取全部剩余方向 |
| `0075c250-l` | NATION 第二条记录：+0xcc 的上限（版本 0x91 / 0x92）、工厂循环的截断和未知类型、版本 0x21 的 +0xd4 计数 | NATION 读取剩余方向 |
| `<表>-t2`、`00742e10-c` | 表实例：一条记录、类型 12 / 13 / 0x7f / 0x80 / 0xff；检查标志下保留路径（类型 13，槽空）和清除路径（槽 = -1）；数组计数已够（不增长）；CLUB 实例的计数 0 / -1 | 表实例的检查路径、类型越界、不增长 |

- 用例里各字段在流中的位置，都是在原版里挂钩读到该字段的指令、读出当时的流位置得到的，不是猜的。
- 表实例用例有意不含：类型 1（其读取调用 `00790a80`，未移植）、带检查标志的类型 0 记录（记录把自己登记进槽，保留路径随后经记录类的删除析构丢弃它）、CITY 以外的类型 12（读取走到 `0075b680`，未移植）。类型 12 和类型 1 在读入本表记录字节时会把它们当成很大的计数，原版要跑几分钟，所以类型 12 的用例把类型字节之后的字节清 0。
- 反向对照（`scratchpad/w1f2/rev.js`，内存中改源码）：类型 3 构造的年份、检查路径的 keep、`appendCap10` 的增长条件、`teamFind` 的返回值、`resizeBy` 在 realloc 返回 0 时不写回指针、`teamFind` 的计数判断，分别由对应用例组报出；未改动的代码全部通过。

### 21.3 分支方向

- `w1f-directions.tsv` 逐条论证了走不到的方向（地址和理由），主要几类：替身分配器不会失败（realloc 重试循环、operator new 返回 0、池取槽返回 0）；容量回绕到 0 时随后的写入会访问 0 附近的地址（`0075e0e0`、`0099bf90`）；`0071d0b0` 和 `009757f0` 恒返回 1；this 不为 0；跳转表字节（not-code）；各类型构造都返回 this（逐个查了反汇编）；检查标志下 i 不会超过数组计数。
- 仍未覆盖的只剩五个表实例里类型 1–11（CITY 以外还有类型 12）的分支：它们要用其他路的构造和读取（H 路的 `0076e5f0` 等，以及 `00790a80`、`0075b680`），这些还没有移植，用例跑不通。五个表实例因此仍是 step-verified。

### 21.4 变异（本棒只跑了一部分）

- 冻结副本 `scratchpad/w1f2/frozen2`（含本棒到 21.2 为止的用例组），变异体：`game-db-club.js` 2825 个、`game-db-geo.js` 1185 个。
- 覆盖：第一次（frozen1）的覆盖父进程关掉优化后，单个用例文件要 8–15 分钟（`007581e0.cases`、`0075c250.cases`），一轮跑不完，所以改成 21.1 的可续算、分片并行的覆盖（`--cover-slice`，每个单元一个进程，三路并行）。分片进程原来在 `process.exit` 时因为检查器会话未断开而空等，已改为正常返回后退出。两轮后 70 个单元的覆盖齐了（`scratchpad/w1f2/cover2.json.part.*`）。
- 变异体子进程是开着优化的，每个约 10–25 秒，三路并行每分钟 8–14 个。全部 4010 个约需 6 小时，要分好几轮。
- 本棒跑了 club 的前 612 个（第 1–612 号，`scratchpad/w1f2/B2-club.log`）：杀 428；存活 184，其中规则判定等价 11、不可达 36（`w1f_mutants.py` 的 RULES：替身分配器不失败、`007ced80` 返回 this、SHORT_DATE vf4 恒为 1、`0071d0b0` 恒为 1、被下一句覆盖的写入、`009740c0` 不读 ecx、`zero()` 的字节数不为 0），仍开放 137。geo 还没开始。
- 开放的 137 个分几类：
  - 数组 resize 在 clear 下补 0 的那段（121、157、184 行等，约 40 个）：原有用例的数组计数多为 0 或新内存本来就是 0，补 0 看不出来。新加了 `<resize>-g` 七组（计数 0 / 1、n = 计数 + 3、clear 1 / 0），反向对照确认它们抓得到 `k - c === 0`、`p - c * size`、`c * 5` 三种变异；但它们不在 frozen2 里，这些变异体要在新的冻结副本里重跑。
  - 浮点辅助（`ftol` 超出 32 位、`f32copy` / `readF64` 的信号 NaN 变安静）：需要在流里放 NaN 和大数的用例。
  - 工厂类型 6 / 0 的读取失败（350–358 行）、CLUB 循环里工厂返回 0（620 行）、财务读取 +0x88 的双精度读失败（35 行 `rdbl`）：需要截断流的用例。
  - 表实例类型 1–11 用到的 `vbase` 和构造参数（699–703、733 行）：同 21.3，等其他路移植。
  - 其余零散的（`argSlot` 的 alloca 大小、`ringPush`、`appendBy` 等）待逐个看。
- 快慢核对：`scratchpad/w1f2/samp.sh` 从 `B2-club.log` 抽 20 杀 10 活，在新进程里不剪枝（全部单元）重跑，结果写 `scratchpad/w1f2/sample.log`：30 个全部一致（20 个剪枝判杀的不剪枝也杀，10 个剪枝判活的不剪枝也活）。
- `w1f-mutants.tsv` 现在是这 612 个的结果。杀的都标了抓到它的单元。快慢核对已通过；`w1f_cover.py` / `w1f_ledger.py` 重跑后台账没有变化（每个函数都还有开放的或没跑到的变异体）。

### 21.5 结果和未完成

- 全套测试（交回前，heavy.sh，`CM_BROWSER=1 node --test --test-concurrency=2`）：通过 10282、失败 3、跳过 1。三个失败都在 W1-GK 未提交的文件里（`game-dbg` 的 `00744e30.cases`、`game-dbk.test.js` 的 K 轨迹和一个反向对照）。F 路的 60 个用例文件、5 份轨迹、5 个整步、5 个整步反向对照和浏览器加载测试全部通过。
- 台账：fn-verified 0 → 0（未变）；step-verified 5、ported 51。除五个表实例外，其余 51 行只差整文件变异。
- 全套测试之后新加的只有 `-g` 用例组（`chk.js` 逐组回放全部通过）和工具、规则的改动，没有再改 `src/`。
- 未完成：club 其余约 2200 个和 geo 全部变异体（`FROZEN=… COVER=cover2.json heavy.sh scratchpad/w1f2/cont.sh club <tag>`，新冻结副本要先把 `cover2.json.part.*` 复制过去或重算覆盖）；clear 段的变异体在含 `-g` 组的新冻结副本里重跑；21.4 列出的开放类别补用例或写理由；五个表实例的类型 1–11 方向（等 H 路等移植 `0076e5f0`、`0079a2f0`、`00798010`、`00721ef0`、`00723220`、`00401680`、`00726de0`、`00771c90`、`00752240`、`0078c840` 及其读取，类型 1 的 `00790a80`，类型 12 的 `0075b680`），以及检查标志下的删除析构（`004b44f0`、`00401890`、`0075ea40`、`00793600`）。

## 22. W1-J1-3：J1 的验证收尾（第三棒）

本棒接第 17 节：移植 `00404230`，补用例收分支，跑 base 的整文件变异，查明 `006cb590` 一路。settings 的变异和 transfer 存活体的重跑没跑完（见 22.6）。

### 22.1 `00404230` 移植完成

W1-E 已提交 msvcr71 的 `__RTDynamicCast` 和 `bsearch`（`game-db-crt.js`），`00404230` 不再等待：

- 动态转换（thunk `00a40114`）、`bsearch`（thunk `00a400a6`）和比较器 `0071d170`（键 id 减元素 id，id 在记录 +4）都是 DLL 内的调用，轨迹里没有它们的记录，所以在检查里作为内联（`inline`）运行，读写算在 `00404230` 头上。
- 键对象由 `00401760` 构造，虚表是常数（`00401787`），所以 `00404289` 的第一次转换结果总是相同（原版 326 次调用全部为 0），另一比较器 `0071d120` 从不使用，未移植。走这一支的行记为不可达（`00404293` taken）。
- 反向对照：比较器结果加 1、`bsearch` 恒返回 0 都被报出（`step#34088`）；改 `0071d120` 一支不被报出（那一支走不到）。
- 逐调用全查（`00404230` 及其调用者，657 次调用）：全同，无多读。

### 22.2 快速变异工具：内联函数

- 内联的移植（`004c70d0`、`0071d170`、`0072f520`、`007a7640`、`007fed90`、`00899930`、`00a400a6`、`00a4010e`、`00a40114`）没有自己的轨迹记录。`w1j1_fast.js --inline-map` 在整步上跑一遍所有顶层移植，记下每个内联函数在哪些外层移植调用里运行，写入 `copy/game-oracle/w1j1/fast/inline.json`（建表时断言干净移植与原版全同）。变异落在内联函数里时，快速工具改查这些外层调用。
- 以地址为键的表里出现非移植地址（比较器表的 `006c2b50`）时，该行走慢路径；慢路径也查全部用例。
- `w1j1_verify.js`：内联函数的 open 分支和 open 变异体同样挡住它的外层函数。
- 大用例（2 万次调用以上）只在变异落在它自己的函数时才查，避免每个变异体都重放。
- 反向对照：干净源码在内联函数上报 alive；植入 `0071d170` 的错误被 `step#34088:404230` 抓到；`--fns all` 干净源码报 alive。

### 22.3 `006cb590` 一路查明

第 17 节撤下的两个用例 `b6cb590-again*` 不一致的原因：列表槽 3（`00450d90`）只经虚表调用，整步从不调用，不在整步的函数表里，用例记录器没有给它记入口，而移植版的调用要消耗一条记录。`w1j1_cases.py` 现在额外记录 `00450d90`、`006ac030`、`006179c0`（只经虚表调用），并且不记 `00806160`（移植里是内联）。重做后 again 系列用例全过，`006cb590` 的 open 分支从 68 降到 1（`006cb783` taken：时段日期越出范围，用例 `b6cb590-far` 没有走到）。两条扫描不到底的方向记为不可达（`006cb7ec`、`006cb990`：清空的位置是计数以内的 0 元素，比较函数 `006179c0` 接受它，扫描在到底前停下）。

### 22.4 分支

新用例（`w1j1_cases.py`，共 123 个，`src/test/game-rules-cases.test.js` 124 项全过）覆盖了 `00404230`、`007306d0`（语言名等于两个测试名，`text_node` 在模拟器里用 exe 的字符串造文字节点，不进 git）、`007412c0`（已有分区表）、`007a1dc0`（组号越界、数组已够长）、`007fce00`（槽里有元素）、`008089d0`（缓存年份）、`0097bba0`、`00979980`、`007a6520`、`007a7110` 等。手写不可达理由加在 `w1j1_branches_notes.tsv`（每条写地址）。

结果：748 个方向中整步 393、用例 170、不可达 168，**open 17**（第 17 节为 149）：

- `007aff50` 5：需要改整步输入的用例（整步 33.7 万条记录，超过快速工具用例的大小上限）；
- `007306d0` 2：要求没有一项匹配，用例 `b7306d0-t2` 在 Unicorn 里 150 秒内跑不完，已撤下；
- `007a67b0` 2、`007cee40` 2、`0097bba0` 2（`0097bc4e` 要一个计数为 0xffff 的共享文字节点，`0097bc22` 要局部 STRING 的 +8 非 0）、`008089d0` 1、`007a1dc0` 1、`00732240` 1（第一部分计数非 0 的用例在 Unicorn 里出错）、`006cb590` 1。

### 22.5 整文件变异

- 冻结副本（`scratchpad/w1j1-3/frozen`），`heavy-par.sh` 下 3 片并行，每个变异体一个新进程，超时 900 秒。
- “脏内存”用例（`d*`）：把被测对象和调用新分配的块（整个容量）填成 0xcc，这样“漏写 0”的变异才看得出来（Python 分配器把新块和复用块都清零）。只用于经轨迹记录的 `operator new`；移植内联的 realloc 替身不知道这次填充，所以 `dirty_tail` 只填原缓冲区计数以后的部分。`d8209a0`/`d820a40`/`d820ae0` 在 Unicorn 里出错，已撤下。
- 以前的用例重做后，被它们杀死的变异体都重跑了（`killed case d*`、again 系列）。

结果见 22.6 表。

### 22.6 本棒结束时的状态

`tools/game-oracle/w1j1-mutants.tsv`（变异体号对应冻结副本，与工作区源码相同）：

| 文件 | 变异体 | 已杀 | 等价 | 不可达 | open | 未跑 |
|---|---|---|---|---|---|---|
| base | 2,288 | 1,532 | 26 | 40 | 265 | 425 |
| settings | 1,203 | 0 | 0 | 0 | 0 | 1,203 |
| transfer | 1,892 | 1,088 | 11 | 0 | 522 | 271 |
| nations | 20,985 | 17,774 | 3,131 | 2 | 78 | 0 |

- base 的 7 个超时变异体（`975ee0` 年份循环 #1515–1517、#1533、#1536，`9762d0` #1677、#1679）在新进程里单独重跑 400 秒仍不结束，记为“已杀（死循环）”。#29（共享行 `at()` 的循环变量 `i--`）仍是超时。
- 手写理由 64 条（`w1j1_mut_notes.tsv`，每条写行号和地址），如：qsort 只看比较结果的符号（`src/core/qsort.js`）；`00a4010e` 的非 `006c2b50` 比较器一支不可达（J1 唯一的 qsort 在 `006cba22`，传 `006c2b50`）；`operator new` 返回 0 的一支（new0）。
- 快慢工具对照（冻结副本，每个变异体一个新进程，慢工具 `--own` 只用整步轨迹）：base 5 个、settings 5 个，结论全部一致；settings#811 快工具由用例 `b7306d0-t1` 杀死、慢工具判存活（慢工具不跑用例，属预期）。
- 逐调用全查（`w1j1_all.js`，`copy/game-oracle/w1j1/all.json`）：300 个移植、64,629 次调用全同，无多读。台账 301 行全部 ported（`00404230` 由 todo 转 ported）。

**base 的 open 主要是“帧残留”**：变异只改了被测函数自己栈帧里的字节、被调函数的参数槽、内联调用的入口 esp 偏移，或 SEH 链（`fs:[0]`，TEB）。比较器在出口只比 `.data`、堆、分配器和参数区以上的调用者栈（17.1），这些字节函数返回后已是死数据，只有日后读未初始化栈的函数（`00806a10`、`007a1dc0`、`006cb590`）可能看到；嵌套运行（外层 J1 调用）里也没有看到。这一类包括 `00404230` 的 49 个（SEH 状态、帧内键对象的虚表、内联 CRT 调用的 esp）、共享行 `at()` 的参数步长（#25、#28）、`0097bba0` 的局部 STRING、`0097b010`、`004017f0`、`007fe700`、`00995b80` 等。它们不是等价（原版的未初始化读确实存在），也不能靠用例杀死。**是否把“帧残留”作为一类结论（例如要求对每个读未初始化栈的函数核对读取范围后记为等价），需要协调者决定**；在此之前所有行都被挡住。另一类是被重放的非 J1 被调函数的输入（如 `007aa020` 在清空数组前写的 +4/+8：被调函数是重放的，不检查它读到什么）。

### 22.7 fn-verified 和剩余项

`w1j1_verify.js --cases-ok`：fn-verified 0 → 0。每一行都至少被一项挡住：共享行的 open 变异体（帧残留 #25/#28、#29 超时、`loadLibraryA`/`getProcAddress` 替身 #1771/#1780/#1786、TEB 常数 #2185）挡住 base 的全部行；settings 的变异未跑；transfer 的 open 未重跑。

剩余项：

1. 帧残留的结论方式（上节），定下后补记 base 的 49+ 个。
2. settings 1,203 个变异体、base 未跑的 425 个、transfer 的 522 个 open（用本棒新用例重跑）和 271 个未跑。脚本 `scratchpad/w1j1-3/mut2.sh`（冻结副本、可续跑）。实测吞吐：每批 50 分钟约 200–300 个变异体（存活体每个 15–250 秒），按 `heavy.sh` 排队估计还要 6–8 批；建议把单个变异体超时降到 400 秒。
3. 分支 open 17（22.4），其中 `007aff50` 5 个要改整步输入。
4. base 存活体里尚无理由的非帧残留类：`00975ee0`/`009762d0` 的日期比较边界、`00a4010e` 比较器遇到空元素（#1375、#1377、#1380）、`00979980` 边界值、`007a7110`（n = 1 的用例没有杀死，计数恰为 1？）、`008209a0` 系列（脏内存用例在 Unicorn 里出错，已撤下）。

## 20. W1-GK：名字表和比赛事件配置（G、K 路）

### 20.1 范围和文件

- G 路：PERSON_NAME 的三张名字表（存档 222 的步 50→51、52→53、54→55，调用点 `00749e8e`、`00749ea8`、`00749ec2`，都调用模板实例 `00744e30`）。台账行 `00606830`、`0072c3a0`、`00744e30`、`00796c00`。
- K 路：比赛事件配置 `MATCH_EVENT_HANDLER::load_config 008ef950`（步 255→256，调用点 `0043c3b1`，读 `data/match events/events.cfg`），以及另外 16 行。
- 移植：`src/game/game-db-names.js`（`CMGameDbNames`）、`src/game/game-events-cfg.js`（`CMGameEventsCfg`）。
- K 步用到但属于别路、还没有移植的 6 个函数（`00401230` E，`007ffc20`、`0097ba10`、`0097bb50` J3，`009797b0`、`0097a7e0` I）也移植在 `game-events-cfg.js` 里，随 K 步一起比对，在 `w1k-claims.tsv` 里记为 `+` 行，不算 K 的台账行。所属分路以后可以搬走。
- 测试：`src/test/game-dbg*.js`、`src/test/game-dbk*.js`。工具：`tools/game-oracle/w1g_*`、`w1k_*`（`w1g_cover.py`、`w1g_ledger.py`、`w1g_mutants.py`、`w1g_mutate.js` 用 `--leg g|k` 切换）。生成数据在 `copy/game-oracle/w1g/`、`w1k/`。

### 20.2 G 路

- `00744e30` 是表模板的又一个实例：`w1g_template_check.py` 在 exe 上核对入口和类型 1–12 的代码与 `00742600` 相同，类型 0 是 0x20 字节的 PERSON_NAME（构造 `00606830`）。反向对照：拿非实例 `00796c00` 去比，报 DIFFERS；拿 F 路的实例 `00742e10` 去比，报 ok。
- 移植按 F 路的做法复制模板（栈深度 T-4、T-8、T-0x1c）。读方法 `00796c00` 依次读字符串、u16 +0x1c、u32 +0x18、记录头（`0071d0b0`），再放进 `0072c3a0` 选出的名字容器（表 +8 为 0x10 时取 DATABASE+0x40，0x11 时取 +0x44，其他取 +0x3c）。
- 三个整步都从快照回放到下一个快照，0 差异。三份抽样轨迹（59136、137487、19078 次调用）逐次相同，读检查通过。
- 定向用例：`0072c3a0` 的 7 个 +8 取值；表的计数 0 和 -1、检查标志低字节为 0；构造函数作用在脏槽上；读方法换一个下标；读方法写入已占用的槽。
- 检查标志为 1 的用例没有做：它会先删除数组里已有的名字（`00606b20` → J2 路的 `0071d2d0`，还没有移植）。

### 20.3 K 路：`008ef950` 的代码块

按 `copy/` 里的反汇编划分，地址是大致边界：

| 块 | 地址 | 内容 |
|---|---|---|
| A | 008ef950–008efa3d | 局部变量，取当前语言；已为该语言加载过就直接返回 1 |
| B | 008efa3d–008efb40 | 语言 id → 语言文件夹名（跳转表 `008efa93`） |
| C | 008efb40–008efc3f | 重置事件表 `008ef780`，拼出文件名并打开（`009750a0`）；打不开时返回 0 |
| D | 008efc3f–008efcae | 行循环：读一行（`009754e0`），按首字符分派（跳转表 `008efc9d`；`#`、空行和换行跳过） |
| E | 008efcae–约 008f0700 | `=` 行：先收尾上一个事件（末条文本全空就删掉；没有文本或 INGAME 为空时记错；按权重换算），再读 id、8 个字节、两个字符串 |
| F | 约 008f0700–008f0b00 | `>` 行：新建或重用末条文本，读两个 u16 |
| G | 008f0b00–008f10cd | I/R/i/r 行：选目标字符串（INGAME +4、REPORT +0x10，其他 +0x1c），比较语言（通用语言或当前语言），取冒号后的文字，检查 `<` 标记（跳转表 `008f0fcf`） |
| H | 008f10cd–结尾 | 未知首字符记错；关闭文件，记下已加载的语言，清理 |

- 记错路径都会调用 `0097ef40`、`0097bdb0`、`00981390`（`00981390` 最终调用 USER32 的 MessageBeep）。这三个函数在 222 里从不执行，也不在 W1 台账里，所以没有移植。移植版在这些位置照原样调用，运行时报“not ported”。
- 整步 255→256：0 差异，eax 低字节相同。轨迹 `events`（24 个函数，抽样 356 次调用）逐次相同，读检查通过。
- 定向用例共 18 组，全部通过：
  - `0097a0f0` 23 种文字；`00979ab0` 12 个值；`0050b1d0` 越界下标；`009797b0` 正向复制、n=0、n=-1；
  - `00458d10` 删除的各种组合；`007ffc20` 各种标志；`008ef400` 空槽；`004f94a0` 改尺寸；
  - `009747d0`、`009754e0` 的停止标志、退回字符、字节模式、字节序、长行、CR/CRLF、文件结束；
  - `008ef950` 21 种：用自造的小配置文件（关键字和语言名在生成用例时从原版内存读出，不写进代码），包括 LF/CR 行尾、大端、无 BOM、空文件、没有语言对象、已加载、11 个语言 id；另有文件不存在 1 种。
- 用例工具新增三种改动（Python 和 JS 两侧都实现）：`fput` 往流的文件里写字节，`vfile` 设定一个文件的内容，`vdel` 删除文件。

### 20.4 发现

1. **预言机的 `swscanf %x`**（`crtfmt.py`）不接受 `0x` 前缀，所以 `"0x10"` 读出 0，而 msvcr71 读出 16。`0097a0f0` 遇到 `0x` 开头的文字会走这条路。真实的 events.cfg 里没有这种写法，所以不影响整步结果，但 `=0x..` 用例里的结果跟着预言机，不是真机的值。
2. **预言机的 `wcscoll` 是 Python 替身**（`machine._wcscoll`），它的读不进读记录。`0097a7e0` 的移植按替身的方式读（不记录）。J1 的 `0097a3d0` 用 `crt.js` 的 `wcscoll`，读会被记录，所以在 K 的读检查里会多读一个地址。处理办法是测试侧在 `game-dbk-link.js` 里包一层，让这次比较的读不进记录，J1 的文件没有改动。这件事要告诉 J1。
3. **`w1g_mutate.js --cover`（照搬 F 路的工具）不可靠。** 它按 V8 块覆盖为每个变异体挑选检查单元，结果会漏掉实际执行到该行的单元：G 的第一轮里，构造函数偏移的变异被判存活，全量重跑后才被杀。因此 G 的变异全部改用全量检查（每个变异体一个新进程，跑全部单元）。F 路的结果可能也有同样问题。
4. `0072c3a0`、`00796c00`、`00606830`：存活的变异体逐条写了理由（`w1g_mutants.py` RULES），包括 `0071d0b0` 不读第二个栈参数、放入时只看标志的低字节、对象指针不会是 1 或 -1、u32 写成 `>> 0` 在这里等价等。

### 20.5 结果和未完成

- 台账：G 3 行 fn-verified，`00744e30` step-verified（和其他模板实例一样：类型 1–12、检查标志、分配失败这几个方向，以及模板里的 162 个存活变异体，要等 J2 的 `0071d2d0` 和 H 路的构造函数）。K 1 行 step-verified，16 行 ported。
- K 未完成：
  1. 整文件变异：约 2200 个变异体，每个都要跑整步加轨迹，留给下一棒，分几次 heavy 任务跑；
  2. 未覆盖的分支：`008ef950` 128 个（大多是记错路径，还有行内取字符时越界返回 0 的分支，因为循环条件已经保证不越界，可以论证走不到）；`007ffc20` 11 个（用例跑了，但方向没有记上，需要查）；`008ef780` 2 个（第二次加载、分配失败）；`004f93f0` 4 个（属于后面的函数 `004f9420`，不是本函数的代码）；`0097a0f0` 3 个；`009754e0` 1 个；`009c6690` 2 个；
  3. 语言 0xf4242（ZH）的用例会走到记错路径（自造文件里有一行会被判错，还没查是哪一行）。


## 25. W1-H：人员和球队（H 路，第一棒）

范围：人员表 `00742a00`（存档 222 里 38,221 个新块）和 TEAM / NATIONAL_TEAM 表 `00746a40`（2,294 块），W1 账本里 126 行 H，另加 `00401680`（E 路认领、没移植，类型 7 的构造函数）共 127 行。认领表 `tools/game-oracle/w1h-claims.tsv`，账本 `tools/game-oracle/ledger-w1h.tsv`（`w1h_ledger.py` 生成）。

**模板：** 两张表都是 W1-E 的 13 路类型模板。`tools/game-oracle/w1h_template_check.py` 在 exe 里逐条核对（反向对照：换成 `00742e10` 仍一致，换成没有类型分支的 `00796c00` 报“不一致”，退出码 1）。人员表的类型 0 是内联的 0x14 对象（一个文本），TEAM 表的类型 0 是 `0044bab0`（TEAM_BASE）。人员类型 1–9 用虚基类：模板调 PERSON 部分的 vf3，它是一个“减去虚基位移再跳转”的转接函数（`004023e0`、`0076e5e0`、`00790a80`、`00798130`、`0079a430`、`00771c80`）。

**代码块（按人员类型）：** 读函数的参数都是 (this, stream, a2, database, 表 +8, 序号, a6)：a6 读本类自己的字段，a2 再读各个基类部分，最后都落到 PERSON 读 `00723340`。

| 块 | 类型 | 构造 / 读 | 主要被调 |
|---|---|---|---|
| H1 模板 | 表 | `00742a00` / `00746a40` | 同 E 的模板，栈深度照原版 |
| H2 球队 | 10、11 | `00752240`、`0078c840` / `007501d0`、`0078c380`；TEAM_BASE `0044bab0` / `0074d760` | `005cdab0`、`006702b0`、`004df600`、`007d6d00`、`007a5490` |
| H3 PERSON 与共用部分 | 全部人员 | `00723340`、`00799af0`；共用读 `00761770`（合同、报价、关系、文本数组） | 合同 `00767fc0`→`00522ca0`/`006bfab0`/试训，读 `0078cdf0`、`0079bc60`、`00762480`、`00764790`、`00974330`；报价 `0078fca0`、`005db8f0`；关系 `00761720`、`0079a660`；`0079c600`；`00722910` |
| H4 球员 | 2 | `0076e5f0` / `0076df50` | 属性块 `007999d0`、`00799330`、`00799250`、`0078ca00`；伤病和禁赛 `00797150`、`00772070`、`00782a90`、`00783750`、`00785320`；状态 `00782620`、`00782470`、`00782360`、`00782090`、环形数组 `004ccad0`；纪律 `007a5b40`、`007a5c20`；引用 `0073bbe0`、`0073bf10`、`00734f80`、`00468500` |
| H5 非球员 | 1 | `00791550`（E）/ `0078ff00` | |
| H6 球员兼非球员 | 3 | `0079a2f0` / `00799fc0` | 版本 0x8f 起多两个字节 |
| H7 裁判 | 4 | `00798010` / `00797ab0` | |
| H8 退役 | 5 | `00721ef0` / `00796e30` | |
| H9 虚拟球员 | 7 | `00401680` / `0072a010` | |
| H10 人类经理 | 9 | `00771c90` / `00771570` | 选项 `0076e9e0`、`0076e960`、人员引用 `00741360`；计时器 `0076ee40`、`00998fb0`（GetTickCount）；带键对象 `0099be80`、`0099be20` 及其登记表里的类（第二棒） |

类型 6（`00723220`）和 8（`00726de0`）存档 222 里没有。

**原版怪行为（照搬）：**
- `0078cdf0` 把 8 字节的栈上局部变量整体追加进条款数组，条款读 `00764790` 只写其中的第 0 字节和 +4，第 1–3 字节是没初始化的栈。移植里这块局部变量放在与原版相同的栈地址（`frame`/`at`），目的是让写进堆的旧栈字节与原版相同；人员步骤还没跑通，这一点尚未验证。
- 多处把“流”参数的栈位当计数器或临时变量用（`00782620`、`00782470`、`0079c600`、`00771570`、`00741360` 等），移植用 `argSlot` 照做。
- `00771570` 里字符串缓冲指针不判空就读 +4，照搬。

**结果：**
- TEAM 步骤（`00749f85`）从快照重放：0 差异，返回值一致（`src/test/game-dbh.test.js`）。反向对照：第 8 次 TEAM_BASE 读后改一个字节，比较报出差异。
- 人员步骤（`0074a004`）还跑不完：走到人类经理的带键对象（`0099be20` 登记表里的工厂 `0044a9e0` 等）时遇到未移植函数而停止。测试里记为 todo。
- 账本：127 行，step-verified 12（只在 TEAM 步骤运行的行），ported 84，todo 31（带键对象一组 28 行和 atexit 三行；atexit 用 `game-util.js` 的替身，只读不记）。

**留给第二棒：**
1. 移植带键对象一组（`0044a9e0`..`0044ada0`、`00445740`、`00445bc0`、`00457030`、`004f4e00`、`006e00f0`..`006e24f0`、`009b0a70`..`009b3300`），让人员步骤 0 差异；查 `0078cdf0` 的旧栈字节是否一致。
2. 复制 F 路工具做 `w1h_trace.py`、`w1h_cases.py`，跑调用级轨迹和读检查；类型 0、6、8，各合同和纪律类型，以及各版本门补定向用例。
3. 变异测试（不用 `--cover` 剪枝）。

## 26. W1-H2：人员和球队（H 路，第二棒）

### 26.1 带键对象（人类经理的筛选器）

- 移植了 `0099be20` 登记表里的一组类（`game-db-people.js` 新的一节）：四个工厂（`0044a9e0` 球队筛选表、`0044acd0` 新闻筛选表、`00445740` 新闻筛选器、`00445bc0` 阵容筛选器）、两个表的构造（`0044aa40`、`0044ad30`）和读（`004f4e00`、`0044ada0`，都先调 `009b0b60`）、筛选器基类构造 `009b1130` 和读 `009b0a70`、两个子类构造（`006e10f0`、`006e1f80`）和取规则的 vf17（`006e1160`、`006e1fb0`）、五种规则的构造和读、两种数组追加（`0044aab0` 经 `00457030` 扩容，`009b3300` 内联 realloc 重试）。
- 列表工厂返回对象 +0x10（读方法所在的那一部分），筛选器工厂返回对象本身；`009b0a70` 取到规则后不判空就调用它的读，照搬。
- 存档 222 里没有出现的两种新闻规则构造 `006e0cc0`（'nclr'）、`006e0f60`（'ncor'）也移植了，供定向用例用。键值按原版的比较常数（大端读作四个字母：'ncfr'、'nsfr'、'ncor'、'nclr'、'psfr'、'sqfr'、'vpfr'）。
- 另外移植了人员类型 6、8（存档 222 没有）：构造 `00723220`、`00726de0`，读 `0079c470`、`0079c8a0` 及其转接 `007232c0`、`00726f30`。这些不在 W1 台账里（没执行过），只由定向用例检查。

### 26.2 人员步骤 0 差异；合同条款的旧栈字节

- 带键对象补齐后，人员步骤（`0074a004`）第一次跑完，差异只剩合同条款数组：每条 8 字节的第 1–3 字节。
- 用 Unicorn 写钩子查到来源：`0078cdf0` 的 8 字节局部变量（入口 esp − 8）在原版里此前最后一次被写，是 `00767fc0` 调用 operator new `009740c0` 时，new 的第一条指令 `push esi` 把调用者的 esi 存到了同一个栈地址。条款读 `00764790` 只写第 0 字节和 +4，所以第 1–3 字节就是那个 esi 的高三字节。
  - 从 `00761770`（共用读）来的合同：esi 是流指针（`00761770` 全程把流放在 esi）。
  - 从 `0078fca0`（合同报价）来的合同：esi 是报价对象本身。
- 移植的做法：`00761770` 和 `0078fca0` 改为在原版的栈深度上调用 `00767fc0` 和合同读（`at`：分别是入口 − 0x40 / − 0x44 和 − 0x14 / − 0x18），`00767fc0` 对类型 0、1、2、5 会调用 new，这时在原版 `push esi` 的地址（入口 − 0x4c / − 0x20）写入调用者的 esi（流指针 / 报价对象）。`makerSavesEsi` 写明了这一点。
- 结果：人员步骤从快照重放 0 差异、死字节 0 差异、eax 一致；测试由 todo 改为正式测试。反向对照两项：人类经理的位置规则（`006e1a80`）写错一位；第 41 次起的合同读把那块旧栈字节改一位。两项都被报出。
- 另修了两处与原版读法不符的地方（读检查发现）：`00741360` 的初始化守卫原版先按字节测试（`test byte`），只有未置位时才按双字或上；移植原来总按双字读，多读了 3 字节。`004ccad0` 的返回值原版只有 al 有意义（规格改为 `u8`）。

### 26.3 轨迹和读检查

- `tools/game-oracle/w1h_trace.py`：`w1g_trace.py` 配置成 H 路（照 `w1k_trace.py`），H 行和 `+` 行（`+E` 的 `00401680`、`+J3` 的 `004df600`，后者是第一棒漏记的认领，已补进 `w1h-claims.tsv`），加上没有函数表条目的被调函数和类型 6、8。
- H 函数里有几处尾跳转到别路的代码（`00404730` 跳到持有者的 vf9 `0079e100`，`0078fec0` 跳到 `0075eba0`，`0073bbe0` 跳到 `007383a0`，`007a5b40` 跳到 `007a5b00`）。这些目标不挂钩时，跳转者的调用要等到别的函数的 ret 才被收尾，返回值和状态都对不上（第一版轨迹里 `00404730`、`0078fec0` 就是这样报错的）。现在把这些目标也挂上钩（只用来收尾，不检查）。
- 两份轨迹：TEAM（332 个事件）、people（2296 个事件），重跑与快照一致（`rerun_differs` 为空）；读检查 166 + 1148 次被记录的调用。`src/test/game-dbh.test.js` 逐次比对全部通过。
- 规格 `src/test/game-dbh-spec.js`：全部 H 移植（含新增）的参数和返回宽度。
- 反向对照（内存里换掉移植）：改规则的一个字节 → 8 个函数报差异；`0076e920` 多读一个 .data 字节 → 读检查报出 4 个函数；`0099be20` 的返回值加 0x100 → 8 个函数报错；不改动时 0 报错。
- 资源：轨迹的选择和记录两遍 Python 峰值 2.8 GB，用例生成峰值 4.4 GB，超过 2 GB 的约定（都在 heavy.sh 下单独运行）。下一棒应把 people 的用例按函数分几次生成。

### 26.4 定向用例

`tools/game-oracle/w1h_cases.py`（借 `w1e_cases.py` 的构建器，同 `w1f_cases.py` 的做法），输出 `copy/game-oracle/w1h/cases/`，回放用 `src/test/game-dbh-check.js`（`game-dbg-check.js` 的 `forLeg`）。共 108 组。

| 组 | 内容 |
|---|---|
| `00742a00-t`、`00746a40-t` | 表实例只读一条记录：类型 0–12、13、0x7f、0x80、0xff（其后字节清 0），类型 0、6、8 再各用原有字节；计数 0、−1 |
| `00767fc0-t`、`007a5b40-t` | 合同类型 0–7、0xff、0x100、0x105；纪律计数类型 0–6、0xff、0x100、0x104 |
| `0099be20-k`、`006e1160-k`、`006e1fb0-k` | 登记表找不到的键、没有登记表；两种筛选器的全部规则键和相邻值 |
| `<读>-v`（17 个函数） | 每个版本门 K 的 K−1、K、K+1；流缓冲区其余部分清 0 并在缓冲区末尾截断文件，计数都是 0，读多少由版本决定；其余条件（a2、a6）保持为 1 |
| `<读>-a`（13 个函数） | a2、a6 各为 0、都为 0、低字节为 0 而高位非 0；原字节和清 0 两种 |
| `<读>-f`（约 50 个函数） | 在每个字节处读失败 |
| `<构造>-d`（28 个） | 在非 0 的块上构造 |

- 已知缺口（`game-dbh-check.js` 的 `GAPS`，测试和变异工具都用它）：人员表的类型用例里，类型 10、11 的记录走到 NATIONAL_TEAM 的删除析构 `0078c8c0`（经 J2 路的 `0071d2d0`），类型 12 走到 F 路的 `0075b680`，都没有移植；这三个用例只允许以这条错误停下。
- 没做的：五个引用读（`0073bbe0`、`0073bf10`、`00741360`、`00734f80`、`00468500`）的流是第二个栈参数，`w1e_cases.py` 和 `game-dbg-check.js` 的 `eof` 只认第一个参数，所以没给它们单独做截断组，它们的失败分支只能由调用者的截断组间接走到；七个大读函数（`00771570`、`00761770`、`0076df50`、`0078ff00`、`00799fc0`、`007501d0`、`0078c380`）的逐字节截断太多，留给下一棒（建议先用 F 路 `probe()` 找出每个读的位置，只在读开始处截断）。

### 26.5 分支方向

- `tools/game-oracle/w1h_cover.py`（`w1g_cover.py` 的副本）。轨迹和用例合计 96 个函数，551 个方向没有走到。
- `w1h-directions.tsv`：58 个分配失败方向（operator new 或池取槽之后紧接着判 0 的跳转，替身分配器不会失败），用扫描找出，抽查了 3 处。剩 493 个开放方向，主要是：大读函数的读失败分支（见上）、`007383a0`（流没有标志时的引用读，没有移植，存档 222 不走）、`00741360` 的类型 2/3/8 分支、`00722910` 的跳转表、数组扩容的 realloc 重试、表实例的检查标志路径。

### 26.6 变异

- `tools/game-oracle/w1h_mutate.js`（`w1g_mutate.js` 的副本）：单元是两个步骤、全部用例组（每组跑完，不在第一个失败处停）和两份轨迹；不能用 `--cover` 剪枝（文件头写明）。`w1h_mutants.py` 收集到 `w1h-mutants.tsv`，账本把被变异文件里没跑的变异体算作未解决。
- 反向对照：两个随手抽的变异体（`#7350`、`#1089`）都被人员步骤抓到；未变异的源码在每次运行开始时先过一遍全部单元。
- 变异体总数：`game-db-people.js` 7824，`game-db-team.js` 约 1058。本棒只在冻结副本里跑了 people 新一节（类型 6、8 和带键对象）的开头：`#6533`–`#6662` 共 130 个，杀 81、存活 49，没有超时。
  - 杀掉的都记了抓到的单元（多为 `cases:00742a00-t#10`）。
  - 存活的 49 个集中在类型 6、8 的构造（`00723220`、`00726de0`）：虚表、位移和 `top` 分支。探针确认这两个构造在 `00742a00-t` 用例里确实执行（`top` 为 1），但改掉它们写的内容用例比不出来。估计是记录读完后对象被释放或不在比较范围内，需要下一棒查清，再补用例（例如让类型 6、8 的记录读成功并留在表里）。
- 其余约 8700 个变异体没跑，留给下一棒（每个约 25 秒，三路并行每小时约 400 个）。

### 26.7 台账和未完成

- `ledger-w1h.tsv`（`w1h_ledger.py` 重写：两个文件，两步执行到的行都算步骤验证）：第一棒结束时 127 行（步骤验证 12、已移植 84、待做 31）；现在 127 行：步骤验证 124、待做 3（atexit 的三行）。没有一行升到 fn-verified：方向还有 493 个开放，变异只跑了一小段。
- 下一棒：
  1. 查清类型 6、8 构造的存活变异（见 26.6），补用例。
  2. 跑完其余变异体（people 和 team 两个文件），超时的单独重跑。
  3. 大读函数的逐读截断组；五个引用读（流在第二个参数）的截断组，需要先让 `game-dbg-check.js` 的 `eof` 支持指定参数（那是共享工具，要先认领）。
  4. 逐个处理 493 个开放方向：补用例或写走不到的理由，记进 `w1h-directions.tsv`。
  5. 用例生成按函数分批，把 Python 峰值压到 2 GB 以下。
  6. 等别路移植后去掉 `GAPS`（`0078c8c0`/`0071d2d0`，J2 路；`0075b680`，F 路）；`007383a0` 没有移植。
  7. 给 J1、K 两路的提示：`00741360` 的守卫现在按字节读。

## 24. W1-J1-4：J1 的验证收尾（第四棒）

本棒按协调者的决定处理“帧残留”存活体（标准不放宽，要逐个证明没有读到改动过的字节），同时补上“被重放的非 J1 被调函数读什么”这一缺口，并继续跑整文件变异。12-17 协调者改用 G5 标准后提前收尾；台账按 G5 只做一件事：整步 `007aff50` 里运行到的行记为 step-verified。

### 24.1 原版的输入集（`tools/game-oracle/w1j1_inputs.py`）

在 Unicorn 里重跑整步（入口、出口钩子与 `w1j1_trace.py` 相同，记录号一一对应），挂全内存的读写钩子，Python 替身经 `uc.mem_read` / `uc.mem_write` 的读写也算。对每个打开的调用记“先读后写”的字节及其值（即该调用入口时的值）：

- 被重放的调用（别路函数）：各区域全部输入（栈、TEB、`.data`、堆），返回地址除外（移植版不压返回地址）；
- J1 调用：只记入口 esp 以下的栈和 TEB（即它没写过就读的残留字节，以及 SEH 链头 `fs:[0]`）。

结果 `copy/game-oracle/w1j1/step2.inputs.json`：337,070 条记录，107,160 个调用有输入，重跑与原版无差异，约 15 秒。`--case <名>` 对 `w1j1_cases.py` 的用例做同样的事（写 `cases/<名>.inputs.json`，本棒没有用到）。

### 24.2 帧残留检查（`tools/game-oracle/w1j1_frame.js`）

`src/game/game-rules-replay.js` 加了一个只观察、不改变比较结果的钩子 `opts.on`（每个匹配上的调用在入口和返回时回调，带记录号、地址和 runtime）。工具从第 0 条记录跑整步（J1 全部是移植，其余重放），在每个有输入的调用入口读移植版内存里这些字节，在每个移植返回时读 `fs:[0]`：

- **干净源码**：写参考值（二进制，`--ref`），并报告与原版不同之处。结果：570,490 个读事件、583 万字节，与原版的差别只在 exe 的导入地址表（`00ab5000`–`00ab5344`，原版的模拟器把它绑到替身上，移植版的 `.data` 映像保留文件里的值，移植从不经它调用）。也就是说，整步里每个被重放的调用拿到的输入（含栈参数和它自己读的残留栈）、每个 J1 移植读的未写栈和 `fs:[0]`，都与原版逐字节相同——第 22 节说的 `007aa020` +4/+8 在整步里也是这样。
- **变异体**：逐个读事件与参考值比较。改动的字节在干净源码等于原版处被读到，记“已杀（input）”；干净源码本就与原版不同处被读到，记“reach”（无结论）；一个也没读到，记“noreach”。另记被变异的行和所在移植在这次运行里执行了几次（行首插计数；整步里只在被重放调用内部出现的移植，其代码根本不跑，noreach 没有意义，记“notrun-here”）。
- **`--readcheck a,b`**：对变异体跑 `w1j1_all.js` 的读检查（移植版不能读原版这次调用没读的字节）。

反向对照（都在冻结副本上，各一个新进程）：

1. 变异体 base#82（`0097b010` 把 SEH 状态写到 E-5）单独跑：noreach。在它改动的字节 `307fea8b` 上，于其后第一个调用（记录 336984，`0097ac50`）植入一次读（`--plant`），干净源码和变异体都带上这次植入：报告 `reach … 307fea8b stack esp+b mut 0 clean 51`。
2. 在副本里让 `at()` 给 `operator new`（`009740c0`，重放）的栈参数槽写错一个值（传给 JS 的参数不变，原比较器查不到）：干净模式报告 `009740c0 stack` 761 次调用、每次 `esp+4` 不同；未改动的源码没有这一行。

### 24.3 结论用法

- **帧残留等价**：只改函数自身帧（SEH 状态槽、帧内局部、内联调用的 esp）的变异体，若整步 noreach，记 equivalent，理由写明“w1j1_frame.js：570,490 个原版读事件都没读到改动字节”。本棒记了 base 103 个（`w1j1_mut_notes.tsv`）。**注意**：这 103 个是在加入“行执行次数”之前跑的，没有确认被变异的行在整步里都执行过（大多是入口直线代码，执行是显然的，但没有逐个证明）；下一棒应用新版工具重跑一遍再确认。
- **输入检查已杀**：base#25、#28（共享的 `push` 步长）、#2185（TEB 常数）、#582、#1041/#1046/#1052（`0097bba0` 交给 `0097ac50` 的参数）。
- **读检查已杀**：base#52/#54/#57、#1152/#1185、#1481/#1485/#1555、#1702/#1708、#1771（共 11 个）。
- 代码推理的等价/不可达（`w1j1_mut_notes.tsv`，每条写行号或地址）：`staticDate` 不用的 sp/dtor 参数，`00976090` 的 `r > 7` 永不成立，闰年式的冗余第一项，`00975ee0` 只在年份不同时起作用的“日比较”项，`00eecc81` 的错位写被随后的写覆盖，`freeLibrary` 返回值无人用，`009dcf40` 中 `*ecx` 随后被覆盖，`0097cd70` 返回 this（`0097cdba`）所以 `: 0` 一支不可达，三个文件头 `&&`/`||`，settings 的 `{ rawStack }` 无人读。
- base#29（`push` 循环 `i--`）在新进程里单独跑 1500 秒不结束（上一棒 400 秒），记“已杀（死循环）”。
- 模块替身：新用例 `b9dcdc0-loaded2`、`b9dcdc0-otherh` 杀死 base#1769/#1770/#1778/#1779/#1780/#1782/#1784/#1786/#1787（各单独重跑，1500 秒上限）。

### 24.4 新用例和分支

`w1j1_cases.py` 新增：`b7306d0-none`（不匹配任何项的名字，自己的 ASCII 文字）、`b975ee0-afterday`/`-before2`、`b976090-1500`、`b9762d0-zero`、`b7a7110-n1e`、`b9dcdc0-loaded2`/`-otherh`、`b8089d0-wrap`、`b7cee40-2021`/`-1993`、`dn8209a0`/`dn820a40`/`dn820ae0`（只把新块填脏，父对象不动；第 22 节的 `d820*` 因父对象被填而在 Unicorn 里出错）、整步 `bstep-nofixed`、`bstep-nofunc`、`bstep-seeding`（在模拟器里把 `00c1ee34` 的 14 字节复制到 `00c1ee5c`）。全部与移植版逐调用相同。`bstep-empty`（同时清空国家表）在 Unicorn 里出错，已换成 `bstep-nofixed`。

分支（`w1j1_branches.tsv` 重算）：748 个方向中整步 393、用例 175、不可达 168，**open 12**（第 22 节 17）。收掉 `007307ef`、`007307fe`、`007b0287`、`007b028b`、`00808aa5`。仍 open：`006cb783`、`00732251`、`007a1eb6`、`007a68f1`、`007a6932`、`007b01d5`（`bstep-nofixed` 改的字节在循环前被重写，没有走到）、`007b020a`、`007b02db`（`bstep-seeding` 没有让 `007a6960` 找到函数）、`007cef28`、`007cef36`（两个年份用例没有走到）、`0097bc22`、`0097bc4e`。

### 24.5 W1-GK 的提示（`0097a3d0` 的 wcscoll）

J1 不需要放宽：`w1j1_cov.py` 自第 17 节起把替身经 `mc.read` 的读记进当前调用的读集，`machine._wcscoll` 经 `mc.u16` → `mc.read` 读两段文字直到结尾，所以原版读集包含这两段文字；移植版的 `crt.js` `wcscoll` 逐单元比较、在第一个不同或结尾处停，读集是它的子集。`w1j1_all.js` 的结果（无多读）成立。

### 24.6 本棒结束时的状态

`tools/game-oracle/w1j1-mutants.tsv`：

| 文件 | 变异体 | 已杀 | 等价 | 不可达 | open | 未跑 |
|---|---|---|---|---|---|---|
| base | 2,288 | 1,813 | 146 | 41 | 285 | 3 |
| settings | 1,203 | 943 | 2 | 0 | 258 | 0 |
| transfer | 1,892 | 1,088 | 12 | 0 | 521 | 271 |
| nations | 20,985 | 17,774 | 3,131 | 2 | 78 | 0 |

- 本棒跑完 settings 全部 1,203 个和 base 余下的 425 个（单个超时 400 秒）；transfer 的 522 个重跑和 271 个未跑没有开始（G5 后停止新批次）。
- base open 285：268 个存活，17 个是 SEH 共享行（832–838 行，慢路径）的超时。settings open 258 都是存活，其中约 150 个是帧存储（`E - 4` 的 SEH 状态等），本该用帧检查处理，因 G5 停止没有跑。
- 台账（G5）：`ledger-w1j1.tsv` 加了第三列 note；301 行全部在整步 `007aff50`（存档 222，`step2.trace`）里运行（内联的按 `fast/inline.json`），整步 0 差异（`game-rules.test.js`），全部记为 step-verified。fn-verified 留待以后。

### 24.7 剩余项

1. 用带“行执行次数”的 `w1j1_frame.js` 重跑 base 的 103 个帧残留等价，以及 settings 的 258 个、base 其余存活体（脚本 `scratchpad/w1j1-4/j8.sh`、`framerun.sh`，每个约 27 秒、4 GB，只能单进程）。
2. transfer 的 793 个（522 重跑、271 未跑）；base 的 17 个 SEH 行超时（建议直接上帧检查）。
3. 12 个 open 分支；base 存活体中 `007fce00` 的清零循环（要脏内存用例）、`00a4010e` 比较器的空元素（#1375/#1377/#1380，要 9 个以上含空指针的数组）、`0097bba0` 的两个 open 分支相关行。
4. 用例的输入集（`w1j1_inputs.py --case`）已能生成，帧检查还没有在用例上跑过：只在用例里执行的行，其 noreach 不算数。


## 23. W1-F3：F 路验证收尾（第三棒）

2026-12-17 按协调者通知（G5）提前收尾：整文件变异没有全部跑完，台账只按 G5 标了 step-verified。

### 23.1 新用例组（`w1f_cases.py`，新键名，旧文件不变）

位置都用 `probe()` 找：在原版里挂钩各流读取函数的入口，记下每次读取的目标地址和当时的流位置，不靠猜。

| 用例组 | 内容 |
| --- | --- |
| `007581e0-h` | CLUB 记录 507：+0xa0 / +0xa1 两个字节取 0x14、0x15、0x13、0x16、0、1、0x80 等（两处“1..0x14 之外改为 1”的上下界，548、550 行）；+0xa8 取超出 32 位乘积的值（0x80000000 等），+0xb0 为 0 或 0x80000000（`_ftol` 取低 32 位） |
| `007581e0-t` | +0xdc 循环放一个工厂类型 0 元素，版本 0x6e / 0x6f / 0x70 / 0x93，在其每次读取处截断（类型 0 读取 `00796540` 的版本门 0x6f）；类型 6（`00796420`）在每次读取处截断；类型 2 / 0x0a / 0x80（无对象） |
| `007581e0-u` | 同上，元素字节全部非 0 |
| `007581e0-w` | +0xac、+0xb0 的上下界；+0xb0 = 1 / 2；参考值 0x7f00 的 2.5 倍；版本门 0x59（+0xa5）、0x1e（+0xdc 计数为字节）、0x37（+0x124 计数） |
| `007581e0-s`、`00752470-s`、`0075c250-s` | 入口 esp 以下的死栈填非 0，在每个读进栈上局部变量的读取处截断（失败时局部变量保留死栈的值） |
| `0075c250-f` | NATION 版本 0x21：+0xd2 的浮点经 `_ftol`，环形数组的浮点；信号 / 安静 NaN、无穷、2^31、2^32 + 512、2^63 等 |
| `009742f0-n`、`0075d930-n` | 双精度读取和浮点数组追加：信号 NaN（高位、只在低位、字节反转之后才是 NaN）、无穷，两种字节序 |
| `0075e290-r` | 环形数组写入下标 start + count = 8 |
| `0077cfb0-p`、`0077a930-p`、`00776640-p` | 财务读取：记录字节全部非 0（读错位置会显出来），两种字节序 |
| `00752470-v` | TEAM_CONTAINER 读取在版本 0x59 / 0x5a / 0x5b |
| 十一个 `<构造>-d` | 构造函数在非 0 的块上运行（块和前后各 16 字节填非 0）：`00755360`、`00759a40`、`0075b320`、`007995a0`、`007a1b80`、`00795ef0`、`0075e720`、`0075e630`、`004b32c0`、`00401760`、`00793310` |

反向对照（`scratchpad/w1f3/rev.js`，内存中改源码）：`0x18`→25（财务读取）、`p + 8`→`p + 9`（`00755360`）、类型 6 的 +0x10→17、`p + 0x44`→69（`00759a40`）各自让对应用例组失败，未改动的代码全部通过。

### 23.2 D5：信号 NaN

Unicorn 的 x87 在 fld 一个信号 NaN 时不把它变成安静 NaN，真实 PC（无效运算异常被屏蔽，FPCW 027f）会。按 D5 以真实 PC 为准：`w1f_cases.py` 在三条 fstp 之后（`0075d952`、`00974311`、`00974318`）把存下的信号 NaN 置上安静位，其他什么都不改。移植（`f32copy`、`readF64`）本来就按真实 PC 写，不改。核对：加钩子前 `0075d930-n` 的 0–2、`009742f0-n` 的 0/1/4–8、`0075c250-f` 的 16–18 与移植不同；加钩子后这些用例变了、其余用例逐字节不变，移植全部通过。

### 23.3 发现的差异（未修）

`007a1c10-s`（LEAGUE_BODY_CLUB 读取，死栈非 0、流在读取中途结束）的第 1–5 个用例不一致：在 CLUB 读取之前，原版的三次读取（`007a1c10` 自己的 u32、u32、u8）把它们的栈帧留在之后 CLUB 读取的栈帧所在处；后面某次读取失败时，未写的局部变量读到的是这些字节，而移植的被调函数把局部变量放在 JS 里，读到的是更早的死栈。只在 LEAGUE_BODY_CLUB 记录读取失败（文件损坏）时出现。用例文件留在 `scratchpad/w1f3/held/`，没有放进 `copy/`，测试保持全绿。

### 23.4 工具

- `w1f_mutate.js`：`--alarm S`（每个变异体的时限，默认 180 秒；不剪枝的整轮要更长）。
- `w1f_ledger.py`：没跑到的变异体按开放计；模块级的表（`TYPES`、`F_INSTANCES`）只归用到它们的表实例，不再归文件里的每个函数（反向对照：改前 699 行属于全部函数，改后只属于五个表实例）；按 G5，在五个整步里执行到的行记为 step-verified，并写明是哪一步，不再给 fn-verified。
- `w1f_mutants.py`：新增等价 / 不可达规则，各带地址或行号理由（流读空后后续读取都失败、指针不会是 1 / -1、新块是 0、`0071d0b0` 不读第二个栈参数且恒返回 1、`_ftol` 的 32 位分界、存相同值的边界等）。

### 23.5 变异结果

冻结副本 `scratchpad/w1f3/frozen3`（第一遍，`--cover` 剪枝）和 `scratchpad/w1f3/r4/frozen4`（含本棒全部用例组，不剪枝重跑存活者）。

| 文件 | 变异体 | 杀 | 等价 | 不可达 | 开放 | 未跑 |
| --- | --- | --- | --- | --- | --- | --- |
| `game-db-club.js` | 2825 | 2462 | 70 | 66 | 227 | 0 |
| `game-db-geo.js` | 1185 | 1025 | 25 | 4 | 131 | 0 |

- 杀的都记了抓到它的单元。club 第 497 行三个变异体在两个新进程里都超时，记为杀（死循环）。
- 不剪枝重跑（协调者要求）：club 的存活者跑了 293 个，0 个因剪枝而误判为存活（重跑中杀掉的 125 个都是本棒新用例组杀的）；club 还有约 85 个、geo 的 160 个存活者没来得及不剪枝重跑；表实例区（699–740 行）的 110 个开放变异体没重跑。geo 第一遍时 frozen3 还没有 `-d` 组，geo 构造函数的约 80 个存活者预计会被它们杀掉，没来得及跑。
- 开放的主要类别：表实例的类型 1–11（699–740 行，等其他路的构造和读取，见 21.5）；geo 和 club 构造函数里移位的存 0（应由 `-d` 组杀，未跑）；teamRead / NATION 读取的局部变量初值（460、461 行，geo 231–240 行）；clear 段（121、157、184 行的 `k + c`、`!== ±1` 等）；frame 大小 ±1（456、457、535、675 行，geo 163 行）。

### 23.6 台账

按 G5：`ledger-w1f.tsv` 56 行全部为 step-verified（都在五个整步之一里执行，整步 0 差异）；fn-verified 0，不再由本工具给出。

### 23.7 留给下一棒

1. 用 frozen4 不剪枝跑完剩下的存活者（`scratchpad/w1f3/r4/chain2.sh`，`X-club.log` 跳过表实例区），尤其 geo 的构造函数。
2. 23.3 的 LEAGUE_BODY_CLUB 死栈差异：要么在移植里模拟那三次读取留下的栈内容，要么作为已知例外写明。
3. 表实例类型 1–11 的方向和变异体，等 H 路等移植构造和读取。
4. 用例生成 `007581e0-s` 峰值约 2.3 GB，超过 2 GB 上限，下次应分批生成。


## 27. W1-I1：语言名字（I 路，第一棒）

范围：`00749ae0` 中读 lang_db.dat 的两步。判定按决策 G5（整步回放 0 差异）。

| 步 | 被调函数 | 作用 | 结果 |
|---|---|---|---|
| `0074a240` | `0072fce0` | 各语言在 lang_db.dat 中的文件索引，写进全局语言表（不分配内存，改 880 字节） | 0 差异 |
| `0074a2b9` | `0072e070` | 设当前语言：打开文件、定位、读 12 个列表、把名字拷进各记录、释放列表（新分配 248 块，释放 1 块，约 6 MB 改动） | 0 差异，eax 相同 |

代码：`src/game/game-db-lang.js`（136 个移植，浏览器全局名 `CMGameDbLang`），经 `game-db-link.js` 的 `I_PORTS` 注册。测试 `src/test/game-dbi.test.js`：两步整步回放，三个反向对照（索引读出的一个字段、第 100 次 CLUB 拷贝、少删一个 CITY 项都会被报出），加浏览器脚本加载检查。

结构要点（只记地址和偏移）：

- 语言库对象 0xc4 字节：12 个 0x10 字节的列表（vt、+4 数组、+8 个数、+0xc 容量），依次是 AWARD、CITY、CLUB、COMP、CONTINENT、INJURY、MEDIA_SOURCE、NATION、REGION、STADIUM、STAGE_NAME、PLAYER_TYPE；+0xc0 是语言。列表 vt 为 `0xc1e0ac + 0x30*i`。
- 读列表的项一律插在下标 0（`0073d170`，逐个 dword 上移），所以列表顺序与文件相反。
- 拷贝阶段 `0079f2f0`：每项按 id 在数据库里找记录（`004043e0` 一族 10 个查找函数：建键记录、dynamic_cast、bsearch、拆键），再用 `0097ab00` 赋字符串、直接写字节字段。
- 有几个函数把 u8 个数读进参数槽（E+4），循环计数器作为整 dword 压栈，高位是栈上的旧值；用到的 `009c9640` 只看低字节。`0075ea70`、`00775f00`、`00773d40` 的轨迹比对要保留这些栈字节（spec 里 keepDead）。
- `004f9570`（字符串数组的 vf18）和比较器 `0071d190` 被执行，但不在 load-calls.tsv 里。
- 存档 222 的 REGION 列表为空，`0078beb0`（读）、`0078c280`（拷贝）、`007a11b0`（删项）没有执行，未移植。NATION、CLUB 名字路径上的 `0097cef0` 借用 J1 的移植（测试链接里注册）。

账本：`tools/game-oracle/ledger-w1i.tsv`（`w1i_ledger.py` 生成），134 行全部 step-verified，分级都是 B（只搬运名字，不涉及计算、随机数和财务）。

留给 I2：`007303c0`（pl_hist 索引）、`007856d0`（人员与语言的关联）、`0073d1d0`、`00722030`、`00749ae0` 其余部分，以及整个 DATABASE 步 `0043c34d`。

### 27.1 W1-I2：pl_hist 索引和人员语言关联（I 路，第二棒）

范围：`00749ae0` 里 I 路剩下的两步。判定按 G5。

| 步 | 被调函数 | 作用 | 结果 |
|---|---|---|---|
| `0074a18a` | `007303c0` | 读 pl_hist_index.dat：先清空数据库 +0x90 的列表（方法 +0x18），打开文件；第二个参数为 1（存档 222）时，每条记录按人员 id 查人（`004d48e0`，在数据库 +0x34 上），经 `00722030` 转型后把第二个值写到 +0xac；为 0 时每条记录存进新的 8 字节对象加进列表 | 0 差异，eax 相同，栈也相同 |
| `0074a1ab` | `007856d0` | 从主数据流读人员语言关联：计数读进参数自己的栈位，按计数调整列表，再读 count 个 0xc 字节的项（u32、u32、u8，读的结果不检查），用方法 +0xc（`0073d1d0`，按下标放入）加进列表 | 0 差异，eax 相同（al = 1，高位是计数的） |

新移植（`src/game/game-db-lang.js` 新的一节，经 `I_PORTS` 注册）：`007303c0`、`004d48e0`（E 路认领、未移植，E 的备注建议归 I，记 `+E`）、`00722030`、`007856d0`、`0073d1d0`，以及比较器 `0071d120`（bsearch 调用，不在 load-calls.tsv 里，同 `0071d190` 记在轨迹工具的 EXTRA）。

要点：

- `007303c0` 的帧按 8 对齐（`and esp, -8`）：帧基 A = (入口 esp − 4) 向下取整到 8，状态字在 A − 4，其余局部按 A − 0x4a8 起算。文件末尾的流被关闭两次（`00975390`），照搬。
- `004d48e0` 是 `004043e0` 一族的变形：键内联在帧里（vt `0xab545c`），两次转型的目标相同；存档 222 里键的转型成功，所以比较器是 `0071d120`（两边都转型后各取 id 相减）。拆除只恢复 PLAYER 形对象的前三个虚表，帧状态停在 1。
- `0073d1d0`：下标小于个数时交给 `0079e770`（E 路已移植）；否则容量不够时按 100 递增直到大于下标、重新分配并把新尾部清零，再写入并把个数设成下标 + 1。
- 没执行、没移植：`00789fc0`（J3 路，第二个参数为 0 时才调）。

测试（`src/test/game-dbi.test.js`）：两步整步回放，各一个反向对照（`0074a18a`：第 11 个找到的人员的值写到前一个人员上；`0074a1ab`：第 51 次 u8 读改一位），都被报出。轨迹 `copy/game-oracle/w1i/plhist.*`、`plang.*`（`w1i_trace.py --table plhist|plang`，带读检查），由同一测试逐调用比对。plhist：124 个抽样事件（`004d48e0` 共 124,467 次调用，找到并写值的 4,491 次；比较器 `0071d120` 174 万次），读检查 62 次调用；plang：32 个事件（`0073d1d0` 3,300 次），读检查 16 次；两份重跑都与快照一致。plhist 的轨迹在 Unicorn 里选择、记录各约 11 分钟，Python 峰值 0.9 GB。整个 `game-dbi.test.js` 14 项全过，峰值 3.8 GB（多出的约 0.3 GB 来自两份新轨迹）。

账本：`ledger-w1i.tsv` 139 行（I1 134 + I2 5），全部 step-verified，分级 B。`w1-ledger.tsv` 由协调者重建后 I 路应为 137/137。

DATABASE 整步 `0043c34d`：本棒没有跑。它的被调函数 `00749ae0` 本身（E 路认领，2,062 字节）没有移植，所以 JS 里一开始就停下。按 load-calls.tsv，这一步执行到、但两路链接（`game-dbi-link.js`）里还没注册的函数共 90 个左右：
- E 路认领未移植的约 80 个，主要是 `0074a292` 的 `0072fec0`（1,267 字节，读完后的整理）、`0074a1fb` 的 `007350f0`、`0074a266` 的 `00790b10` 和它们调用的各类 vf4、`00731xxx` 一组（约 20 个各 107 字节）、`RANDOM::get` / `random_below` / `__allmul`（用到随机数，应按 V-A）；
- G 路已验证的 `00744e30`、`00606830`、`00796c00`、`0072c3a0`（在 G 自己的链接里，需并进 DATABASE 用的链接）；
- D 路的 `__SEH_prolog` / `__SEH_epilog`、`00a400f6`、`00a40016`，H 路的 atexit 三个；
- `00749ae0` 在各步之间调用的进度回调 `00437c70`（经 `call edi`，不在 load-calls.tsv 里）。

## 29. W1-T：抽样变异的共用工具（G5）

### 29.1 工具（`tools/game-oracle/w1t_mutate.js`）

- **变异体：** 算子和枚举顺序照搬各路工具（`w1f/w1g/w1h_mutate.js` 的 OPS），编号与它们相同。核对：六个文件（club、geo、names、events-cfg、people、team）的 `--list` 与原工具逐行相同。
- **函数的变异池：** 一个 PORTS 条目的箭头函数，加上它按名字调用的顶层函数，再沿名字调用往下，直到遇到“另一个 PORTS 条目直接调用的函数”为止。共用的辅助函数（如 `u32`）进每个能到达它的池。每个函数用固定种子（默认 20261217，与地址异或）抽至多 N 个（默认 20）。`--pools` 列出池大小和抽样。
- **单元：** 与各路工具相同的检查，粒度更细：整步 `step:<调用点>`、单个用例 `cases:<键>#<n>`、轨迹里的单次调用 `trace:<名>#<记录号>`（带读检查）。
- **映射（`--map`，显式记录，不用 V8 覆盖）：** 用一个小词法器找出目标文件里每个函数和箭头的范围，在入口插入计数调用；在未变异的代码上把全部单元跑一遍，记下每个单元进入过哪些函数，存到 `copy/game-oracle/w1t/map-<路>-<文件>.json`（带源码 sha1，源码变了必须重做）。
  - 变异体只跑“进入过它所在的最内层函数”的单元：在第一次进入该函数之前，变异版与原版的执行完全相同，所以没进入的单元不可能看出差别。
  - 模块加载时进入的函数（IIFE 体）和注册端口时进入的函数，按“所有单元”处理。
  - 映射本身也是一次基线检查：插桩后的源码必须通过全部单元，否则退出。
  - 限制：词法器不认正则字面量，遇到括号不配对就报错退出（`game-rules-*.js` 目前就会报错，不会静默出错）。
- **速度：** 工作进程只读一次输入（各步的前后状态；用例的基础状态按轨迹缓存一个锚点状态加 4 KB 页差异，H 路 99 个完整状态要 4 GB）；每个变异体把 `src/` 下的模块全部移出 require 缓存、重新加载变异后的模块；缓存的状态在每个用到它的变异体之后核对 sha1。工作进程每批 12 个，最多 3 个并行（空闲内存不足 50% 时不加开）。
- **超时和崩溃：** 每个变异体 `--alarm`（默认 150 秒）内没有结果记 `timeout-1`，工作进程死掉记 `error-1`，批次的其余部分换新进程继续。两者都在新进程里单独重跑；再次超时 / 崩溃才记为杀，其他结果取代第一次。
- **顺序：** `--order fast`（默认）先用例、再轨迹调用、最后整步（整步每次几秒）；`--order slow` 与各路工具相同（整步、用例文件、轨迹），反向对照时用它，抓到的单元可以逐个比较。
- **结论表：** `tools/game-oracle/w1t-mutants.tsv`，每个（函数，变异体）一行：路、函数、文件、行、算子、种子、结论、抓到它的单元、变异体编号、来源、耗时、说明。各路 tsv 里已有结论的变异体（同一编号、同一行，且移植文件与该 tsv 最后一次提交时逐字节相同）直接沿用，来源写 `reused:<tsv>`；重跑后仍存活、而该路已写过等价 / 不可达理由的，沿用其结论和理由。

### 29.2 反向对照

都在冻结副本（HEAD 的 `src/`、`tools/`，`copy/` 用链接）里跑，`--order slow`。

- **(a) 与慢工具已有结论比对，415 个，全部一致。**
  - H 路 `game-db-people.js` #6533–#6662（130 个，W1-H2 不剪枝的全量结论）：杀 81、存活 49，新工具逐个相同；81 个杀的抓到单元也逐个相同（都是 `cases:00742a00-t#n`，连用例号都一样）。每个只跑 4 个单元，平均 0.44 秒。
  - G 路 `game-db-names.js` 全部 285 个（W1-GK 的全量结论）：杀 116、存活 169（等价 7、开放 162），新工具结论全部相同。杀的抓到单元有 10 个不同，原因都查明了：4 个是用例文件顺序（`00796c00-o.cases` 排在 `00796c00.cases` 前面，新工具原来按去掉后缀的键排序，已改成按文件名）；1 个只是写法（`names1#744e30` / `names1#00744e30@0`）；5 个是 G 的结论在 H 路之前做的，当时 `0079a2f0`、`00790a80` 等还没移植，慢工具报“not ported”，现在链接里已经注册了，变异体改成在整步里失败，结论仍是杀。
  - G 的变异体有 26 个落在本文件里从没进入过的函数（例如 `vbase`），映射给它们 0 个单元，直接判存活；慢工具同样判存活。
- **(b) 植入：** 在新进程里重跑慢工具：H #6600 → `killed cases:00742a00-t#8`（14.4 秒），G #25 → `killed step:00749e8e`（0.8 秒）。新工具：同样的单元（0.62 秒、0.81 秒）。
- **(c) 未改动的代码：** 六个文件各跑一次全部单元（`--base`），都没有失败：names 198 个单元 12 秒，events-cfg 478 个 23 秒，team、people 各 3505 个约 40 秒，club、geo 各 3644 个约 93 秒。生成映射时插桩的源码也通过了全部单元。

### 29.3 速度

- 叶子函数（只被用例和轨迹里它自己的调用走到）：每个变异体几十到几百毫秒（H 的 130 个平均 0.44 秒；K 的 359 个中位数 83 毫秒）。
- 走到整步的函数很贵：整步本身每次 0.7–2.5 秒（names），存活的变异体要把全部相关单元跑完。G 的 `00744e30`（表模板，三个整步和所有轨迹调用都经过它）存活的变异体约 11 秒一个；G 全文件 285 个平均 6.1 秒。
- 超时最贵：K 里 10 个第一次超时，每个占 150 秒，再单独重跑一次。其中 7 个第二次又超时，记为杀（死循环）。K 359 个的墙钟时间 3277 秒（每个 9.1 秒），其中超时和重跑约占一半。下一步可以把 `--alarm` 按函数的基线耗时设（例如基线的 10 倍，至少 20 秒）。
- 对比：慢工具每个变异体约 25 秒（全部单元，一个变异体一个进程）。
- 2 秒的目标：叶子函数远好于目标；整步上的函数，被杀的变异体通常在第一个用例就停（默认 `--order fast`），存活的仍要几秒到十几秒。

### 29.4 试点（`w1t-mutants.tsv`，种子 20261217，n = 20）

- **G 路（4 个函数，71 个抽样）：** 57 个沿用 W1-GK 的杀，7 个沿用等价理由。14 个重跑后仍存活，都在 `00744e30`，是 W1-GK 已知的开放项（表模板里类型 1–12 和检查标志那一段，等 J2 / H 路移植）。`00606830`、`0072c3a0`、`00796c00` 全部有结论；`00744e30` 有 14 个开放。
- **K 路（24 个 PORTS 条目，359 个抽样，没有可沿用的结论）：** 杀 279（其中 7 个是两次超时），存活 85，2 个函数没有变异体（`009c5710`、`009c6220` 只是转到 string-alloc）。全部有结论的 7 个：`00401230`、`009747d0`、`00979ab0`、`0097a7e0`、`009c6690` 以及两个没有变异体的。其余 17 个各有 1–16 个存活，要补用例或写理由，`007ffc20`（16 个）和 `008ef400`（8 个）最多。
- **H 路 `game-db-team.js`：** 12 个函数 226 个抽样，本次持锁时间用完（K 的超时重跑占了 25 分钟），没有跑，tsv 里没有它的行。

### 29.5 台账（`build_w1_ledger.py`、`w1_progress.py`）

- `w1-ledger.tsv` 增加两列：`tier`（认领表或分路账本的 tier 列，A / B；没有就空，即 untiered）和 `b_check`（还差哪几条）。
- 新状态 **b-verified**：只给 tier B、且满足：step-verified；读检查（函数是某份带读记录的轨迹里的被记录调用；该路目录里完全没有读记录时不要求，`b_check` 里也不提）；`w1t-mutants.tsv` 里该函数的抽样全部有结论（killed / equivalent / unreachable / none）。多存档一条留了钩子 `multi_save()`，W1-S 有结果后接上，现在返回“不要求”。版本门一条还没接，同样等以后加。
- tier A 或 untiered 的行满足全部条件时，状态仍是 step-verified，`b_check` 写 “ok (tier …)”，`w1_progress.py` 里记为 b-ready。
- `w1_progress.py` 分列 fn-verified、b-verified、step-verified，以及 tier A / B / untiered 和 b-ready。
- 本次没有覆盖仓库里的 `w1-ledger.tsv`（它在工作区里有别的会话未提交的改动）。用 `--out` 生成到 scratchpad 后的总计：已验证 793 / 1693（fn 150、b 0、step 643），tier A 9、B 211、untiered 1473，b-ready 0。试点的两路都没有 tier 列；G、K 里 step-verified 的两个函数（`00744e30`、`008ef950`）都还有开放的抽样变异体，所以 b-verified 仍是 0。

### 29.6 剩余

1. H 的 `game-db-team.js` 试点（`pilot.sh`，`PILOT=h:game-db-team`）。
2. K 的 85 个和 G 的 14 个存活：补用例或写等价 / 不可达理由。理由目前只能沿用各路 tsv 的；新工具还没有自己的规则表。
3. 超时上限按函数基线耗时设（29.3）。
4. 词法器支持正则字面量后，才能用在 `game-rules-*.js`。
5. F 路：映射已建好（club、geo），还没跑抽样。

## 30. W1-E4：DATABASE 主步（E 路第四棒）

范围：E 路认领、尚未移植的 `00749ae0` 一组（数据库读入本身和它在各表步之间调用的函数）。判定按 G5（整步回放 0 差异）。

| 步 | 被调函数 | 作用 | 结果 |
|---|---|---|---|
| `00749ced` 等 | `00437c70` | 各组之间的进度回调（`call edi`） | 0 差异 |
| `0074a1fb` | `007350f0` | 链接：每张表的每条记录调虚函数 +0x10，把文件里读到的下标换成记录指针（约 5.9 MB 改动） | 0 差异，eax 低字节相同 |
| `0074a292` | `0072fec0` | 固定 id 一遍：76 个 id 逐个查人；存档 222 里一个都没找到，堆不变，返回 -1 | 0 差异，eax 相同 |
| `0043ca92` | `00749ae0` | 第一遍（第二个参数为 1：只给计数器加一） | 0 差异 |
| `0043c34d` | `00749ae0` | **整个 DATABASE 步**：各路的表步、pl_hist、人员语言、链接、语言索引、人类经理默认值（`00790b10`，含一次随机数）、固定 id、设语言 | **0 差异**，eax 相同 |

`0074a266`（`00790b10`）没有自己的快照，只在整步里比对。

代码：新文件 `src/game/game-db-main.js`（84 个移植，浏览器全局名 `CMGameDbMain`），经 `game-db-link.js` 的 `E_PORTS` 注册；G 路的 `game-db-names.js` 也并进了 `game-db-link.js`（`G_PORTS`）。测试 `src/test/game-dbe4.test.js`（链接见 `game-dbe4-spec.js`：在 `game-dbi-link.js` 之上加 J1 的 `00404230`）。

要点（只记地址和偏移）：

- `00749ae0` 的帧：入口 esp − 0x4a4 为 B；流在 B+0x20，文件名在 B+0x45c，FOLDER 在 B+0x10；按值传的 FILE_TYPE 在 B−0x1c。各组开头都有“+8 字节非零就改成 1”和计数器（第四个参数，u16）加一。版本门：`00744220` 要求版本 ≥ 0x25，`00745230` ≥ 0x53，`00748630` 一组 ≥ 0x49；读完后版本字被改写为 0x93，所以版本字本身的错误在整步里看不出来。
- `007350f0` 传给各表的“标志”参数：低字节是数据库 +0xac，高三字节是数据库地址的高三字节（原版把字节存进保存 ecx 的栈位再整字读出），照搬。
- 解析函数 `00731xxx` 和 `0072eb50` 是同一个模板，只差表在数据库里的偏移和接受的模式（1 或 2），用一张表生成（`RESOLVERS`）。
- 几个虚函数是调整 this 的转跳（`sub ecx,[ecx-4]; jmp`），真正的函数体（`0072a090`、`00797c30`、`0079a0c0`、`0076ec50`）没有导出条目，算在转跳的账本行里。
- 跑出来的两个未登记函数：`00796320`（CLUB 列表项的链接）、`0079c450`（合同项的链接），没有导出条目，也不在 load-calls.tsv 里，记 `+E`；`00437c70` 同样记 `+E`。
- `0072fec0` 的 76 个 id 是代码里的立即数，不写进仓库：运行时从用户自己的 exe 解码这段指令得到（`readFixedIds`）。
- `RANDOM::get`：取下一个回火后的字，低 31 位乘以 2n（64 位，经 `__allmul`），取高 32 位。`00761600` 从 `00d54ef4` 的容器里按 `random_below` 抽一条记录放到 +0x20。

反向对照（都被报出）：链接步第 5000 次 `00731980` 的下标加一；固定 id 步返回值不是 -1（这一步堆不变，只能由 eax 报出）；整步里 `00790b10` 的第一个默认字加一、随机数加一、链接跳过第 4 张表、跳过 pl_hist。没报出的一个：链接跳过最后一张表（+0x88），因为存档 222 里这张表是空的，改为第 4 张表。

测试 12 项全过，单进程峰值 1.06 GB（每个测试自己回放快照，不读轨迹）。整个 DATABASE 步回放约 6 秒。

账本：`w1e-claims.tsv` 加了 tier 列（W1-E4 的行：随机数、版本门和 TEAM 的 id 范围判断等 9 行为 A，其余 75 行为 B），加了 `00437c70`、`00796320`、`0079c450` 三行 `+E`；`ledger-w1e.tsv`（`w1e_ledger.py`）中这 84 行为 step-verified。

未做：逐函数验证（轨迹、读检查、抽样变异）是后台债；`w1e4_trace.py` 已写好但未跑。存档 222 没走到的路径（打开文件失败、版本过低、`0072fec0` 找到人、模式 3、各数组越界报错）没有用例；其中调用的 `00989390`、`00981500`、`00796da0`、`0072e590` 没有移植，走到时会报“未移植”。

## 31. W1-J2：规则组读取（J2 路，第一棒）

范围：`load_rule_groups`（`007b0730`）下属 J2 的 105 个函数，其中包括规则组构造（`007d5000`）、各组的初始化（`007a6990`），以及收尾时重新编号的 `00730ae0`。移植代码在 `src/game/game-rules-groups.js`（全局名 `CMGameRulesGroups`），测试在 `src/test/game-dbj2.test.js`。`game-db-link.js` 没有改。

整步（存档 222 的快照，前快照到后快照，`game-cmp` 比全部活块，并比 eax）：

| 步 | 快照 | 内容 | 差异 |
|---|---|---|---|
| setup1–5 | 131/133/135/137/139 → +1 | `007b07f2` 处对 5 个规则组调用 `007a6990` | 0 |
| cfg | 141 → 142 | `00730ae0`：按 id 二分查找重映射、qsort、重新编号；eax = 36 | 0 |
| ctor | 129 → 130 | `007d5000` | 未做 |

每一步还对每次调用做了轨迹比对和读检查（按调用深度分批比对，峰值内存才能压到 1.2 GB 左右）。

几处要照搬的细节：

- `007d6d40` 在自己的栈上拼一条 16 字节的记录，字节字段后面 3 个字节没有赋值，内容是栈上残留：来自 `007ba6d0` 入口压栈的 ebx（0）、ebp（`007a6990` 放在 ebp 里的规则组指针）、esi。移植用一个寄存器影子（`REGS`）在相同位置写入这些值。存档 222 的 setup3 里这 3 个字节正好是规则组指针的高位。单次调用比对时这个函数要保留原版 esp 以下的栈（`keepDead`）。
- `007a6990` 的返回值只有低字节有意义，高位是 `0097acb0` 留下的，不可靠，比较时按 u8。
- `007ce5c0` 原样返回第一个参数（cdecl），所以 `007d6d40` 接着用同一组栈参数。
- J1 的移植会往 TEB（`0x0efe0000`）写 SEH 帧，回放时 TEB 页必须映射。

反向对照：setup1、setup2、setup3、setup5、cfg 植入的错误都报出了。setup4 第一次选的错误（第 5 次 `007b4c20` 改字段）没有报出，因为 setup4 里 `007b4c20` 不推进计数器，那次调用没有可见效果。改为第 2 次 `007bb480` 的计数加一，被报出。

`0071d2d0`（池释放）已移植。H 路的 GAPS（`0078c8c0`）还要 H 自己移植 `0078c8c0`（它先调 `0078c8f0`，再以 0xe8 调 `0071d2d0`），并注册 J2 的 `0071d2d0`。G 路 `00744e30` 的检查标志用例还缺 `00606b20`（名字的删除析构），补上并注册 J2 的 `0071d2d0` 后可以生成。

测试 18 项全过（6 个轨迹、6 个整步、6 个反向对照），单进程峰值 1.21 GB，约 17 秒。账本：`w1j2-claims.tsv` 有 tier 列（11 行为 A，其余为 B）；`ledger-w1j2.tsv` 中 58 行为 step-verified，47 行为 todo。

未做：ctor 步（`007d5000` 及其 35 个下属函数：两个文件对象的构造、`007c3660`/`007c2b50` 量记录长度、`007df5f0` 等，`copy/game-oracle/w1j2/ctor.*` 的轨迹已生成）；`load_rule_groups` 本身和 `007b0e80` 的代码；逐函数验证。

## 32. W1-J3：赛事管理读取（J3 路，第一棒）

范围：COMP_MANAGER::load（`007d0dd0`）和它执行到的 J3 函数。移植代码在 `src/game/game-rules-comps.js`（全局名 `CMGameRulesComps`），测试在 `src/test/game-dbj3.test.js`（链接见 `game-dbj3-link.js`：在 `game-dbj2-link.js` 之上加 J3 的移植），规格见 `game-dbj3-spec.js`。`game-db-link.js` 没有改。

### 32.1 怎么切成子步

整个 J3 在存档 222 的快照里只有一步（记录 143 → 144，新建 27,997 块，改动约 1.2 MB），一棒做不完。`007d0dd0` 依次调用：表头（`+0x5f8` 的虚函数 +0x10，即 `007ced10`）、`007d0b80`，再调 10 个“分部读取”（`00820430` RESERVES、`007f6490` FRIENDLY、`007da1e0` 赛程、`007dfa40` 比赛统计、`007cd5a0` 球员统计、`007f03a0` COMP_HOSTS、`008b3f60` STADIUM、`007db990` SQUAD、`0080cd50` NATIONAL_TEAMS、`007f9970` DISCIPLINE）。每个分部只调用一次，所以它在调用级轨迹里的入口和出口两条记录就是一个完整的子步：移植版从入口状态起跑（所有被调函数都用移植，不重放），出口状态必须和原版相同（.data、堆、分配器、文件、调用者的栈、eax，`game-trace.js` 的 `diffState`）。轨迹重跑到最后与记录 144 相同（`rerun_differs` 为空），所以各子步的入口状态可信。

轨迹：`tools/game-oracle/w1j3_trace.py --table comp`（`w1g_trace.py` 配成 J3 路：J3 行和 `+` 行，抽样同 W1-E），约 40 秒，73 MB；读检查 `--reads` 约 20 秒。选择一遍加记录一遍时 Python 峰值 2.13 GB，略超 2 GB 的上限，下一棒可以把两遍拆成两个进程。

### 32.2 结果（存档 222）

| 子步 | 内容 | 差异 | 反向对照 |
|---|---|---|---|
| `007ced10` | 表头：重大赛程日期记录（`007ce6e0`） | 0 | 第 4 条记录的 u32 +0xc 改一位：报出 |
| `007d0b80` | 三个赛季年份的日期、按周期取模挑出日子、挂到 +0x614 的日表（`007cf450`） | 0 | 第 7 次挂表挂到下一天：报出 |
| `007da1e0` | 赛程计数、日槽（`007da030`，递归建子表 `007d7600`）、两层赛程表（`007d5c20`：按标签建 FIXTURE / RESULT，`007b4600` / `007b4790`） | 0 | 第 10 场比赛的 u8 +0x15 改一位：报出 |
| `007f03a0` | COMP_HOSTS（`007ee170`、`007edf10`、`007edff0`、`007ee940`、`00419130`） | 0 | 第 3 个年份记录的 u16 +4 改一位：报出 |
| `008b3f60` | STADIUM（`008b32e0`、`00548860`、`0073a7f0`） | 0 | 第 100 个球场选择的引用改一位：报出 |
| `007db990` | SQUAD（`007cf520`、`007cf560`、`007db700`） | 0 | 第 5 次追加改值：**没报出**（存档 222 只有 3 次）；改为第 2 次：报出 |
| `0080cd50` | NATIONAL_TEAMS（`00789fc0`、`008b8c60`、`00404230`） | 0 | 第 3 个球队引用改一位：**没报出**（存档 222 没有记录）；改为按 id 找到的赛事指针改一位：报出 |
| `007f9970` | DISCIPLINE（两个计数都是 0） | 0 | 第二次读 u16 失败：报出（存档 222 的计数为 0，改记录看不出） |

各子步下属函数的抽样调用（每个函数前 4 次、2 的幂次、最后一次和每个分支方向第一次）也逐次比对，并做读检查（移植版读的字节不超出原版）。反向对照要求报出的是差异，不是“未移植”。

### 32.3 要照搬的细节

- 各分部打开存档成员的方式相同（`openMember`）：压 0、版本、3，栈上按值建 FILE_TYPE，`00401090` 设类型、`00981770` 设名字，以文件夹和名字覆盖 FILE_TYPE 下面的两格后进入 `009750a0`。SQUAD 和 `008b8c60` 要求版本 1，STADIUM 和赛程用自己的文件类型 `00ab6258`。
- 失败路径各不相同，照搬：DISCIPLINE 打不开时返回**真**；赛程表 `007d5c20` 打不开也返回真，第一个标签读失败按正常结束处理；有的失败销毁流（`00401170`），有的只把虚表改回 FILE_STREAM 再关一次。
- 几处把计数读进**参数自己的栈格**：`007ee170`、`00419130` / `00548860`、`007db700`、`007ced10`。
- SQUAD 给 `007cf520` 传两个栈字，第二个只写了低半字，高半字是上一次读调用压栈留下的地址。
- `007d5c20` 用 msvcr71 的 `sprintf`（窄字符，导入 `00ab51f4`）拼成员名，格式只有 `%d`。原版里 sprintf 是 Python 替身，读检查看不到它读格式串，所以移植版用 `GameMem.read` 读格式（读日志不计）。
- 引用读取 `00419130` / `00548860` 是同一个模板，只差流的 +8 字节为 0 时转去的函数（`00418370` / `00548160`，存档 222 没走到，未移植）。

### 32.4 账本

`w1j3-claims.tsv` 有 tier 列：已移植的 31 行 J3 中 `007d0b80`、`007d5c20` 为 A，其余为 B；未移植的按名字粗分（读取 / 容器为 B，没细看的为 A，下一棒细化）。另有 3 行 `+J2`（J2 认领但没移植、赛程子步要用）：`007b24f0`、`007d7600`（构造）、`007bb800`（赛事状态判断）。`ledger-w1j3.tsv`：34 行 step-verified（含 3 行 `+J2`），77 行 todo。

测试 9 项全过（1 个轨迹比对，覆盖 8 个子步和下属函数的抽样调用；8 个反向对照），单进程峰值 1.35 GB，约 10 秒。

### 32.5 未做

- 分部：`00820430` RESERVES（含 `007bba00` ACTUAL_COMP::load、联赛设置 `007e5200` / `007eda80`、文本函数 `0097xxxx`、`00978b90` / `009df3a0` / `009e19e0`，J3 里最大的一块）、`007f6490` FRIENDLY、`007dfa40` 比赛统计（`008c4690`、`008c20e0`、`008c27b0`、`008c3f30` 等）、`007cd5a0` 球员统计（`007ca740`、`007cc3a0` 等）。
- `007d0dd0` 本身（全部分部完成后做整步 143 → 144）。
- `00789fc0` 已移植（NATIONAL_TEAMS 直接调用它），`007303c0` 第二个参数为 0 的路径仍没有用例。
- 存档 222 没走到的分支：各种打开 / 读取失败、`007d09e0`（+0x33d4 非 0 时清日表）、`007af630`（标签越界时按球队重算）、DISCIPLINE 的两种记录（`007f7e40`、`007f8540`）、NATIONAL_TEAMS 的记录；走到时会报“未移植”。逐函数验证是后台债。

### 31.1 W1-J2b：构造步和规则组读取本体（J2 路，第二棒）

本棒移植了 J2 剩下的函数：构造步 `007d5000` 的下属函数（文件组 `007d18f0` / `007d1aa0`、量记录长度的 `007c3660` / `007c2b50` 及其写 id 的函数、赛程规划 `007df5f0` / `008c4360` 一族、`007af030`），以及 `007b0e80`（RULE_GROUP_MANAGER::load）、`007b0730`（load_rule_groups）本体和 `007ce3f0`、`007f1bc0`、`007d01d0`、`007b7bc0`、`007a6d40` 等小函数。另有四个只经 `00a400ac` 调用的数组元素构造函数（`007ceca0`、`004df1b0`、`008c1bb0`、`008c2740`），账本里没有它们的行，记在 `w1j2_trace.py` 的 EXTRA 里。`007b24f0`、`007d7600`、`007bb800` 用 W1-J3 的移植（`game-rules-comps.js` 里的 +J2 行），由 `game-dbj2-link.js` 注册，本棒没有重复移植。

整步（存档 222）：

| 步 | 快照 | 内容 | 差异 |
|---|---|---|---|
| ctor | 129 → 130 | `007d5000` | 0 |
| body | 126 → 253 | `007b0730`，其他路未移植的调用用原版效果替换（见下） | 0 |
| load | 121 → 254 | `007b0e80`，同上 | 0 |

`007b0730` 要调用 J3 的 `007d0dd0`、J4 的 `007aa150`（51 次）和 `007f9e00`，这三个还没人移植；`007b0e80` 还要调用 J1 的 `007aff50`。测试里把这些调用换成“拼接”：先把移植版此刻的状态和该调用的前快照比（活块、数据段、文件，以及 ecx），必须 0 差异；然后把该调用的后快照装进运行时（堆、分配器、数据段、文件，以及调用点 esp 以下的栈，即被调函数留下的残留），返回原版的 eax，再继续跑移植版。所以这两步检查的是：每个拼接点之前移植版做的事，和整步结束时的状态。`007aff50` 也拼接，是因为在其他路的移植作被调函数时，J1 的移植从死栈抄进 45 条记录的 +5 / +0xb 的字节和原版不同（第 28 节记过的 J1 残留问题）。

几处要照搬的细节：

- `007c3660` 在自己的栈帧里拼一条空白赛事记录，`006e5b70` / `007bc510` 只设了部分字段，其余是栈上原有的字节，连同从没赋值的 +4 字一起写进临时文件。存档 222 上这些字节是 0。所以 ctor、body、load 三步保留快照里 esp 以下的栈（不填 0xcd），`007c3660` 及其调用者在逐次比对里也保留原版的死栈（`keepDead`）。临时文件写完就删，但内容留在文件系统层里，整步比较会比到。
- `007af030` 的计数器只写低字节，按整个双字传给 vf +0x24，高 3 字节是栈上残留：原版那里是 `009824d0` 压栈的零扩展参数。`009824d0` 的移植不写这个栈位，`007df5f0` 的移植在调用后补写它。
- `007b0730` 的组下标放在保存赛事管理器指针的栈位里，只改低字节，所以传给 vf +0x24 的双字高 3 字节是指针的高位；`007b0e80` 的组下标同样和文件类型指针共用一个栈位。`007d01d0` 的下标高位也是栈上残留。都按原版的栈位读写。
- `007b0730` 传给 `007d5000` 的参数是 al（`004359b0` 的结果）加上 eax 原有的高位（刚分配的地址）。
- `007c2b50` 第 7 组用有符号比较（+0xb8），第 0x11 组用浮点比较（+0x200）：只有另一条记录的值严格大于本记录（有序比较）时才取另一条，相等或无序都不取，和 FPU 的 `test ah, 0x41` 一致。
- 按值传递的参数（`009750a0` 的文件类型，`007d18f0` / `007d1aa0` 的文本和文件类型）先由调用者在原版的位置写好，再用 `raw` 调用，不经 `at` 重写参数位。

反向对照：ctor（第二次读流位置加 1）、body（`007ce3f0` 的第二个赛事 n 改成 0）、load（第一次 `007a6d40` 传 0）都报出了。body 第一次选的错误（`007d01d0` 里第 3 次 `007b7bc0` 返回 0）没有报出，因为那个赛事不需要回连。load 和 body 的错误在拼接点的前快照比较时报出；改变分配的错误之后会让运行出错，测试要求出错前已经记到差异。

### 32.6 W1-J3b：其余部分（J3 路，第二棒）

接着 32.5，又做完三个分部；RESERVES 只做了一部分叶子函数。方法同 32.1：分部从轨迹里的入口状态起跑，被调函数全用移植，出口状态与原版比（`diffState`），下属函数在抽样调用上逐次比对并做读检查。

| 子步 | 内容 | 差异 | 反向对照 |
|---|---|---|---|
| `007cd5a0` | 球员统计：版本号设到 `00d24fbc`，u32 个数的 PLAYER_STATS_INFO（`007ca740` 构造、`007ca810` 读，内含最多 6 条 `007c7d00` 记录），按 id 在人员容器里找到人（`00722050` 动态转换）挂上记录；四个 u32；新建 0xac 字节的文件对象（`007cc3a0`，按值传文件类型和 0x3c 字节的名字） | 0 | 第 1000 条 `007ca810` 读完后把 u8 +0x26 改一位：报出 |
| `007dfa40` | 比赛统计：计数和 id 数组（`007ded10` 追加，直接调 msvcr71 realloc）；新建 0xac 字节的文件对象（`007def60`，大小由 `008c4690` 求出） | 0 | 第 5 次 `007ded10` 追加的 id 改一位：报出 |
| `007f6490` | FRIENDLY_MANAGER：本地数组和流数组读取器（`007f4310` → `007f43f0` / `007f3cd0`，日期链表 `007f3060` / `007f23d0`），按版本门读后面几段（`006ddf90` 追加 1 字节记录） | 0 | 第 5 次 `006ddf90` 追加的字节改一位：报出 |

`008c4690`（MATCH_STATS::initialise）只在 `00d55980` 为 0 时做一次：在栈上构造一个空的 MATCH_STATS（`008c4360`、`008c3ba0`，这两个是 J2 行，W1-J2b 在 `game-rules-groups.js` 里移植，本棒测试依赖工作区里的这两个移植），以模式 4、版本 1 打开一个存档成员，把它写进去（`008c20e0` 及其下属写函数 `007b3160`、`007b2ee0`、`008c3290`、`008c27b0`、`008c3f30`、`009ad430`、`005ca220`、`00995a50`），取流位置作为记录大小，再删除该成员。`007b1650`、`008c2750`、`008c3660` 是 J3 行，本棒移植。

要照搬的细节：

- `007ca810` 把 6 个标志读进**压栈的 ecx 所在的栈格**；版本 2 以前的 8 个 u16 读进流参数自己的栈格后丢弃。`007e2800` 也把每个字节读进压栈 ecx 的栈格，再把整个字（高 3 字节是 this 的）传给追加函数。
- `007dfa40` 打不开成员时调 `007df790` 设默认值，返回**真**。
- `007f3cd0` 的栈帧按 8 对齐（`and esp, ~7`）；前四项读取有一项失败时改读一个按下标的引用，而这个引用读取**成功**时函数返回假。
- `009ad430` 把三字节颜色各取高 5 位拼成 u16；压栈的字高位是对象指针和 edx 的残留，写函数只用低 16 位。
- `0097d840`：-99..99 和 1950..2010 直接取现成文本（尾跳到 `0097ab00`，改写参数栈格），其他数用 `%ld` 经 `0097cf80`（msvcr71 `_vsnprintf`，导入 `00ab5134`）格式化。`sprintfD` 扩展为也接受 `%ld`。
- RESERVES（`00820430`）用一个只写了低字节的栈格当下标（外层循环的 `[S+0x28]`、内层的 `[S+0x24]`）调虚函数取元素，高 3 字节是进入时栈上的残留（存档 222 为 0）。移植这一分部时要照搬：分部子步需要 `keepDead`，整步 143 → 144 时这些字节取决于此前在同一栈区的写入。

账本：`w1j3-claims.tsv` 细化了本棒移植行的 tier（`009ad430`、`0081f420`、`00976160`、`0097d840`、`00979e30` 为 A，其余为 B）。`ledger-w1j3.tsv`：68 行 step-verified（本棒新增 34 行），43 行 todo，其中 23 行是本棒已移植的 RESERVES 叶子函数（只在抽样调用上比对过，所属分部未完成，暂不记 step-verified），`0047bd50` 已在 `game-text.js`（W1-C）移植。

未做（下一棒）：

- `00820430` RESERVES 本身和它的大函数：`008ba260` / `008b9bb0`（预备队赛事构造，要用 `0097d920` → `0097bd50` → `0097b650`（文本驻留、sprintf）以及 `00481400`）、`008b9cb0`（日期计算）、`007bba00` ACTUAL_COMP::load（`007b4c80` → `00979560` → `00978b90`，`009e19e0`、`009df3a0`、`0097a3f0`、`0097aeb0`）、`007eda80`、`007e5200`；失败路径的 `0047b6f0`。
- 整步 143 → 144（`007d0dd0`）和它的反向对照。
- 存档 222 没走到的路径（走到时报“未移植”）：`007deec0`（旧文件对象的销毁）、`007df790`、`007f5b10` / `007f17b0` / `007f2d00` / `00457ec0`（FRIENDLY 的友谊赛和球队记录）、`00414530`（流 +8 为 0 时的引用写法）、`007f12b0`、`00975ea0`。

逐次比对：`w1j2_trace.py` 新增 load、body 两张表（这两步含自己的记录调用，后快照不是下一条记录，表里按 254 / 253 取），ctor 表按新的 EXTRA 重生成。三张表的每次记录调用都比对并做读检查，`007b0e80` 和 `007b0730` 本身除外（它们要走到其他路未移植的函数，只做上面的整步）。load / body 表里 `007d0dd0` 内部调到的 J2 函数也比到了；其中 `008c3ba0` 带读取标志调用 J3 的 `007b1650`，测试链接一并注册 J3 的这个移植。

测试 27 项全过（9 个轨迹、9 个整步、9 个反向对照），单进程峰值 1.39 GB，约 90 秒。账本 `ledger-w1j2.tsv` 105 行全部为 step-verified（其中 `007b24f0`、`007d7600`、`007bb800` 是 J3 的移植，`00974f90`、`00974410` 是 `game-stream.js` 的移植，js 列为 no）。

未做：

- `007b0e80` / `007b0730` 的整步要等 J3 的 `007d0dd0`、J4 的 `007aa150` / `007f9e00` 移植后去掉拼接重跑；`007aff50` 的拼接要等 J1 的死栈残留问题解决。
- 存档 222 没走到的路径：`0072c4d0` 只走到 comp 为空，`00738360` / `00548270` / `007388a0` 的文本流分支（`00732030`、`00414530`、`00732130` 未移植），`007b7bc0` 的 k > -1 分支（`007b60b0` 未移植），`007b0e80` 的旧管理器销毁（`007d5590` 未移植）和各种打开 / 读取失败，`007c2b50` 第 7 / 0x11 组取另一条记录的分支。逐函数验证是后台债。

## 34. W1-L：大管理器读取（L 路，第一棒）

范围：`0043bb30` 在规则组之后依次调用的五个大管理器读取，L 路的 141 个函数（另有一行 `+J4`）。移植代码在 `src/game/game-db-managers.js`（全局名 `CMGameDbManagers`），测试在 `src/test/game-dbl.test.js`（链接见 `game-dbl-link.js`：在 `game-dbj3-link.js` 之上加 L 路的移植），规格见 `game-dbl-spec.js`。`game-db-link.js` 没有改。

### 34.1 L 路的步

五个管理器各是 `0043bb30` 的一步（存档 222 的前快照编号；函数数和代码量按 6.2.1 的“最先执行它的那一步”计）：

| 步 | 前快照 | 管理器 | 新建块 | L 路函数 / 代码 | 本棒 |
|---|---|---|---|---|---|
| transfer | 261 | `006d5600`（转会） | 987 | 18 个 / 5.9 KB | 完成，0 差异 |
| tcr | 271 | `006b4980` TEAM_CONTAINER_RECORD_MANAGER | 5,030 | 24 个 / 12.4 KB | 未做 |
| tactics | 273 | `006a88d0`（战术） | 2,834 | 49 个 / 8.5 KB | 未做 |
| award | 291 | `005d5550` AWARD_MANAGER | 2,144 | 40 个 / 8.0 KB | 未做 |
| prm | 297 | `006578a0` PERSON_RECORD_MANAGER | 2,328 | 10 个 / 3.4 KB | 完成，0 差异 |

每个管理器读取只调用一次，所以它在调用级轨迹里的入口和出口记录就是整步：移植版从入口状态起跑（被调函数全用移植），出口状态与原版比（.data、堆、分配器、文件、调用者的栈、eax）。下属函数在抽样调用上逐次比对并做读检查。轨迹：`tools/game-oracle/w1l_trace.py --table <步>`（`w1g_trace.py` 配成 L 路），选择和记录一遍 Python 峰值 1.34 GB（prm）/ 0.92 GB（transfer），读检查另起进程约 0.4 GB。两步的轨迹重跑都与后快照相同（`rerun_differs` 为空）。

### 34.2 结果（存档 222）

| 步 | 内容 | 差异 | 反向对照 |
|---|---|---|---|
| prm | 先清掉每个人的履历（`00657780`，经 `00654f30` 新建再删除），新建管理器的文件对象（`00656a20`，与 J3 `007cc3a0` 同一模板，记录大小由 `006543f0` 求出：把空记录 `00654280` 写进临时成员 `00653ee0`，量流位置差，再删除成员），然后按人 id 读 2,326 条 PERSON_HISTORY（`00654960` 构造、`00655960` 读） | 0 | 第 1000 次 `00655960` 读完后把 u16 +0x9c 改一位：报出 |
| transfer | 两张报价表（按种类字节选构造函数 1–9 / 1–7，报价自己读：`00719770` 基类、`00713db0`、`00713840`、`007191f0`、`0071a270`），60 张值表（`006c5840`），下标表，0x20 字节记录（`006c2950`），日期，0x10 字节记录，版本 3 的 0x20 字节记录（`006c30a0`） | 0 | 第 10 次 `00719770` 读完后把 u32 +0x14 改一位：报出 |

存档 222 没有走到的：`00656e30`（版本低于 4 或读失败时）、`007387f0`（文本流的引用写法）、`00723c90`（报价版本低于 4）、报价种类 4 / 5 / 8 / 9 的构造函数（`00532100`、`00532140`、`00532190`、`00719060`）、`007382f0`、`0078b9c0` / `006d0060`、`00418370`、`0040f510`、`006c5a80`、`00719570`、`004f6860`、`0066e100`；这些是“未移植”，走到时报错。

### 34.3 要照搬的细节

- `00713db0` 把一个字节读进自己帧里的一个字（E-4），再把整个字按值传给值数组（vf +4，3 个字），高 3 字节是栈上残留：来自 `operator new`（`009740c0`）的帧，它压栈保存调用者的 esi、edi，再压大小，然后是 malloc 调用的返回地址。`006d5600` 的第一张报价表循环里 edi 为 0，第二张里 edi 是循环序号。移植用 `newAt` 在相同位置写入这几个字（调用者给出寄存器值时）。整步因此不需要保留原版的死栈；`00713db0` 单次比对时要保留（`keepDead`）。
- `006d5600` 读日期表时直接用寄存器里的虚表地址调用（`call [ebx+0x10]`），不从对象里读回虚表；移植若用 `vcall` 会多读对象的前 4 字节，读检查会报出。
- `006d5600` 的 u16 计数（S+0x2c）减一后按整个双字传给 vf +0xc，高半字是栈上原有的内容。
- `006c2950` 把人员引用读进流参数自己的栈格，再取那个人的 +8。
- `006578a0` 读失败时（`00657b2c`）先清掉履历、调 `00656e30`，然后只销毁流，不先关闭；`006543f0` 删除临时成员时流仍然打开，最后才由析构函数关闭。
- `004f00a0`（值数组的追加）和 `0071a270`（第 7 种报价的读取）没有导出条目，只经虚表到达，记在 `w1l_trace.py` 的 EXTRA 里，账本里没有行。
- `005024d0` 是 J4 的行，transfer 步要用，本棒移植（`w1l-claims.tsv` 里记 `+J4`）。

### 34.4 账本

`w1l-claims.tsv` 有 tier 列：本棒移植的行里 `006d5600`、`00719770`、`006578a0`、`006543f0` 为 A，其余为 B；未移植的暂记 A（“没看过”），下一棒细化。`ledger-w1l.tsv` 由 `w1l_ledger.py` 生成：一个函数要等它在整个读档里运行的所有 L 步（`load-calls.tsv`）都完成才记 step-verified。本棒 29 行 step-verified；`0073bc20` 已移植，但它最先在 award 步运行，记 todo。

测试 4 项全过（2 个整步加抽样调用比对、2 个反向对照），单进程峰值 1.05 GB，约 6 秒。

### 34.5 未做（按建议顺序）

1. award（`005d5550`，40 个函数）：本身的代码已看过——按种类字节建 0x38 / 0x278 / 0x498 / 0x40 字节的奖项对象，`004036f0` 读两张候选表，再建两个 0xac 字节的文件对象（`005d3940`、`005d3af0`，模板同 `00656a20`，记录大小由 `00402e10` / `004030c0` 求出）。用到浮点常数（`00402dc0`、`00402090` 用 fld/fstp 拷一个双精度常数）和数组构造辅助函数（`00a3ffce`、`00a400ac`），后者是否已移植要先查。
2. tactics（`006a88d0`，49 个函数；还会走到 M1 的 `005cf410`、M2 的 `00722090` 和 J3 未移植的 `0097b650` / `0097bd50` / `0097d920`）。
3. tcr（`006b4980`，24 个函数 / 12.4 KB，最大的 `006b1410`、`006b1c10`；还会走到 M1 的 `0040fb70`）。
4. 逐函数验证（V-A 行）是后台债。


## 33. W1-J4：赛事文件读取（J4 路，第一棒）

范围：`load_rule_groups`（`007b0730`）循环里每个赛事一次的 `007aa150`（存档 222 的第 147、149 …… 247 条前快照，共 51 步，测试里记作 c01 … c51），以及循环后的管理器一遍 `007f9e00`（第 249 条，记作 mgr）。移植在 `src/game/game-rules-files.js`（浏览器全局名 `CMGameRulesFiles`），测试在 `src/test/game-dbj4.test.js`，逐次比对的表由 `tools/game-oracle/w1j4_trace.py` 生成，数据放在 `copy/game-oracle/w1j4/`。

用 `w1j4_trace.py --map` 统计每步跑到的函数：

- 46 个赛事步和 mgr 只用到 13 个 J4 函数（容器、设置读取、COMP_TO_SETUP 流数组、`007aa150` / `007f9e00` 本身和三个种子表读取），可以整步比对。
- c01、c02、c03、c06、c31 五步要走到 J3 还没移植的 `007bba00`（ACTUAL_COMP::load，及其下的 `007b4c80`、`00978b90`、`00979560`、`0097a3f0`、`0097aeb0`、`009df3a0`、`009e19e0`）和 `007e5200` / `007eda80`。这五步暂时跳过整步，只在逐次轨迹里比对 J4 函数；走到这些 J3 函数的调用记为“外路”，不算差异。
- 其余 109 个 J4 函数只在这五步里跑到（历史记录、球队赛事统计、欧洲系数、杯赛 / 小组 / 种子各种读取器和 vf38 的附加段）。

要照搬的细节：

- `007f9e00` 的两个下标字节放在双字栈格里，整格传给被调函数，高 3 字节是栈上残留。`008bad60`、`007fd520` 也把下标字节写进参数或压栈 ecx 所在栈格的低字节，再整格传出。
- 多个读取器把计数读进流参数自己的栈格（`007bf280`、`00803180`、`008031f0`、`008a9fb0`、`008aa810`），把引用读进压栈 ecx 的栈格（`008a9fb0`、`008aa810`、`007757f0`）。
- `0088c830` 先把一串赛事引用收进一个本地数组，随后直接丢掉（释放数据），照搬。
- `007fd5f0` 压给日期构造的 eax 只设了低 16 位，高 16 位是旧 fs:[0] 的高半，移植按 TEB 首字取。
- `007d3380` 用两个栈上的文件流读历史索引和数据文件；`007c3cc0` 用本地有序数组（bsearch + `007db300` 插入）数每个俱乐部作为冠军出现的次数。
- SEH 帧不写（整步比对不比调用者参数以下的栈和线程块）。

- 文本读取 `0097f010` 经 `game-db-link.js` 的适配用 `R.alloca` 取 0x808 字节缓冲区，会把它填成 0xcd；原版不写的栈字节保持原样，之后 `00808d50` → `00809940` → `00808c50` → `00806a10` 的未初始化字节把其中一个复制进堆（c04、c05 各差 2 字节）。`game-dbj4-link.js` 在测试里改为不填充地取这块缓冲区；`game-db-link.js` 本身没改（W1-E 的文件），浏览器链路里的同一问题留给协调者决定。
- `00750000`（8 字节记录数组的按值追加，`0074ec60` 调用）在 W1 账本里没有行，本棒移植。

结果（存档 222）：

| 部分 | 结果 | 反向对照 |
|---|---|---|
| 46 个赛事整步 + mgr 整步 | 全部 0 差异（堆、分配器、文件、调用者栈、eax） | c04、c07、c10：`007a6190` 读出的字段改一位，报出；mgr：第 2 次 `004cbf10` 追加项的标记字节改一位，报出 |
| 轨迹 c04、c10、mgr | 每次记录调用相等，读检查通过 | — |
| 轨迹 c01、c02、c03、c06、c31 | 每次记录调用相等或为“外路”（走到未移植的 J3 函数），读检查通过 | c06 的 `007bca60` 每次调用后改一位：12 次全部报出 |

122 个 J4 行都已移植，每个都至少在一份轨迹里被逐次比对过。测试 59 项通过、5 项跳过（被阻塞的整步），单进程峰值 1.49 GB，约 41 秒。

账本：`w1j4-claims.tsv` 67 行 B（读取器、构造、容器），55 行 A（赛事逻辑、日期、版本门、拿不准的）。`ledger-w1j4.tsv`：13 行 step-verified（整步只用到的那 13 个函数），109 行 todo（已移植、轨迹逐次相等，所属整步要等 J3）。

未做（下一棒）：

- c01、c02、c03、c06、c31 五个整步：等 J3 移植 `007bba00` 及其下属、`007e5200`、`007eda80` 后去掉 BLOCKED 重跑，再把 109 行改为 step-verified。
- 存档 222 没走到的路径（走到时报“未移植”）：`007fe610` 持有对象时的 `007fdac0`、`0088c830` 读取失败时的 `004fd420` 以外的路径、各读取器的失败分支。逐函数验证是后台债。

### 32.7 W1-J3c：RESERVES 和整步（J3 路，第三棒）

本棒的目标是 RESERVES（`00820430`）分部、整步 143 → 144 和 J2 的拼接问题。分部和整步都**没有完成**：RESERVES 通过 `vf +0xf8` 调用 `007bba00`（ACTUAL_COMP::load），后者第一步 `007b4c80` 就要拼赛事的存档成员名（`00c21430` 处的模板，`00979560` → `00978b90` 模板引擎 → `009e19e0` 语法处理 → 按语言选规则，存档 222 是 `009df3a0`）。这三个函数共约 5,200 字节，一棒做不完。用原版在 Unicorn 里重跑这一步、按入口统计被调函数（`calltrace.py` 的 CallCounter，以 RESERVES、`007bba00`、`00978b90`、`009e19e0` 等为根），存档 222 的路径上未移植的只剩这三个（另有 msvcr71 的导入桩和 SEH / 栈探测的辅助函数，已有的移植都按惯例处理）；它们下属的其他文本函数在存档 222 上没有走到。

本棒移植的函数（`game-rules-comps.js` 的 W1-J3c 两节）：

| 函数 | 内容 | tier | 逐次比对 |
|---|---|---|---|
| `00820430` | RESERVES::load 本身 | B | pending（要 `007bba00`） |
| `008ba260` / `008b9bb0` | 预备队赛事 / 子赛事的构造 | B | 相等 |
| `008b9cb0` | 两个日期（2000 / 2001 年，按月份比较）和它们的月份 | A | 相等 |
| `0097d920` | 窄字符文本设到 STRING，去掉标记段，保留 `%` 和成对的标记 | A | 相等 |
| `0097bd50` / `0097b650` | 窄字符文本取节点：驻留表有变体时按序号取模选一个 | B / A | 相等 |
| `00481400` | 剪掉文本节点的一段（独占时原地，否则新节点） | B | 相等 |
| `0097a3f0` | 截到较短长度后 wcscoll 比较 | A | 相等 |
| `0097aeb0` | 文本对照表查找（表为空时只释放按值传入的 STRING） | A | 相等 |
| `007eda80` / `007e5200` | LEAGUE_STAGE / LEAGUE_SETTINGS 的读取 | B | 相等 |
| `007bba00` | ACTUAL_COMP::load | B | pending（要 `00978b90`） |
| `007b4c80` / `00979560` | 赛事成员名：模板 + 序号 | B | pending |
| `0047b6f0`、`007e1450` | 指针数组析构（失败路径）、`007eda80` 数组元素的构造；导出里没有函数入口，账本无行 | B | 存档 222 未走到 / 不在轨迹里 |

逐次比对：`W1J3_PART=trace W1J3_ONLY=<上表 11 个函数>` 1 项通过，每个函数在轨迹里的全部记录调用都相等并通过读检查（`008ba260` 2 次、`008b9bb0` 1、`008b9cb0` 1、`0097d920` 6、`0097bd50` 6、`0097b650` 6、`00481400` 3、`007eda80` 1、`007e5200` 1、`0097a3f0` 2、`0097aeb0` 2），单进程峰值 0.79 GB，约 4 秒。反向对照（临时脚本，不进测试）：`008b9cb0` 的 +0x6e 改一位、`007e5200` 的 +0x46 改成 3（`007eda80` 一并报出）、`0097a3f0` 的返回值改一位，都报出；`0097d920` 写进自己参数栈格的长度改掉**没有报出**，因为逐次比较从被调函数的参数之上开始（`game-trace.js` 的 `e.esp + 4 + argBytes`），参数栈格只在调用者一级的比较里看得到。

pending 的函数在 `SPEC` 里带 `pending`，`game-dbj3-spec.js` 不比较它们；它们照常进 `PORTS`，W1-J4 可以注册（J4 的 c01 等五步也卡在同一条模板链上）。

要照搬的细节：

- RESERVES 外层和组循环的下标是只写低字节的栈格（`[S+0x28]`、`[S+0x24]`），按整个双字传给 vf +0x24；`007bba00` 读进 `[S+0x1b]` 的字节同样按双字（`[S+0x1b]` 起的 4 字节，未对齐）传给 vf +0x24。两个函数都标了 `keepDead`。
- `008ba260` 的第三、四个参数是调用者在调虚函数 +8 之前先压好的（vf +8 没有栈参数）；`007b4c80` 同理，先压的 `00eeefe4` 是 `00979560` 的第三个参数。
- `008b9cb0` 压给 `009773e0` 的“日”字只写了低半字：第一次高半字是 this 的高位，第二次（月份不大于前一个时）是 `00976160` 留在 edx 里的表地址高位 `00d4`，月份更大时是 0。
- `0097d920` 把去掉前导空格后的长度写进第二个参数的栈格，`00481400` 把新长度（共享时是新节点地址）写进 `to` 的栈格，`0097a3f0` 把对方在截断处的字写进参数栈格的低半字：这些都在调用者的栈上，照写。
- `007e5200` 的 u8 计数读进流参数自己的栈格；按值传的 10 字节记录，第三个双字的高半字是栈上原有的。`007eda80` 版本 16 以后的计数也读进流参数的栈格。
- `007bba00` 的阶段种类 6 和大于 7 都报错并关闭、销毁流；种类 7 追加空指针。

协调者提示的 `0097f010` 文本读取的 0xcd 填充问题：RESERVES 没有跑通，本棒没有遇到。

账本：`w1j3-claims.tsv` 细化了上表各行和 `00978b90`、`009e19e0`、`009df3a0` 的 tier（A）。`ledger-w1j3.tsv` 仍是 68 行 step-verified，其余 todo（逐次比对过的注明 W1-J3c）。

J2 的拼接：`game-dbj2.test.js` 的 body / load 两步还不能去掉 `007d0dd0` 的拼接——`007d0dd0` 本身没有移植，它的 RESERVES 分部也没跑通。

未做（下一棒，按依赖顺序）：

1. `009df3a0`（规则：一串关键字比较，`0050b1d0`、`0097d1d0`、导入 `00ab50f0` 未移植）、`009e19e0`（按 `00eecca8` 的语言分 11 路，另有 `009e0e50`、`009e1570`、`009df8d0`、`009df0b0`、`009e05d0`、`009df320`、`009e08f0`、`0097c380`、`0097bd00`、`0097bc80`、`0097c030` 等）、`00978b90`（模板引擎：`00977a60`、`00977b20`、`00979720`、`00978940`、`00978450`、`009786d0`、`00978b60`、`00977ed0`、`00985910`、`0097bb30`、`0097a610`、`0097cc80` 未移植；存档 222 只走到整数参数、关键字都不匹配、`0097d840` 的路径）。三者都在轨迹里（各 1 次），可以逐次比对。
2. 去掉 `00820430`、`007bba00`、`007b4c80`、`00979560` 的 `pending`，做 RESERVES 分部（反向对照）。
3. `007d0dd0` 和整步 143 → 144；然后回答 J2 能否去掉拼接。


## 28. W1-S / W1-S2：多存档整步比对（G5 完成线）

目的：按决策 G5，各读档步骤要在存档 222 和至少 3 个其他真实存档上整步 0 差异。本节记工具、存档、结果和每处差异的原因。存档在文中按游戏日期（年-第几天）称呼，不写名字；名字只在 `copy/` 的路径里。

### 28.1 工具

| 文件 | 作用 |
|---|---|
| `tools/game-oracle/w1s_steps.py` | 分步快照：照 8.2 节的 `w1a_steps.py`，钩子改成每个步骤函数一个范围钩子（只在挂钩地址上动作），一次读档约 310 秒（原来 1,697 秒）。在 222 上与 `w1a_steps.py` 的记录逐条相同（`w1s_same.py`）。没有 W0 `loaded.state` 的存档，回放用同一次运行写出的 `loaded.state` 作参照（`index.json` 记 `reference: same-run`），每条记录写入后读回与机器比较照旧。 |
| `tools/game-oracle/w1s_steps.js` | 整步比对：从头回放快照一次；到达某步的 `pre` 时在副本上运行移植版，到达 `post` 时比较（`game-cmp.js` 规则 + `sameState`，不比栈和 TEB，加返回值）。每步每存档一行 TSV，另写 `copy/game-oracle/w1s/run/<存档>.json`。`--src` 指向别的 src 副本（反向对照、HEAD 副本），`--no-other` 只跑腿测试拥有的步。 |
| `src/test/game-steps-multi.test.js` | 测试：222 上各腿拥有的步全部 0 差异（至少 48 步，缺文件的腿不计）；222 上 0 差异的每一步（含 other 步）在其他存档上也 0 差异，或列在 `KNOWN`。`KNOWN` 按游戏日期（从 `copy/game-oracle/save-dates.txt` 查）记原因；已通过的 `KNOWN` 项会让测试失败，提醒删掉。 |

运行器的设置（W1-S2 加的部分）：

- **腿缺文件时跳过：** 每条腿可列出自己需要的文件。缺文件的腿（尚未提交，例如 HEAD 上的 I 腿）的步记为 `skipped`，错误栏写 `leg module absent: <文件>`，测试不计。文件出现后自动生效。在“HEAD + w1s 文件”的副本上，222 结果为 46 步 ok、I 腿 2 步跳过、0 错误。
- **流打开 `009750a0`：** 文件类型是 0x10 字节的结构，按值放在 esp+0xc，后面依次是模式、版本、附加数（与 `game-w1d-spec.js` 相同）。原来按 6 个普通参数传，5 处调用全部报差异（返回 0、`.data` 里的文件名缓冲不同）；改后 5 处在 5 个存档上都 0 差异，计入 D 腿。
- **TEB：** `runtimeAt` 不映射 TEB（0x0efe0000）。J1 的移植把 SEH 帧挂进 fs:[0]，原来报内存越界。运行器现在补映射 TEB（与 `game-rules-replay.js` 相同）。
- **J1 步 `007aff50`：** 用全部移植运行，栈的 esp 以下保留原版字节（`keepDead`），不填 0xcd。
- **其他腿的移植：** 某条腿的步停在该腿测试没注册的函数上（例如共用的虚表槽 `00401860`，移植在 `game-db-people.js`），就加上全部移植再跑一次，行里记 `via all`。游戏里所有移植都在，这样更接近真实情况。

### 28.2 存档

| 编号 | 游戏日期 | .cm4 大小 | 快照 | 快照耗时 |
|---|---|---|---|---|
| 222 | 2003 年第 221 天 | 21 MB | 46 MB | 1,697 秒（8.6 节） |
| A | 2003 年第 240 天 | 28 MB | 53 MB | 314 秒 |
| B | 2004 年第 5 天 | 36 MB | 62 MB | 309 秒 |
| C | 2007 年第 205 天 | 66 MB | 90 MB | 318 秒 |
| D | 2023 年第 17 天 | 115 MB | 124 MB | 308 秒 |

每个存档都是 316 条记录（157 步），全部回放与参照逐项相同（`exact_differs: []`）。B、C、D 的参照为 `same-run`。还有一个 2010 年的存档（175 MB）没有做。运行器一次跑 5 个存档用 96 秒，峰值 RSS 3.2 GB，经 `heavy.sh` 运行。

### 28.3 结果（`copy/game-oracle/w1s/runner-3.tsv`，W1-S2 结束时的工作区）

157 步中有 105 步是 other 步，停在还没移植的函数上，在 5 个存档上相同，不计入下表。下表是各腿的步（48 步）和 4 个能跑通的 other 步：

| 步 | 腿 | 222 | A | B | C | D |
|---|---|---|---|---|---|---|
| D 1、D2 5、流打开 5、E 23、G 3、I 2、K 1，F 中的 4 步，H 的 TEAM 步 | 各腿 | ok | ok | ok | ok | ok |
| `00749d80` CLUB（`00742e10`） | F | ok | ok | 停在 `00796050` | ok | ok |
| `0074a004` 人员（`00742a00`） | H | ok | ok | 停在 `0044ac30` | 停在 `0081b4c0` | 停在 `0044ac30` |
| `0043cb6e` 比赛日设置（`0061c970`） | D2 | ok | ok | ok | 停在 `007b2580`（via all） | ok |
| `007b1025` 规则组设置（`007aff50`） | J1 | 90 处差异 | 同 | 同 | 同 | 同 |
| other：`004043e0`、`009740c0` 等 4 步 | — | ok | ok | ok | ok | ok |

测试（W1-S2 结束时的 KNOWN）：222 上 48 个腿步除 J1 外全部 ok；其余 4 个存档 0 个新差异、0 个缺步、0 个“KNOWN 已通过”。注意：这是用测试本身的逻辑在 `runner-3` 的结果上算出来的。测试文件改完后，没有再经 `heavy.sh` 整套跑一遍，因为协调者要求交回。

### 28.4 差异和原因

在其他存档上，所有差异都是“停在未移植的函数上”，不是值不同。凡是能跑通的步，5 个存档全部 0 差异。

| 存档 | 步 | 停在 | 原因 | 留给 |
|---|---|---|---|---|
| B | CLUB `00742e10` | `00796050`（一个俱乐部选项列表项的读取，vf1：3 个 u32 加一个子对象） | 2003 年的存档里这个列表为空，222 没走到 | F 腿下一棒 |
| B、D | 人员 `00742a00` | `0044ac30`（训练筛选列表的类信息：分配 0x18 并构造） | 同上，2003 年存档里为空 | H 腿下一棒 |
| C | 人员 `00742a00` | `0081b4c0`（按字节计数、按 1 增长的指针数组追加） | 只有这个存档走到 | H 腿下一棒 |
| C | 比赛日设置 `0061c970` | 先到 `00401860`（已移植，但在人员文件里，D 腿测试没注册），加上全部移植后停在 `007b2580`（FIXTURE vf3） | 赛程对象的虚函数，账本里还是 todo | 赛程（fixtures）腿 |
| 全部 5 个 | J1 `007aff50` | 不停，差 89 个堆字节（45 块，每块 +5、+0xb）加 1 项 `mem.heap` | J1 的移植从栈上已死的字节拷贝（帧残留，原版也这样）。J1 自己验证时用的是“其他调用按原版回放”，原版的被调函数留在栈上的字节就是原版的。这里被调函数是其他腿的移植，它们不按原版在栈上留字节，所以拷到的值不同。不填 0xcd 时差 `4c != cd`，保留原版栈后差 `4c != 00/53`，说明这些字节来自步骤内部被调函数留下的栈内容 | J1 下一棒（用 `w1j1_frame.js` 找出是哪个被调函数的帧残留，再由那条腿照原版在栈上留字节） |

改动的移植：没有。上面没有一处是单个函数内的小错误。都是缺移植，或者跨函数的栈残留。

### 28.5 反向对照

- **CLUB 植入**（`game-db-club.js` 第 463 行，+0x10 字节异或 1；副本在 scratchpad 的 `w1s2/plantC`）：CLUB 步在 222、A、C、D 上报差异（1,435–1,697 处），NATION 步（`00744a20`）在 5 个存档上都报 231 处。B 的 CLUB 步停在 `00796050`，所以看不到植入，这是这个存档的覆盖缺口。
- **TEAM 植入**（`game-db-team.js` 第 100 行，NATIONAL_TEAM +0xd6 的年份 0x76c → 0x76d）：TEAM 步在 222 上仍是 ok。原因：`0078c380`（第 266 行）在 a6 为真时调用短日期的 vf `0x10`，即 `009757f0`（`game-util.js` 第 168 行）。它读入日和年，写到 +4、+6，也就是 +0xd4、+0xd6。所以构造时写的 0x76c 在 `post` 之前总会被覆盖。这处植入是等价变异，不是比对工具的漏洞。
- **未改动的代码：** 222、A 上各腿步都是 0 差异，不误报。

### 28.6 账本建议（不改 `build_w1_ledger.py`，它归 W1-T）

- 加一列 `saves0`：这一行所在的步在几个存档上整步 0 差异（取 `copy/game-oracle/w1s/run/*.json`）。
- step-verified 需要满足：222 上 0 差异，并且至少 3 个其他存档也 0 差异。在 KNOWN 里或停在未移植函数上的存档不算。按这一条，F 腿的 CLUB 步和 H 腿的人员步目前只有 3 个和 1 个其他存档，人员步不够。J1 步的整步差异要等 J1 下一棒解决后才算。

### 28.7 交回时的状况和下一棒

- W1-S2 运行期间提交了 I、J2、J3（部分）、J4、E4（整个 DATABASE 步）、L（部分）几条腿。`runner-3` 用的是当时的工作区，在新的 HEAD 上，有些 other 步会变成能跑通，也可能有 KNOWN 项开始通过。下一棒要先在新 HEAD 上重跑运行器和测试（经 `heavy.sh`），按结果更新 KNOWN 和本节的表。
- 2010 年的存档（175 MB）还没做快照。
- 运行器的 CLUB 植入副本是 18:42 的 src。在那个副本上，other 步 `007303c0`、`007856d0` 是“停”，而在工作区上是 ok。这是之后的提交带来的，和植入无关。

### 28.8 协调者复核（2026-12-18）

- 在新 HEAD（含 I、J2、J3 部分、J4、E4、L 部分）上重跑：整个 DATABASE 步 `0043c34d` 在 3 个其他存档上停在已知的未移植函数（`00796050`、`0081b4c0`、`0044ac30`），Roma 的链接遍历另停在 `007960a0`；补了 4 条 KNOWN，测试 5/5 通过，峰值 3.0 GB。
- 反向对照发现一个缺口：存档 222 的检查只要求“归某路测试所有”的步为 0。整个 DATABASE 步不归任何一路，所以在它里面植入错误时，222 的检查仍通过，只因 KNOWN 键对不上才失败；没有这几条 KNOWN 时就报不出来。修法（交 W1-S3）：记下 222 上当前为 0 的全部步作为基线，任何一步从 0 变为非 0 都要失败；并把 E4、J2、J3、J4、L、M1 的步登记为各路所有。

## 35. W1-M1：小管理器读取（M1 路，第一棒）

### 35.1 步和范围

M1 腿是读档函数 `0043bb30` 调用的四个小管理器读取。每个管理器读取在一步里只调用一次，所以整步比对就是从它在轨迹里的 in 记录到 out 记录（`tools/game-oracle/w1m1_trace.py`，数据在 `copy/game-oracle/w1m1/`）。

| 步 | 调用点 | 函数 | 222 上的前记录号 | M1 函数（个 / 字节） |
|---|---|---|---|---|
| news | `0043c416` | `0064f630` NEWS::load | 259 | 42 / 15.5 KB |
| regen | `0043c5de` | `0066d250` REGENERATION_MANAGER::load | 277 | 14 / 4.6 KB |
| scout | `0043c6b8` | `00674d30` SCOUT_MANAGER::load | 285 | 23 / 6.2 KB |
| training | `0043c6f2` | `006bf870`（训练读取） | 287 | 42 / 6.4 KB |

移植在 `src/game/game-db-small-mgrs.js`（浏览器全局名 `CMGameDbSmallMgrs`），测试是 `src/test/game-dbm1.test.js`（`W1M1_STEP`、`W1M1_PART`、`W1M1_ONLY` 三个环境变量）。连接文件 `game-dbm1-link.js` 在 J3 的注册之上加 M1 的移植，所以训练步依赖 J3c 未提交的 `0097d920`、`00977180`、`00481400`。

### 35.2 结果

四步在 222 上整步 0 差异（.data、堆、分配器、文件、调用者栈、eax），各步采样的逐调用比对加读检查也全部通过。每步一个植入，都报出差异：

- regen：第 2 次 0x20 字节记录读取（`0065e380`）后，u32 +0 异或 1；
- scout：第 3 次委派读取（`0078bb20`）后，u8 +0x48 异或 2（第一次选的 +0x41 在 222 上是 0，改成了非 0 字段）；
- news：经理任命部分（`0041f740`，只调一次）后，u16 +0x42 异或 2；
- training：第 6 次 `0071a450` 读取后，u32 +4 异或 1。

### 35.3 原版行为和移植要点

- **NEWS 的类型工厂 `0064ce90`**：按 i16 类型分 139 种，每种是“operator new 固定大小，再调构造”。表由静态分析跳转表得到，只存地址和大小。
- **新闻条目的读取**大多是一串“读到第一个失败就返回 0”，有的按新闻版本号（u16 `00d21de8`）或数据库版本号（u16 `00d54f76`）开关字段，低版本时先写 0。也有几个（`00583ac0`、`0056f830`）不看返回值，全部读完返回 1。
- **人员列表的计数**（`00584340`、`0058bfe0`）：新闻版本低于 0x3e 时最多 3 个；`0058c290` 把计数读进流参数自己的栈槽。
- **训练的文字处理**：`0097c730` 是 `0097d920` 的另一入口（先去首尾空格，再处理标记字符，最后把空格补回）；`0097b7f0` 是 `0097b650` 的宽字符版（`00979eb0` 查池）。`00f8e6a7` 置位时的编号分支没有移植（222 上不走）。
- **两个“eax 不比”**：`00509070`（析构体）和 `0097c320` 的 eax 是被调函数留下的无意义值，唯一的调用者不用它，所以返回宽度记为 null。
- **`006bedf0`**：222 上目录里没有文件，循环体没有覆盖；排序（`00a4010e`，比较函数 `006b89e0`）在 222 上会跑，比较函数已移植。

### 35.4 移植的非 M1 函数

| 地址 | 行 | 原因 |
|---|---|---|
| `00722090` | +M2 | scout 步需要（动态类型转换） |
| `0053e370` | +M1（不在 W1 账本） | 很多列表 vftable 的 +0x18 清空方法，scout 步调用 |
| `00977690` | +L | training 步调用 730 次，`0097d920` 的包装 |
| `0066b810` | +J4 | J4 认领但没移植；training 步需要（指针数组插入，按 0x32 增长） |
| `006b89e0` | +M1（不在 W1 账本） | `006bedf0` 排序的比较函数 |
| `0041e010` | 不在账本（EXTRA） | `0041e050` 两个数组的元素构造 |
| `005cf410`、`0040fb70` | 共享行 | news 和 training 步需要；它们也在 L、M2 的步里跑，所以要等那些步完成才算 step-verified |

### 35.5 剩余

1. 共享行（`0040fb70`、`005cf410`、`00733cc0` 等）等 L、M2 各步完成。
2. `0097b7f0` 的编号分支、`006bedf0` 的循环体（需要有训练文件的存档）。
3. 多存档（G5 的 V-B 要求 222 之外至少 3 个存档）和抽样变异，没做。

### 34.6 W1-L2：奖项和战术（L 路，第二棒）

本棒完成 award 步（`005d5550` AWARD_MANAGER，前快照 291），战术步（`006a88d0`，前快照 273）只移植了叶子函数。移植仍在 `src/game/game-db-managers.js`，测试仍在 `src/test/game-dbl.test.js`。

**award 步（存档 222）：0 差异。** 移植版从入口状态跑完整步，出口状态与原版相同：.data、堆、分配器、文件、调用者的栈、eax。另有 184 次抽样调用逐次比对，并且都过了读检查。award 用到的 40 个 L 路函数都已移植，其中 `0073bc20` 是第一棒移植的。另外移植了一个没有导出条目的函数 `00402b00`（年度奖项历史条目的构造函数，只经 `00a400ac` 调用），已加进 `w1l_trace.py` 的 EXTRA。

这一步做的事：

- 打开存档成员。版本 2 起读奖项表：每项先读一个种类字节，再按种类新建对象：
  - 1：`0040bff0`，0x38 字节；
  - 2：`00459740`，0x498 字节；
  - 3、4：`005d5090` / `005d51d0`，0x40 字节；
  - 0：`005d4ae0`，0x278 字节，存档 222 没有，未移植。
- 每个对象用自己的 vf +8 读入，再追加到 +8 的表（`00458790`）。
- 然后读两张候选名单（`004036f0`）。
- 最后新建两个 0xac 字节的文件对象（`005d3940` / `005d3af0`）。它们和第一棒的 `00656a20` 是同一模板，移植里抽成了 `fileObject(R, t, sizeFn)`。记录大小分别由 `0040d020` 和 `00403560` 求出；`00403560` 的结果是 0x17 × `00402e10` + 8 + `004030c0`。

**反向对照：** 两处植入都报出为差异，而不是“未移植”。两处改的都是存档 222 上会写进结果的值：

1. 第 100 次 `004047f0` 读完后，把 u16 +0x12 改一位；
2. `00402e10` 的返回值加一。这个函数在本步第一次求出奖项条目大小，加一后第二个文件对象的 +0x94 跟着变。

**存档 222 区分不了的分支和版本门：**

- 版本门：`005d5550` 的“版本低于 2”。222 走版本 ≥ 2 一侧；低于 2 时什么都不读，而且流不先关闭就销毁。
- 种类 0 的奖项。种类大于 4 的字节（不建对象，直接跳过）也没有出现。
- 文本流的引用写法：`0073e660` → `0073bc60`、`00734ff0` → `0072fb10`、`0073bc20` → `007387f0`。
- `004047f0` 只走了 -2（人员引用）一种写法。旧写法要走 `004047b0`、`00731520` / `00731590` / `00731600`，这些未移植。
- `0040cd70` 只见过“+0x34 为空就新建历史”一侧。已有历史时走 `00401560`，未移植。
- `004021a0` 只见过“+0x34 为空”一侧，删除路径（vf +0 = `0040cbc0`）没有走到。
- `00403da0` 两个计数在 222 上都是 0，所以 `004022a0` 和 `0041b020` 都没有走到，未移植。
- `009744e0` 只走了不换字节序一侧，`009740f0` 未移植。
- `0040ce50` 的 +4 全为空，`0072c4a0` 收到的对象也全不为空。
- 三个求记录大小的函数，在 222 上都是在本步第一次计算：都没有走“已算过，直接返回”和“打不开”这两条路径。
- 所有读失败的路径都没有走到。

上面这些走到时，要么报“未移植”，要么按反汇编照写，但没有用例验证。

**要照搬的细节：**

- 带双精度字段的奖项条目（`00402dc0`、`00402090`、`004036f0` 的内联构造、`00402e10`），用 fld / fstp 从 00ab5ee0 拷贝一个双精度常数（值为 0）；`00401c40` 写出前也用 fld / fstp 把双精度压栈。fld / fstp 只会把 signalling NaN 变成 quiet NaN，移植用 `fldFstp` 照做（D5）。
- 几个函数把数据读进参数自己的栈格，这些栈格在调用者的栈上，逐次比对会比到：
  - `00734ff0` 把 u16 下标读进第一个参数（out 指针）栈格的低半字；
  - `0040cd70` 把新建历史的指针写进 stream 参数的栈格；
  - `004047f0` 的旧写法读进 stream 参数的栈格。
- `008bf960` 先把 ib，后把“在范围内”标志写进第二个参数栈格的低字节。
- `004036f0` 和 `00403da0`：条目读失败时不释放条目（泄漏），照搬。`00404ba0` 不看 `004036f0` 的结果，照搬。
- `005d5550` 读奖项表失败时只调用析构函数（`00401170`），不先关闭流。
- 三个求大小的函数都是先写一条空记录，把写完后的流位置记成大小，然后关闭流、删除成员。`00402e10` 和 `004030c0` 在写之前会把记录字段再清一遍。

**战术步：** 本棒只移植了 8 个函数，都在 tactics 轨迹里逐次比对，0 差异：

- `005b78e0`（最低置位位）
- `008bf960`、`008c00b0`（球员位置位的规则）
- `008be6c0`（PLAYER_TACTICS 构造）
- `008bc2d0`（PLAYER_TACTICS::read）
- `008bc8c0`（TEAM_TACTICS vf +8）
- `008bc7e0`
- `00977690`（转到 `0097d920`，J3 的移植）

整步还没比，测试里 tactics 标为 partial：只比已移植的函数，不要求整步一致。

`006a88d0` 本身已看过，要点如下：

- 全局 00d54f2c 为 0 时直接关闭流，返回假；它指向的表计数 ≤ 0 时析构后返回假。
- +8、+0x18 两张表先重置，再打开成员 00bfe8d4（打不开就析构，返回假，没有错误行）。
- 读 u16 个 0x3c8 字节的 TACTICS（`008beab0` 构造，vf +8 = `008c0790` 读入），加到 +8。
- 版本门有 8、6、7、4、5 五个：
  - 低于 8：+0x38 由版本 7 的第一项（`008bd080`）决定，再调 `006a8590`；8 起直接读一个字节。
  - 低于 6 和低于 7，并且计数小于 0x1d 时，分别用 3 个和 2 个名字调 `006a5e90`。
  - 4 起读 0x24 字节的对象（`0041c1d0` 构造，vf +8 读入，再 `0041c480`），加到 +0x18；低于 4 是另一段循环。
  - 5 起读 0x4bc 字节的对象（`006a7c50`），加到 +0x28；低于 5 调 `006a7de0`。
- 最后关闭流两次。

存档 222 上每个版本门都只能看到一侧。

**账本：** `w1l-claims.tsv` 里本棒移植的行，tier 已改为 A / B（理由写在 reason 列）：

- A：含 fld / fstp 的函数（D5）、`005d5550`、`00403560`、`009744e0`、`005b78e0`、`008bf960`、`008c00b0`；
- B：读取、构造、容器类函数。

`w1l_ledger.py` 的 DONE 加入了 award，账本 step-verified 由 29 行增至 69 行（共 142 行）；tactics 的 8 个叶子已移植，记 todo，等整步完成。测试 8 项全过（3 个整步、1 个 partial 步、4 个反向对照），单进程峰值 1.07 GB，约 17 秒。

**未做（按建议顺序）：**

1. tactics 其余 40 个函数：`008beab0`、`008c0790`，以及其下的 `008c0270` / `008c0400` / `008c04e0`、`008bfa70`、`008bfcf0`、`008bfe80`、`008c06e0`、`008c50a0`、`008c52d0`、`008c5410`、`008bd1b0`、`008bef10`、`008bc720`、`008bd120`，0x24 对象一族（`0041c1d0`、`0041c480`、`0041b2a0`、`0041b310`、`0041b4a0`、`0041b850`、`0041b9e0`、`0041bba0`、`0041bc10`、`0041bd60`、`0041c0d0`、`008c4f90`、`008c5260`、`006a6000`、`006a6350`），0x4bc 对象（`006a7c50`、`006a5e10`），`0047a2a0`、`00711580`、`007115c0`、`00726690`、`0074d2e0`、`0075f010`、`004014b0`，以及 `006a88d0` 本身。还会走到 M1 的 `005cf410`、M2 的 `00722090`（W1-M1 的 `game-db-small-mgrs.js` 里已有，尚未提交）。
2. tcr（`006b4980`，24 个函数，12.4 KB）。
3. 逐函数验证（V-A 行）是后台债。

### 32.8 W1-J3d：模板引擎和 J3 整步（J3 路，第四棒）

接着 32.7：移植模板引擎的三个函数，去掉 RESERVES 链上的 `pending`，移植 `007d0dd0`，J3 整步 143 → 144 在存档 222 上 0 差异。

本棒移植的函数（`game-rules-comps.js` 的 W1-J3d 两节，tier 都按认领表）：

| 函数 | 内容 | tier | 逐次比对 |
|---|---|---|---|
| `009df3a0` | 语言 0 的语法规则：词与四个关键字比较，前两个按下一个词的首字母（元音表 `009df854` / `009df894`，`0050b1d0` 取的字母，后接 `.` 或大写，导入 isupper `00ab50f0`）选冠词，后两个问 `0097d1d0`；后缀与两个关键字比较，按下一个词末字母选文本 | A | 相等（1 次） |
| `009e19e0` | 语法处理：静态 STRING `00f91930` 首次构造（atexit 同 game-util.js 的替身），两个前缀关键字截掉前 6 个字符，两次对照表查找（`0097aeb0`），`0097c030` / `0097bf70`，按 `00eecca8` 的语言字节分 11 路，拼出结果；语言 4 的标记插入 | A | 相等（1 次） |
| `00978b90` | 模板引擎：逐字符扫描，`<%key>` / `[%key]` 字段（后面不能是数字，导入 isdigit `00ab5148`），类型名、按 kind 分 5 种取值，前后 `{..}` 名，调语法处理，按 extra 加标记 | A | 相等（1 次） |
| `007d0dd0` | COMP_MANAGER::load：表头成员（版本 1）、`007d0b80`、10 个分部依次调用 | B | 相等（1 次），另做整步 |

存档 222 走到的路径：语言 0；模板里没有 `{..}`，字段后是 `>`，类型名为空，kind 1 五个类型名都不匹配，走 `0097d840` 格式化数字；`009df3a0` 四个关键字都不匹配（词清空），后缀两个关键字都不匹配（后缀清空）。没走到的分支照反汇编写出，调到的未移植函数（`0050b1d0`、`0097d1d0`、`0097c030`、`0097bf70`、`009df320`、`009df8d0`、`009e05d0`、`009df0b0`、`009e0e50`、`009e1570`、`009e08f0`、`0097c380`、`0097bd00`、`0097bc80`、`00977ed0`、`0097a610`、`00977a60`、`00977b20`、`00979720`、`00978940`、`00978450`、`00978b60`、`009786d0`、`0097cc80`、`00985910`、`0097bb30`）走到时报“未移植”。其中除 `009df3a0` 外各语言的规则函数还用寄存器传参（esi / edi / edx），移植时要按反汇编补上。

结果（存档 222）：

| 子步 / 整步 | 差异 | 反向对照 |
|---|---|---|
| `00820430` RESERVES 分部 | 0 | `007bba00` 读完后 u16 +0x7c（年份，存档 222 非 0）改一位：报出 |
| `00978b90`（单独一项） | 0 | 传给 `0097d840` 的数字加 1（成员名变一个字符）：报出 |
| `007d0dd0`（从轨迹入口状态） | 0 | 第 3 个 `008b32e0` 的第一个引用改一位：报出 |
| 整步 143 → 144（从快照，无拼接） | 0 | 同上：报出 |

0097f010 的 0xcd 填充问题没有出现：RESERVES 和整步都不需要不填充的缓冲。`00820430`、`007bba00`、`007b4c80`、`00979560` 去掉 `pending` 后逐次比对都相等。临时反向对照（不进测试）：`009df3a0` 后把后缀改成另一个文本，报出（堆和调用者栈）；`009e19e0` 后把 `00f9193c` 改一位，报出；`009e19e0` 把第二次复制的地址写进自己参数 n 的栈格，这一格只在被调函数参数区里，逐次比较看不到（与 32.7 的说明相同），移植版照写。

要照搬的细节：

- `00978b90` 压给 `00977f10` 的结束符只写了 ebx 的低半字，高半字是本轮起始下标的高半字；逐字追加 `0097bb50` 压的字高半字是文本节点指针的高半字。
- `009e19e0` 的第二次查找把参数 STRING 的复制地址写进参数 n 的栈格（n 已先读出）；`009df3a0` 是 cdecl，三个参数是调用者参数区里的三个 STRING。
- 语言 0 的冠词规则用一个字节表把 A..z 映射到两个跳转目标，表里只有十个元音为 0。

测试 `game-dbj3.test.js`：新增 PARTS 两项（RESERVES、`007d0dd0`）、CALLS 一项（模板引擎的反向对照）、整步一项和它的反向对照；`W1J3_PART=step` 选整步。

账本：`w1j3-claims.tsv` 更新了 4 行说明；`ledger-w1j3.tsv` 111 行全部 step-verified（本棒新增 43 行：新移植 4 行、去掉 pending 的 4 行、原来等 RESERVES 的叶子函数和 `0047bd50`）。

测试 17 项全过（1 个逐次比对、14 个子步 / 被调函数的反向对照、1 个整步、1 个整步的反向对照），单进程峰值 1.47 GB，约 25 秒。

其他路的检查（临时副本，没有改它们的文件）：

- J4 的 c01、c02、c03、c06、c31（`BLOCKED` 清空，`J3_OPEN` 清空）：c03、c06 整步和轨迹都通过；c01、c02 停在 `0089d410`（`007bba00` 的 vf +0x98，这两个赛事类的实现），c31 停在 `008b6ad0`（`007e5200` 下属阶段对象的 vf +8，`007eda80` → vf +0x28 → vf +8）。这两个是虚函数，导出里没有函数入口，哪路都没认领。
- J2 的 load、body 去掉 `007d0dd0` 的拼接（改用 J3 链接，其余拼接不变）：两个整步都 0 差异。body 的反向对照报出；load 的反向对照（`007a6d40` 第一次的标志改 0）原来在 `007d0dd0` 的拼接处被发现，去掉拼接后这个错误让运行走进报错函数 `00981500`（未移植）而中止，测试判为没有报出，要换一个植入点或也承认报错路径。再去掉 `007aa150`、`007f9e00` 的拼接（J4 链接）时，load / body 同样停在 `0089d410`。

未做：

- `0089d410`、`008b6ad0`（见上）没有认领，J4 的 c01 / c02 / c31 和 J2 去掉全部拼接都等它们。
- J2 load 反向对照的植入点（J2 的文件，本棒没有改）。
- 存档 222 没走到的模板分支（上面列出的未移植函数，其他语言的规则函数）；逐函数验证（V-A 五条）是后台债。

## 36. W1-M2：小管理器读取（M2 路）

### 36.1 步和范围

M2 腿是读档函数 `0043bb30` 调用的其余 17 个小管理器读取（59 行：58 行 M2，加上 M1 已移植的 `00722090`）。和 M1 一样，每个管理器读取在一步里只调用一次，整步比对就是从它在轨迹里的 in 记录到 out 记录（`tools/game-oracle/w1m2_trace.py`，数据在 `copy/game-oracle/w1m2/`）。

| 步 | 调用点 | 顶层函数 | 222 上的前记录号 | 本步跑到的其他 M2 函数 |
|---|---|---|---|---|
| hnp | `0043c3de` | `006071b0` HUMAN_NON_PLAYER_MANAGER::load | 257 | `005d2e40` |
| shortlist | `0043c48b` | `006963a0` | 263 | `00679b20`、`0067c560`、`0067d560`、`00a401f0` |
| contract | `0043c4c3` | `005da650` CONTRACT_MANAGER::load | 265 | 无 |
| m6126 | `0043c4fb` | `006126b0` | 267 | `00425a70`、`004235a0`、`00413d90`、`004213e0`、`00611a60`、`00410060` |
| hof | `0043c52b` | `00606530` | 269 | `005edd80`、`004b7a30`、`005edf30` |
| edit | `0043c5a9` | `005e1d40` EDIT_SESSION_MANAGER::load | 275 | 无 |
| weather | `0043c616` | `006df250` WEATHER_MANAGER::load | 279 | `00a40030`、`00a401f0` |
| fog | `0043c64b` | `005ecfa0` FOG_OF_WAR_MANAGER::load | 281 | 无 |
| injury | `0043c683` | `00610d40` | 283 | `0060e770`、`006081b0`、`0060bcc0` |
| awol | `0043c738` | `005d7d50` AWOL_MANAGER::load | 289 | 无 |
| notes | `0043c7a5` | `006508f0` NOTES_MANAGER::load | 293 | `0042de70` |
| m5eb6 | `0043c7dd` | `005eb600` | 295 | 无 |
| simstats | `0043c834` | `006a5920` SIMULATED_STATS_MANAGER::create | 299 | `0081b4c0`、`006a3f90` |
| officials | `0043c85e` | `00653810`（裁判管理器） | 301 | 20 个（`006535e0` 及其下属） |
| m5e00 | `0043c884` | `005e00e0` | 303 | 无 |
| finance | `0043c8aa` | `005e9270` FINANCE_MANAGER::load | 305 | `005e5a10` |
| media | `0043c8d4` | `0061d240` MEDIA_COMMENT_MANAGER::load | 307 | 无 |

移植在 `src/game/game-db-mgrs2.js`（浏览器全局名 `CMGameDbMgrs2`），测试是 `src/test/game-dbm2.test.js`（`W1M2_STEP`、`W1M2_PART`、`W1M2_ONLY`）。连接文件 `game-dbm2-link.js` 在 `game-dbm1-link.js` 之上加 M2 的移植；规格 `game-dbm2-spec.js` 去掉标了 `noTrace` 的函数。17 步里没有其他路未移植的账本函数。

### 36.2 结果

17 步在 222 上整步 0 差异（.data、堆、分配器、文件、调用者栈、eax），各步采样的逐调用比对加读检查也全部通过。每步一个植入，都报出差异（测试同时检查植入确实发生，而且改的值在 222 上不是 0）：

| 步 | 植入 |
|---|---|
| contract | 第 3 次 u32 读取（第一项的 +0）改一位 |
| finance | 第 4 次 u32 读取（第一项的 +4）改一位 |
| hof | 第 5 次 u32 读取改一位 |
| shortlist | 第 2 次 u8 读取（一项的 +0）改一位 |
| injury | 第 1 次 u16 读取（日期的日）改一位 |
| m6126 | 第 2 次 u16 读取改 0x10 |
| simstats | 第 2 次 u32 读取（第一个联赛的第一个值）改一位 |
| m5eb6 | 字节块计数改一位（多读一个字节） |
| hnp | 第一次追加（`005ea270`）写入的槽改一位 |
| m5e00 | 计数读完后，新列表的 vftable 改一位 |
| awol | 第一次关闭后，第一个列表的 vftable 改一位 |
| weather | 第一个非 0 的 0..2 抽签结果改变 |
| officials | `00652130` 之后管理器列表的计数 +0x18 改一位 |
| fog | 唯一写入的字节 +8 改一位（这个值在 222 上是 0，但异或后一定不同） |
| notes、edit、media | 流不关闭（`00975390`、`00401170` 空操作）：这三步在 222 上对堆和 .data 没有影响（notes 计数为 -1、edit 的 u16 读取立即失败、media 三个计数都是 0），只能用文件状态做反向对照 |

测试 34 项全过（17 个整步、17 个反向对照；`W1M2_PART=plant` 只跑反向对照），单进程峰值 1.05 GB，约 16 秒。

### 36.3 原版行为和移植要点

- **管理器读取的公共模板**：压 0 / 版本 / 3，FILE_TYPE 按值构造在 S-0x1c，FT_INIT 和 SET_NAME 在 S-0x24 进入，FS_OPEN 在 S-0x28 进入；有一种先设名字的变体（S-8）。关闭后再把 vftable 设为 0xab5384 再关一次。版本字在流 +0x42a。
- **指针数组追加**有四种：realloc（0xa3ff4c）失败后调 973fe0 重试，增长 1（`005c9e00`）或 10（`0049bbc0`）；`00401050` 堆上 realloc，`0060bcc0`（增长 10，u32 计数）、`0081b4c0`（字节计数）；`005d2e40`（i16 计数）；`0078a000` / `00652c30`（增长 1，后者 8 字节元素）。
- **`004b7a30` 尾跳到 `00418180`**：轨迹工具只在被跟踪函数的 ret 处取 out 记录，所以它的 out 记录取在调用者的 ret 处，逐调用比对无效，标 `noTrace`；整步比对仍覆盖它。
- **`006519e0` 只由 `006519c0` 顺序落入**（不是 call），没有独立的入口，同样标 `noTrace`，由 `006519c0` 的逐调用比对和整步覆盖。
- **weather**：eax 的高位字节是无意义值，返回宽度记为 u8；`_ftol`（`00a40030`）内联（用 `game-db-club.js` 的 ftol），输入在 st(0)，没有逐调用记录。
- **`0067d560`** 用随机数（`00982790`，ecx 0xeee510）打乱，计数放在调用者的参数槽 E+4。
- **officials 的栈残留**：`00652a20` 追加的 8 字节对的第一个 dword 只写了低半字（一个 i16），高半字是栈上原来的值。在原版里这个值来自 `006535e0` 的人员循环中最后一次追加（`0073a7f0`，在 222 上；`0078a000` 同样）在入口 -4 处保存的 esi，即最后一个加入的裁判指针。移植版在追加后把这个值写到同一栈格（S-0xc），照搬这个残留。
- **`006523b0`** 的 eax 是条目数（没有条目时 0），`006535e0` 原样返回它；`00653810` 只返回 al = 1。

### 36.4 222 区分不了的分支和版本门

- edit：u16 读取立即失败，`005e16d0` 没有调用，版本 < 0xf 的分支没有走到。
- fog：版本 < 2 的分支、`00427f60` 没有走到。
- notes：计数为负，循环体（`0042dcf0`）没有走到。
- media：`004e9220`、`0061cd70`、`0061cf00` 没有走到。
- finance：第一个计数为 0，`005e3810`、`005e5960` 没有走到。
- m5eb6：`005e9eb0` 没有走到。
- m6126：`0040e6b0`、`0040fed0` 没有走到；`00425a70` 有人员的路径没有走到，也没有移植（遇到时报“not ported”）。
- hof：`005ee280`、`005edbb0` 没有走到。
- simstats：`006a5330` 打开失败的路径没有走到。
- officials：`00652220` 在 222 上没有补裁判，`00651760`（新建裁判）没有调用，也没有移植；`00651af0`（8 字节对的比较函数）没有调用（没有一组超过一个对）；`00652130` 的出错路径、`006535e0` 的 new 失败路径没有走到（后者的 eax 未与原版核对）。
- 所有步的打开失败路径都没有走到。

### 36.5 移植的非 M2 函数

| 地址 | 行 | 原因 |
|---|---|---|
| `00722090` | +M1 | 已在 M1 的文件里，hnp 和 edit 步调用；本路只登记，不重移植 |
| `00733cc0` | M1 已移植 | officials 步调用 230 次 |
| `005ea270` | 不在账本（EXTRA） | hnp 列表的 vf +4（经 `005d2e40` 追加） |
| `005c9e00`、`0049bbc0` | 不在账本（EXTRA） | finance、hof 的指针数组追加 |
| `005edb90` | 不在账本（EXTRA） | hof 排序的比较函数 |
| `007cf920` | 不在账本（EXTRA） | shortlist 的槽查找（vf +0x1c） |
| `00611ac0` | 不在账本（EXTRA） | m6126 调用 |
| `00651a80`、`006519c0`、`00651af0` | 不在账本（EXTRA） | officials 的三个 qsort 比较函数 |
| `00723160`、`008ba380` | 不在账本，没有逐调用记录 | officials 调用的 vf 转接（al = 1）和取 +0x84 |

### 36.6 账本和依赖

账本 `tools/game-oracle/ledger-w1m2.tsv`（`w1m2_ledger.py` 生成）：59 行中 58 行 step-verified；`00722090` 还要等其他路的两步（`0043c6b8`、`0043c571`）。分级在 `w1m2-claims.tsv`：A 15 行（天气、随机数打乱、浮点、裁判计数和排序），B 44 行。

依赖：只用已提交的文件。在“已提交版本 + 本路 4 个文件”的隔离副本里 34 项全过（峰值 1.05 GB），不依赖工作区里 J3d、L3 未提交的改动。

### 36.7 剩余

1. `00425a70` 有人员的路径、`00651760`，以及上面列出的 222 没走到的分支（需要其他存档）。
2. 多存档（G5 的 V-B 要求 222 之外至少 3 个存档）和抽样变异，没做。
3. A 级函数的逐函数验证（五条）是后台债。


### 34.7 W1-L3：战术和 tcr（L 路，第三棒）

本棒完成战术步（`006a88d0`，前快照 273）。tcr（`006b4980`，前快照 271）只写了四个文件对象构造函数，整步没有做。移植仍在 `src/game/game-db-managers.js`，测试仍在 `src/test/game-dbl.test.js`；`game-dbl-link.js` 在 J3 链接之后、L 路之前加注册了 W1-M1 的 `game-db-small-mgrs.js`（战术步要用其中的 `005cf410`、`00722090`）。`game-db-link.js` 没有改。

**战术步（存档 222）：0 差异。** 移植版从入口状态跑完整步，出口状态与原版比：.data、堆、分配器、文件、调用者的栈、eax。另在抽样调用上逐次比对，并做读检查。第二棒的 8 个叶子加本棒移植的 41 个，战术步的 L 路函数全部移植。另移植了四个没有导出条目的函数，已加进 `w1l_trace.py` 的 EXTRA（现有轨迹是加入前录的，所以这四个暂时只在调用者里比到）：

- `0061cf90`：战术角色表里 8 个列表的构造函数，只经 `00a400ac` 调用；
- `0076d980`、`0076d9d0`：调整 this 的转接函数（虚基类的 vf +0x84 / vf +0x98），减去自己前面一个双字、再加 0xcc，然后分别跳到 `00726690`、`0075f010`；
- `0065d500`：指针数组的追加，与 `0047a2a0` 相同，只是满了时容量加 2（`0047a2a0` 加 5）。

这一步做的事：

- 建流。全局 00d54f2c 为 0：把流的虚表改回 FILE_STREAM 再关闭，返回假；它指向的表计数不大于 0：直接析构（不先关闭），返回假。
- +8、+0x18 两张表重置，打开成员 00bfe8d4；打不开就析构，返回假，不写错误行。
- 读 u16 个 0x3c8 字节的 TACTICS（`008beab0` 构造，`008c0790` 读）。TACTICS 读入时：三段文字、u32 +0x2a、u8 +0x2e、11 个 PLAYER_TACTICS、+0x3b6 的球队部分；然后每个球员的 u16 +0x36 为 0 时取 +0x34；u8 +0x3c6 置位时再跑四个位规则函数（`008c00b0`、`008c0270`、`008c0400`、`008c04e0`）。
- 版本 8 起读一个字节到 +0x38。
- 读 u16 个 0x24 字节的 HUMAN_TACTICS_DATA（`0041c1d0` 构造，vf +8 = `0041b310` 读，再 `0041c480`），加到 +0x18。
  - 构造时先在自己的帧里建一个 0x4b0 字节的 TACTICS_INFO（`008c5410`），从 `006a6350`（`006a6000`() 的第 0 项）复制阵型，经 `0041b2a0` 复制一份加进 +4，再把 0 加进 +0x18，最后析构帧里的那份（`0041bba0`）。
  - `0041b310` 读：u16 写进全局 00d0c170；人员引用（经 `00722090` 转换后存 +0x14）；u16 个 TACTICS_INFO（`008c50a0` 读）；u16 个 u16 值；最后全局 00d0c170 = 1。
  - `0041c480` 经 +0x14 对象的虚基类调 vf +0x84（`0076d980` → `00726690`），非零时取结果的 +0x1c 交给 `0041c0d0`；为零时调 vf +0x98（`0076d9d0` → `0075f010` → `0074d2e0`），非零时把结果交给 `0041c0d0`。222 走的是后一条。`0041c0d0` 对其中每一项调 `0041bd60`，在 222 上都由 `0041b4a0` 找到已有项。
- 版本 5 起读 u16 个 0x4bc 字节的 TEAM_LAST_TACTICS（`006a7c50` 构造，`006a5e10` 读），加到 +0x28。
- 关闭流两次，返回真。

**反向对照：** 两处植入都报出为差异，而不是“未移植”：

1. 第 100 次 `008c0790` 读完后，把 TACTICS 的 u32 +0x2a（从存档读入）改一位；
2. 最后一次（第 2792 次）`006a5e10` 读完后，把它置的全局标志 00d1cf80 改回 0（222 上整步之后是 1）。

先试过的另一处植入（`008bfa70` 在掩码有序时不改字）没有报出：这类调用在 222 上本来就不改字，已换掉。

**存档 222 区分不了的分支和版本门：**

- `006a88d0` 的五个版本门（8、7、6、5、4）都只走了“版本够新”一侧。另一侧要调的 `008bd080`、`006a8590`、`006a5e90`、`0041c2e0`、`006a7de0` 未移植；版本 4 以前的那段循环按反汇编写了，没有用例。
- `006a88d0` 的全局为 0、表计数不大于 0、打不开成员、各处读失败、operator new 返回空：都没有走到。
- `0041c480` 只走了“vf +0x84 为零、vf +0x98 非零”一侧；+0x14 为空、vf +0x84 非零（取 +0x1c）、两者都为零，都没有走到。
- `0041bd60` 在 222 上每次都找到了已有项；“没有就新建”的路径（还会调未移植的 `0041bc30`）没有走到。
- `008bd1b0` 只见过阵型 3（由 `008c52d0` 传入）；其他阵型和“未知阵型改成 3 再来一次”的路径没有走到。
- `008bfcf0` 在 222 上第一个 u16 总是负的（读 8 张表），而且每张表的计数都是 0：“只读 7 张表”、读值、追加和删除重复值的整段都没有走到。
- `008bfe80` 的源表都是空的：复制值、追加、删除重复值都没有走到。
- `007115c0` 只以“不清零”调用（`00711580`），清零的一侧没有走到。
- `0047a2a0`、`007115c0` 的“重新分配失败、等待后重试”没有走到。

**要照搬的细节：**

- `008bfa70`（32 位的位规则）把“仍未找到”标志 1 写进第二个掩码参数自己栈格的低字节，之后用寄存器里的副本。
- `008bfe80` 把表序号写进参数栈格的低字节（E+4）；`0041c0d0` 把计数写进参数栈格的低字节，序号放在帧里 E-4 的低字节，这个双字的高 3 字节是入口时压栈的 ecx（this），整个双字作为下标传给 vf +0x24。
- `0041b310` 把新建块的指针写进 stream 参数自己的栈格（E+4），读 u16 值时也读进这个栈格（先清零）。
- `008bd1b0` 遇到未知阵型时，把指针参数栈格的低字节改成 3，再以这个栈格的地址递归调用自己。
- `008c52d0` 把阵型字节 3 放在入口压栈的 ecx 的最高字节（E-1）。
- `006a6000` 是无参数的 cdecl，调用者在它之前压的 0 其实是随后 `006a6350` 的参数（`0041c1d0`、`0041bd60` 都这样）。
- `006a6350` 以 jmp 转到 vf +0x24（`004a30b0`）。`004a30b0` 不在轨迹里，记录器在之后的另一次返回才关闭 `006a6350` 的调用，所以它不能逐次比对（测试里 NOT_PER_CALL），只在调用者和整步里比到。
- `008bfcf0`：第一个 u16 读不检查结果；不为负时它就是第一张表的计数，只读 7 张表。各表追加后删除前面的重复值（vf +0x10 (k, 1, 1)）。
- `0041b310` 的 TACTICS_INFO 读失败时不释放（泄漏），照搬。
- 文字读取 `0097f010` 的缓冲区在 `game-db-link.js` 里填 0xcd（原版留着栈上的旧字节）；本步整步和逐次比对都没有因此出差异，所以链接里没有换成不填充的版本（`game-dbj4-link.js` 的做法）。

**账本：** `w1l-claims.tsv` 本棒移植的 41 行 tier 已细化（理由写在 reason 列）：

- A（13 行）：`006a88d0`、位规则 `008bfa70` / `008c0270` / `008c0400` / `008c04e0`、`008bd1b0`、`008bfcf0`、`008bfe80`、`008c0790`、`0041b4a0`、`0041c0d0`、`0041c480`、`0041bd60`；
- B（28 行）：构造、析构、复制、读取、容器和取值函数。

`w1l_ledger.py` 的 DONE 加入 tactics，账本 step-verified 由 69 行增至 118 行（共 142 行）；其余 24 行都是 tcr。tcr 的四个文件对象构造函数（`006b0640`、`006b33a0`、`006b07f0`、`006b0cc0`）本棒已写（与 `00656a20` 逐条指令相同，只是求记录大小的函数不同），记 todo，没有验证。

测试：战术整步加抽样逐次比对 1 项、反向对照 2 项，全过；单进程峰值 1.06 GB（四步一起跑，10 项全过，约 31 秒）。

**未做（按建议顺序）：**

1. tcr（`006b4980`，24 个函数，12.4 KB）。轨迹本棒已录好：`copy/game-oracle/w1l/tcr.trace`（及 `.json`、`.reads.json`），选择加记录一遍 Python 峰值 1.12 GB、84 秒，读检查另起进程 0.38 GB、57 秒，`rerun_differs` 为空，125 次调用有读检查。各函数在本步的调用次数：`006aa9b0` 3349，`006b1c10` 3348，`006a9110` 3349，`006a9730` / `006a9e70` 1674，`006a9260` / `006ac4e0` 6696，`006ac420` / `006ac470` 2，其余各 1。本棒看过的： `006b4980` 的开头：先 `006b3870`，打开成员 00bff96c（打不开写错误行，返回假）；版本 3 起建四个 0xac 字节的文件对象（`006b0640`、`006b33a0`、`006b07f0`、`006b0cc0`，与第一棒 `00656a20` 同一模板，存到 +0x18..+0x24）；然后对 00d54edc、00d54ef4 两张表的每一项建两个 0x3d8 字节对象（`006aa9b0`）和一个 0x6c 字节对象（`006a9e70`），分别用 `006b1c10`、`006b1c10`、`006a9730` 读入；失败时调 `006b3870` 和未移植的 `006b3a50`；最后对 +8 表的每一项读 u32、两个字节（+4、+5）。
   - `006aa9b0`（0x3d8 字节构造）是直线代码：9 个相同的块（基址 +0x1c、+0x5c、+0x9c、+0xe0、+0x11c、+0x158、+0x194、+0x1d0、+0x27c，块内有一个日期和一个子对象）、4 对日期（+0x210、+0x224、+0x238、+0x24c，各带前面一个 -1）、+0x2f8 / +0x340 两次 `006a9e10`、+0x39c / +0x3b4 两个日期，最后 `006a9110`（把 55 个字段置 -1，+0x2c4 是单精度 -1.0）。
   - `006a9e70`（0x6c 字节构造）、`006a9730`（它的读：u32 ×4、u8 ×2、u16、u32、四个 `0054db60`、u16 +0x68）都是直线代码。
   - `006a9980`、`006a9c90`、`006abf30`、`007e1c90` 是写函数（求记录大小时用），`00579740` 是析构的一部分（把日期和子对象的虚表改回基类）。
2. 重录战术轨迹，让 `0061cf90`、`0076d980`、`0076d9d0`、`0065d500` 也逐次比对。
3. 逐函数验证（V-A 行）是后台债。

### 33.6 W1-J4b：J4 收尾和 J2 去拼接

接着 33 节和 32.8：移植 `0089d410`、`008b6ad0` 两个虚函数，J4 的五个被阻塞的赛事步（c01、c02、c03、c06、c31）变成整步比对，J4 全部 51 个赛事步和 mgr 在存档 222 上整步 0 差异；J2 去掉 `007d0dd0` 的拼接。

本棒移植的函数（`game-rules-files.js` 的 W1-J4b 一节，两者都没有导出入口，也没有 W1 账本行，在 `w1j4-claims.tsv` 里认领）：

| 函数 | 内容 | tier | 逐次比对 |
|---|---|---|---|
| `0089d410` | 两个赛事类的 vf +0x98（`007bba00` 调用）：读一个 u8 到 +0x11c，原样返回读取的 eax | B | 相等（c01、c02 各 1 次） |
| `008b6ad0` | 联赛阶段部件的 vf +8（`007e5200` 下）：一个俱乐部引用（`0073bbe0`）到 +4；版本（`00d247f4` 的 i8）小于 0x12 时把 +8、+9 清 0，否则各读一个 u8；任何一次读失败返回 false | A | 相等（c31 1 次） |

`game-dbj4.test.js` 去掉了 `BLOCKED` 和 `J3_OPEN`（改为空的 `OPEN` 表：J3 已全部移植）。c01、c02、c31 的轨迹用新的认领表重录（重录后 `--reads`；只跑 `--reads` 不重录会让读检查的记录号和轨迹对不上，报出一堆假的“多读”）。

**c31 的栈残留。** c31 整步起初差 3 个字节：`007e5200` 把栈上一个 10 字节记录按值传给 +0x38 的 vf +4（`007e5e50`），记录的 +3 字节在它的帧里从来不写，原版里是 `007eda80` 最后一次 u8 读取时 `009746d0`（流的 vf +0x18）压的字节数的高字节（0），移植版里是更早的 `007c17c0` 留下的栈地址高字节（0x30）。`game-stream.js` 的读取移植不写这些帧。`game-dbj4-link.js` 在测试里给四个读取（`009741a0`、`009741b0`、`009741e0`、`00974210`）补写值确定的压栈：字节数、目标指针、返回地址，以及 `009746d0` 的那几格（流指针、n 槽地址、n、指针、返回地址）；调用者的 esi / edi 和 vf +0x14 以下的帧不写。浏览器链路里的同一问题（以及 33 节的 0xcd 填充）留给协调者决定是否移进 `game-stream.js` / `game-db-link.js`。

结果（存档 222）：

| 部分 | 结果 | 反向对照（植入值在 222 上非 0，测试断言植入确实发生） |
|---|---|---|
| 51 个赛事整步 + mgr 整步 | 全部 0 差异 | c01、c02、c03：第 1 次 `007bba00` 读完后 u16 +0x7c 改一位，报出；c06：第 3 次 `007bca60` 后第一个带日期记录的第一个日期的年份（u16 +0x2a）改一位，报出；c31：`008b6ad0` 后 +4 的俱乐部引用改一位，报出（c04、c07、c10、mgr 同 33 节） |
| 轨迹 c01、c02、c03、c06、c31、c04、c10、mgr | 每次记录调用相等（没有“外路”），读检查通过 | — |

c01 起初选的植入点（`0089d410` 读到的 +0x11c）在 222 上是 0，改用 `007bba00`；c06 起初选的 `007bca60` 引用 +0 改一位会让运行访问越界而不是报差异，改成年份。

存档 222 区分不了的：`008b6ad0` 的版本门（222 的版本 0x15，只走到读取分支；小于 0x12 的清零分支没走到，K-1 / K / K+1 没测）；两个函数的读失败分支；`0089d410` 读到的值是 0。

**J2。** `game-dbj2.test.js` 改用 `game-dbj4-link.js`（J2 + J3 + J4 的移植），`007d0dd0` 不再拼接，按移植运行；`007aa150`、`007f9e00` 仍拼接（原因见下），`007aff50`（J1 的已知残留）也仍拼接。load、body 整步 0 差异，每次拼接处的状态与原版相同。load 的反向对照换了植入点：第 1 次 `007bb480` 的 n 改一位（植入值非 0，测试断言）。原来的植入（`007a6d40` 第一次的标志改 0）去掉 `007d0dd0` 的拼接后会让运行走进报错函数 `00981500`（未移植）而中止。

**为什么 J4 的拼接还不能去掉。** 去掉后 load 差 4 个堆字节（之后还有更多）。每个赛事步从自己的快照起跑都是 0 差异，但连起来跑时，原版的死栈把上一个赛事留下的字节带进下一个赛事，而这些字节是移植不写的帧：`00806a10` 把它从来不写的标志后一字节（入口 -0x17）随三元组复制进每个时段记录（`00808c50`），原版里这一格是之前帧的残留：

- 日期设置 `009773e0`（`game-util.js`）里调用的 `009770e0`（每月天数）压的返回地址 `009770ea` 的第二个字节（0x70）。试过在测试链接里补写 `009773e0` 下值确定的压栈（参数、两个返回地址、esi），这一类差异消失；
- 但接着是 `004fd6d0` → vf +0x28（`005024d0`）保存的 esi / edi（222 上是数组对象地址，第二个字节 0x39），edi 来自更上层的调用者，要有寄存器影子才能写对。

所以没有保留那段补写，J4 的两个拼接留在 J2 里。要去掉它们，需要让叶子帧的返回地址和保存的寄存器在死栈里与原版一致（寄存器影子，类似 31 节的 `REGS`），或者给比较加上对这类残留的说明。

测试：`game-dbj4.test.js` 69 项全过（52 个整步、8 个轨迹、9 个反向对照），单进程峰值 1.60 GB；`game-dbj2.test.js` 27 项全过，峰值 1.45 GB。

账本：`w1j4-claims.tsv` 新增 2 行（`0089d410` B、`008b6ad0` A）；`ledger-w1j4.tsv` 124 行全部 step-verified（原来的 109 行 todo 改为 step-verified，新增 2 行）。J2 的账本没有改（状态不变）。

剩余：

1. J2 去掉 `007aa150`、`007f9e00` 的拼接：需要叶子帧的死栈模型（见上）。
2. `game-stream.js` 读取帧和 0097f010 不填充缓冲区在浏览器链路里的处理（协调者决定）。
3. `008b6ad0` 的版本门和各读取器的失败分支要其他存档；逐函数验证（V-A 五条）是后台债。

### 34.8 W1-L4：tcr（L 路，第四棒）

本棒完成 tcr 步（`006b4980` TEAM_CONTAINER_RECORD_MANAGER::load，前快照 271），并重录了战术轨迹。移植仍在 `src/game/game-db-managers.js`，测试仍在 `src/test/game-dbl.test.js`。`game-dbl-link.js` 在 M1 之后、L 路之前，从 J4 的 `game-rules-files.js` 加注册了四个函数：`0054db60`、`007bd0a0`、`00783550`、`007757f0`。这四个都已提交，tcr 步要用。只注册这四个，不注册整个 J4 模块。

**tcr 步（存档 222）：0 差异。** 移植版从入口状态跑完整步，出口状态与原版比：.data、堆、分配器、文件、调用者的栈、eax。另在抽样调用上逐次比对，并做读检查。tcr 步的 24 个 L 路函数全部移植，第三棒写的四个文件对象构造函数也在本步验证。

这一步做的事：

- 先清掉各队的记录（`006b3870`），再打开成员 00bff96c。打不开就写错误行，把流的虚表改回再关闭，返回假。
- 版本低于 3：调 `006b3a50`（未移植），不关闭流直接析构，返回真。
- 版本 3 起，建四个 0xac 字节的文件对象，放在 +0x18..+0x24。它们的记录大小由四个求大小函数给出：
  - `006abd40`：TEAM_CONTAINER_HISTORY，写入函数 `006a9980`；
  - `006b2910`：整条队伍容器记录，一个 u16 加 0x3d8 字节的容器，写入函数 `006b1410`，种类 -1；
  - `006aa4d0`：TC_LEAGUE_HISTORY，写入函数 `006a9c90`，后者再调 `007e1c90`；
  - `006b02a0`：TC_CUP_HISTORY，写入函数 `006abf30`。

  四个函数的模板与第一棒的 `006543f0` 相同，移植抽成了 `tcrSize`。
- 先对国家表（00d54edc）、再对俱乐部表（00d54ef4）的每一项：
  - 新建两个 0x3d8 字节的队伍容器（`006aa9b0`，内部调 `006a9110` 置 -1）和一个 0x6c 字节的记录（`006a9e70`）；
  - 存到该项的 +0x50、+0x4c、+0x54；
  - 依次用 `006b1c10`、`006b1c10`、`006a9730` 读入。
- `006b1c10` 先把一个种类字节读进 stream 参数自己的栈格。种类为 0xff 时读全部 32 个部分，否则只读第 k 部分。部分的内容见源码里的 `TC_PARTS` 表；`006b1410` 是它的镜像写入。
- 最后对 +8 数组的每一项读 u32、两个 u8，关闭流两次，返回真。

**反向对照：** 两处植入都报出为差异，而不是“未移植”：

1. 第 100 次 `006b1c10` 读完后，把 u32 +0x18 改一位。这个字段从存档读入，测试断言它在 222 上不为 0。
2. `006b2910` 的返回值加一。这个函数在本步第一次求出容器记录大小，加一后第二个文件对象的 +0x94 跟着变。

**存档 222 区分不了的分支和版本门**（依据 `tcr.json` 的分支方向记录）：

- `006b4980`：
  - 打不开成员、版本低于 3 都没有走到；`006b3a50` 未移植。
  - operator new 返回 0：文件对象和三个新建对象都没有走到。
  - 两张表计数不大于 0 没有走到。
  - 取表项只走了“第二个数组”一侧：下标从未小于 +0x14。
  - 所有读失败路径都没有走到，包括“关闭”和“不关闭直接析构”两种。
  - **+8 数组的计数在 222 上不大于 0**，所以读 u32 / u8 / u8 的整段循环没有走到，按反汇编写，没有用例。
- `006b1c10` / `006b1410`：种类字节在 222 上总是 0xff。“只读 / 只写第 k 部分”的 32 个门都只走了一侧，各处读写失败也没有走到。
- `006a9260`：引用在 222 上全是空的，存 -1；“非空取 +8”和读失败都没有走到。`006ac4e0` 两侧都走到了，读失败没有。
- `006ac420` / `006ac470`：只在求大小时以 -1 调用，查表的各分支都没有走到；`006ac470` 只走了二进制流一侧，文本流要尾跳到未移植的 `0040e1a0`。
- `006a9730`、`006a9980`、`006a9c90`、`006abf30`：失败路径都没有走到。
- 四个求大小函数：只走了“第一次计算、打开成功”这一条路；“已算过直接返回”和“打不开”都没有走到。`006b2910` 里 u16 写失败、跳过 `006b1410` 的路径也没有走到。
- `00579740` 对每个子对象地址的判空：在实际地址上永远不成立，按“不可达”处理，移植没有写这条分支。

**要照搬的细节：**

- `006b4980` 的读失败处理不一致：国家表第二、三次读失败时不关闭流直接析构；其余读失败都先改回虚表、关闭流。所有读失败都返回真，只有打不开返回假。
- 求大小用的记录有些字段没有初始化，写进临时成员的是栈上残留：
  - `006abd40`：+0x10、+0x1c；
  - `006aa4d0`、`006b02a0`：u16 +8、u8 +0xa；
  - `006b2910`：容器每个历史块的 +0x28。

  整步里这些残留与原版相同，整步比对 0 差异。逐次比对时，这些函数和四个文件对象构造函数要保留原版的死栈（SPEC `keepDead`）；不保留时报“vfs overlay”差异。
- `006b2910` 把 u16 所在的整个双字交给 `00974410`，高半字是栈上残留。`006b1410` 把种类参数的整个栈字交给 `00974400`。
- `006ac420` 以 jmp 转到 `00738360`。`00738360` 不在轨迹里，记录器在之后的另一次返回才关闭这次调用，所以和 `006a6350` 一样不逐次比对（测试里的 NOT_PER_CALL）；它在 `006b1410`、`006b2910` 和整步里比到。

**战术轨迹重录：** `w1l_trace.py --step 273 --name tactics-l4`，输出 `copy/game-oracle/w1l/tactics-l4.trace`、`.json`、`.reads.json`。

- 资源：选择加记录一遍 Python 峰值 1.90 GB，183 秒；读检查另起进程 0.38 GB，121 秒。
- `rerun_differs` 为空，407 次调用有读检查。
- 第三棒的四个 EXTRA 函数这次也逐次比对了：
  - `0061cf90`：22376 次调用，抽 18 次；
  - `0076d980`：1 次；
  - `0076d9d0`：2 次；
  - `0065d500`：1 次。
- 测试的 tactics 步改用这份轨迹。STEPS 新增第四项“轨迹名”；旧的 `tactics.trace` 没有删。

**账本：** `w1l-claims.tsv` 本步 24 行的 tier 已细化，理由写在 reason 列：

- A（5 行）：`006b4980`，以及四个求大小函数 `006abd40`、`006b2910`、`006aa4d0`、`006b02a0`；
- B（19 行）：构造、读写、引用、析构函数。`006a9110` 写的单精度 -1.0 是常数位模式，不经 x87，所以记 B。

`w1l_ledger.py` 的 DONE 加入 tcr，账本 step-verified 由 118 行增至 142 行（共 142 行）。L 路五步全部完成。

测试：五步一起跑，13 项全过（5 个整步加抽样逐次比对、8 个反向对照），单进程峰值 1.10 GB，约 37 秒。

**未做（按建议顺序）：**

1. 逐函数验证（V-A 行）是后台债。
2. 222 没有走到的路径要用其他存档补用例，最要紧的是 `006b4980` 的 +8 数组循环和种类字节不为 0xff 的情况。
3. 旧的 `copy/game-oracle/w1l/tactics.trace`（及 `.json`、`.reads.json`）已不再使用，可以删除。

### 28.9 W1-S3：222 基线和新登记的各路步

**基线规则（补 28.8 的缺口）。** 新文件 `tools/game-oracle/w1s-base222.tsv` 列出存档 222 上整步 0 差异的步（只有步键：调用地址/被调函数#第几次经过，外加所属腿；不含存档数据）。它只能有意重写：`node tools/game-oracle/w1s_steps.js --write-baseline [运行 JSON]`（默认读 `copy/game-oracle/w1s/run/222.json`）。测试新增一项“222 基线里的步仍然 0 差异”：

- 基线里的步在 222 上不是 ok（有差异、停、出错、没走到）就失败，不论这一步归哪条腿，没人拥有的 other 步也一样；
- 基线里的步不允许同时出现在 222 的 KNOWN 里；
- 腿文件缺失（旧提交的副本）造成的 `skipped` 不算失败，只记一条诊断；
- 222 上新变成 0 而不在基线里的步，只输出一条提示（“add to the baseline”），不算失败。理由：别的分路提交新移植时常会让 other 步变成 0，若算失败，每次无关提交都会让这个测试变红；腿拥有的步本来就硬性要求 0。协调者复核时看到提示，就重写基线一并提交。

原有的“腿拥有的步 0 差异”和“其他存档对照 222”两项不变。测试现在每个存档开一个子进程跑运行器（`--save`、`--src` 指向测试所在的 src），父进程只读 JSON。

**新登记的腿（运行器 `legSetups`）。** 都是快照步，按各腿测试的设置：

| 腿 | 被调函数（步） | 设置 |
|---|---|---|
| E4 | `00749ae0`（两遍：`0043ca92`、整个 DATABASE 步 `0043c34d`）、`007350f0`、`0072fec0`、`00437c70`（全部 11 个调用点） | `game-dbe4-spec.js` 注册，6 个栈参数，比 al |
| J2 | `007d5000`（保留死栈）、`007a6990` ×5、`00730ae0` | `game-dbj2-link.js`，4 个参数，宽度取 `game-rules-groups.js` SPEC |
| J2 | `007b0e80` load、`007b0730` body | J2 测试从原版快照拼接 4 个被调函数，一遍回放做不到拼接，这里用全部移植整步比，保留死栈 |
| J3 | `007d0dd0` | `game-dbj3-link.js`，1 个参数，保留死栈；只在 `game-rules-comps.js` 已移植（且非 pending）时登记 |
| J4 | `007aa150` ×51、`007f9e00` | `game-dbj4-link.js`，3 个参数，保留死栈，SPEC 宽度 |
| L | `006578a0`、`006d5600`、`005d5550` | `game-dbl-link.js`，参数数、宽度、死栈取 SPEC；只登记已移植的（tactics `006a88d0` 还不是整步，不登记） |
| M1 | `0064f630`、`0066d250`、`00674d30`、`006bf870` | `game-dbm1-link.js`，同上；文件缺失时 `skipped` |

L 和 M1 的腿测试按调用级轨迹比整步（顶层调用的 in 到 out 记录），这些顶层调用就是上面的快照步，运行器从快照再比一次。`regAll`（other 步和“via all”重跑用）现在也按链接文件的顺序加上 J2、J3、J4（含 `0097f010` 的不填栈包装）、L、M1 和 E4 的移植，各自文件存在才加。返回值宽度支持 u8/u16/u32。

**结果（HEAD `dea0966` + 本路 3 个文件；`copy/game-oracle/w1s/runner-5.tsv`、`run5/`）。** 每个存档一个进程，157 步：

| 存档 | ok | 停 | 差异 | 耗时 | 峰值 RSS |
|---|---|---|---|---|---|
| 222 | 130 | 26 | 1（J1 残留） | 35 秒 | 2.98 GB |
| A（2003-240） | 127 | 29 | 1 | 38 秒 | 2.98 GB |
| D（2023-017） | 122 | 34 | 1 | 45 秒 | 2.56 GB |
| B（2004-005） | 121 | 35 | 1 | 31 秒 | 3.24 GB |
| C（2007-205） | 120 | 36 | 1 | 39 秒 | 2.11 GB |

222 上腿拥有的步 132 个：D、D2、E、E4 15、F、G、H、I、J3 1、K、L 3、M1 4 全部 ok；J2 9 步中 7 步 ok，J4 52 步中 49 步 ok。不 ok 的都列在 KNOWN：J1 残留；J2 的 load、body 经 J4 的赛事文件停在 `0089d410`；J4 测试本身跳过的 c01、c02 停在 `0089d410`，c31 停在 `008b6ad0`（c03、c06 在 W1-J3d 后已 0 差异，从 KNOWN 删掉）。基线写自这次 222 运行，共 130 步。

**KNOWN 的变化。** 新增的都是“停在没人移植的函数上”，没有一处是数值差异：

- 222：J2 load、body，J4 c01、c02、c31（见上）。
- 其他四个存档：L 的转会读取 `006d5600` 停在 `006c5a80`（计数为 0 时分配 0xc 字节的项，222 走不到）；M1 的 NEWS 停在各存档不同的新闻条目读取（`005227f0`、`0064bed0`、`00648ed0`、`00609360`）；A 以外的三个存档，M1 的 REGENERATION 停在 `0065e490`，L 的 AWARD 停在 `004022a0` 或 `005d4ae0`；J4 的 c06（A、B 停在 `007e4af0`，C、D 停在 `007bff20`）和 c03（C、D，`007bff20`）。
- C 另有 J2 第 5 个组设置（`00891240`）和 J4 第 24 个赛事文件（`00890690`），这两条在 c5583af 上已经出现。
- 原有条目（F 的 CLUB、H 的人员、E 的链接、D2 的比赛日设置、整个 DATABASE 步）不变。

**内存。** 每存档一个进程后，单个存档的峰值仍是 2.1–3.2 GB；把 node 堆上限从 2800 MB 降到 1500 MB，5 个存档都能跑完，峰值几乎不变。所以内存主要在 V8 堆外（快照的字节数组和各步的状态副本），堆上限不起作用。测试的子进程保留 1500 MB 上限。要降到 3 GB 以下，需要减少同时持有的状态副本（例如外层步 `post` 前只保留比较需要的区域），留给后续。

**反向对照（HEAD `dea0966` 的副本）。**

- (a) `game-db-main.js` 的 humanDefaults `m.w16(u32(o + 0xe), 0x50)` 改成 `0x51`；运行器里 E4 不拥有 `00749ae0`（这一步成为 other 步），测试里删掉这一步的 KNOWN，腿步下限相应减 2。结果：“腿拥有的步”一项通过，基线一项单独失败，报 `0043c34d/00749ae0#1 other diff 2 … +0xe: 50 != 51`。这正是 28.8 的缺口。按原样登记（E4 拥有）时，两项都失败（在 c5583af 副本上做过）。
- (b) 未改动的副本（HEAD + 本路 3 个文件）跑完整测试：6 项全部通过，0 失败，没有“不在基线”的提示，峰值 RSS 3.13 GB。

**剩余。** 峰值 RSS 仍约 3 GB（见上）；J1 残留；各 KNOWN 停点留给对应的腿；2010 年的存档还没做快照。基线要在每次有步新变成 0 时（测试会提示）由协调者重写并提交。


**补记（HEAD `5559f67`，含 W1-M2、W1-L3）。** 运行器原来没有注册 M2 的移植（`game-db-mgrs2.js`），所以 L 的 tactics 在其他存档上停在 M2 的 `005ea270`，M2 的 17 个管理器步在 222 上也都不是 ok，不在基线里，植入 M2 的故障报不出来。现在 `regAll` 加上 M2 的移植；M2 的 17 步按 `game-dbm2-link.js` 和 SPEC 登记为 M2 拥有（M1 之上），L 的 tactics `006a88d0` 也登记为 L 拥有。重跑 5 个存档：222 上 157 步中 148 步 ok，腿拥有的步 150 个（下限改为 150），基线重写为 148 步。KNOWN 只改两条原因：存档 C 的人员读取越过 `0081b4c0`（现在由 M2 移植）后，5 个堆块的首个 u32 与原版不同（20 字节，外加 `mem.heap`），整个 DATABASE 步随之不同。这是其他存档上第一处数值差异，不是停，留给 H/M2。反向对照：M2 的 finance 步（`005e9270`）里 `need(0xc, m.u32(0x00d54ef4)` 改成 `0x00d54ef8`，222 的测试必须失败；未改动的副本跑 6 项测试。结果见交回。


**协调者复核补记（HEAD `23536e9`，含 W1-J4b）。** J4b 之后 c01、c02、c31 在 222 上整步 0 差异，原来记在 222 下的三条“J4 测试 BLOCKED”停点删去；这三步在其他存档上停在 222 走不到的未移植函数（`007bff20`、`007e4b20`），按存档补进 KNOWN，三步加入基线（154 行）。复跑：未改动副本 6/6 通过；M2 finance 植入两项 222 测试都失败。今后每次有路提交，协调者复核都重跑这个测试并刷新基线和 KNOWN。

## 38. W1-N0：按步骤覆盖认定共享函数

**问题。** 各路账本只记自己的行。D 路（流、文件、包）、K 路和少数 E、H、M1 行停在 `ported`，但它们在别路已做到 0 差异的步骤里运行。本棒按步骤覆盖给这些共享函数记 step-verified。

**两份逐步数据（都在 `copy/game-oracle/w1n/`，不进 git）：**

- 原版：`tools/game-oracle/w1n_calls.py`（Unicorn，存档 222）。步骤切点与 `w1a_steps.py` 相同（范围钩子同 `w1s_steps.py`），但不拍快照。块钩子记每个函数入口，归到最内层打开的步骤；`0043bb30` 自身在步骤之间的代码记为“步骤外”。自检：步骤序列与 `steps/222/index.json` 完全一致，函数集合与 `load-calls.tsv` 的 1,693 个完全一致。耗时 507 秒，峰值 RSS 0.44 GB。
- 移植版：`tools/game-oracle/w1n_ports.js`。原样调用 `w1s_steps.js` 的 runSave（与基线 `w1s-base222.tsv` 相同的各路设置），源码取已提交版本的干净导出（`git archive HEAD src`）。它包装 `Runtime.register`，记下每步经运行时调用到的地址，并区分“我们的移植”和“测试侧”两类。
  - 我们的移植：`src/game/*.js` 的 PORTS 值，或源码文本只出现在 `src/game/` 的函数（模块注册时生成的适配函数）。
  - 测试侧：替身、拼接、包装。测试侧包装若经运行时调用到真移植，两类都记。
  - 移植版的 ok 步骤与基线完全一致（151 步）。耗时 41 秒，峰值 RSS 2.8 GB。

**认定规则（`tools/game-oracle/w1n_cover.py`，输出 `tools/game-oracle/w1n-cover.tsv`）：**

- 原版每次运行某函数，都归到它所在的最内层步骤。
- 这次运行算覆盖，条件是该步或外层某步同时满足：
  1. 在基线里，且移植版本次也是 ok；
  2. 移植版在该步经运行时调用了这个地址的真移植，而且不是只调用了测试侧函数。
- 一个函数的所有运行都被覆盖，才记 covered。
- 步骤外的运行（`0043bb30` 在步骤之间直接调用的代码，没有快照对比较它）一律不算覆盖。这类函数记 `outside-steps`，保持 open。
- `--outside-ok` 只用于对照，不用于账本：它忽略步骤外的运行。在这个口径下 covered 为 1,084 个，严格口径为 1,054 个。
- `build_w1_ledger.py` 把 covered 作为又一个来源：低于 step-verified 的行升为 step-verified，source 记 `covered (W1-N0)`。fn-verified 不会被替换。

**反向对照：**

1. J1 `007aff50` 所在步 `007b1025/007aff50#1` 有差异。移植版确实以真移植调用了 `007aff50`，但它仍记 open（`step-not-0`）；只在该步运行的 J1 函数也全部 open。
2. 模拟拼接（`w1n_ports.js --splice 008ef780`）：由测试侧函数代做 `008ef780` 的工作，不计入记录。K 步仍是 0 差异，但 `008ef780` 记为 stand-in；只经由它到达的 `008ef6d0`、`007ffc20` 记为 not-called。三者掉出 covered，其他行不变。
3. 在临时基线里删掉 K 步 `0043c3b1/008ef950#1`：掉出 18 个，正好等于“最内层步骤含 K 步”的 covered 函数；其余 1,036 个 covered 不变，没有新增。

**结果。** 账本由已提交的各路账本重建：1,524/1,693 → 1,554/1,693，升级 30 行。

- 按路：D 47→57、K 1→14、M1 117→119、`+` 0→3、`+J3` 0→1、`+M1` 0→1。
- 原以为 D 路约 130 行已被覆盖，实际不成立。D 路还剩 127 行，大多是 `0043bb30` 在步骤之间直接调用的函数（流的构造和关闭、文件名、管理器构造等）。
  - 只在步骤外运行的有 62 行，没有任何快照对比较它们。
  - 另有约 30 行还落在非 0 步：J1 的 `007aff50`、J2 的 `007b0e80` / `007b0730`，以及 `0043c53c/006b4980`（TEAM_CONTAINER_RECORD_MANAGER::load：在 runner 里停在未移植函数处）。
  - 还有一些在 ok 步里没有被移植版经运行时调用（移植内联了，或由运行时自带实现）。
- 这些行需要 D 路自己的函数级用例，或者等 W1-N 的整次加载 0 差异。

**未做。**

- 只用了存档 222。其他存档的逐步数据可以用同一工具生成。
- 账本 `w1-ledger.tsv` 由协调者在提交时重建。


**协调者复核补记。** 交回时的移植端运行早于 W1-L4 提交，tcr 步（`0043c53c/006b4980#1`）还不是 0。协调者在 HEAD `1d3ab0f` 上重跑 `w1n_ports.js`：222 上 152 步 ok；把 tcr 步补进 `w1s-base222.tsv` 后重算，认定 1110 个、未认定 583 个（交回时 1054/639）。自做反向对照：基线去掉 M2 finance 步（`0043c8aa/005e9270#1`），恰好只运行在这一步的 `005e5a10`、`005e9270` 两个函数掉为未认定，其余不变；不改基线时重算与提交的 tsv 逐字节相同。“步骤之间的运行不算覆盖”保留为默认规则：这部分代码由 N 的整次读档 0 差异来认定。

## 39. W1-X1：2007 存档人员读取的数值差异

28.9 节的补记里，2007 年第 205 天的存档上，人员读取步（`0074a004/00742a00#1`）越过 `0081b4c0` 后有 21 处差异：5 个指针数组块的第一个 u32 不同（20 字节），另加 `mem.heap`。整个 DATABASE 步（`0043c34d/00749ae0#1`）带着同一处差异。本节记原因和修正。

**定位。** 新工具 `tools/game-oracle/w1x1_watch.js`：只回放到该步的 `post` 记录（约 1.6 秒，0.6 GB），按运行器的“via all”方式运行移植，列出与原版不同的块，并记录对给定地址的每次写入和当时的移植调用栈。结果：5 处都由 `0081b4c0` 写入，调用链是 `00742a00` → `0076e5e0` → `0076df50` → `00761770` → `0079c600`（人员文件里的文字列表读取 `textsRead`）→ 列表的 vf +4，即 `0081b4c0`。原版写进去的是新建的列表项地址（就是传入的参数），移植写进去的是一个栈地址。

**原因。** `0081b4c0`（M2 移植，`game-db-mgrs2.js`）是“按字节计数、容量按 1 增长”的指针数组追加。反汇编里存入的值是 `[esp+8]`，也就是调用者压入的参数。移植没有用传给它的 JS 参数，而是从栈内存 E+4 重新读这个值。M2 的调用者都经 `at` / `vat` 进入，会先把参数写进栈，所以在 222 上没有问题。人员移植的 `textsRead` 用 `R.vcall(o, 4, p)` 直接调用，不往栈内存里压参数（按 `game-rt.js` 的约定，参数就是 JS 参数），于是 E+4 那格是别的帧留下的字节。222 上这个列表为空，走不到这里。

这不是原版的怪行为，也不是死栈残留，而是移植之间的调用约定不一致：被调的移植从内存读参数，调用的移植不写内存。

**修正（`game-db-mgrs2.js`）。** 存入的值改用 JS 参数。同一模板的其他追加函数也有同样写法，一并改掉：`005ea270`、`ptrAppend`（`005c9e00`、`0049bbc0`）、`0060bcc0`。`004235a0` 读表指针时，原来从 E+8 读，改为用参数 `tab`。同文件里还有几处读 E+4、E+8 的没有改，因为它们本来就需要栈内存：有的函数先把读到的值写进自己的参数格再读出来，有的在循环里改写参数格，有的把参数格的地址传给别的函数。

**回归测试。** 新文件 `src/test/game-dbx1.test.js`。它按游戏日期从 `save-dates.txt` 找到存档，只回放到人员读取步的 `post`，按运行器的方式（H 的注册加上全部移植）跑一遍，然后断言：

- 这一步确实走到 `0081b4c0`；
- 0 差异，包括 `sameState` 和 al；
- 同一次回放里，把 `0081b4c0` 换成修正前的写法（从 E+4 读）必须报出差异，而且差异落在块的前 4 个字节。

没有这个存档的快照时，测试跳过。峰值 RSS 0.73 GB，约 1.4 秒。

**反向对照。** 在 scratchpad 的 `x1rev` 副本里，把 `game-db-mgrs2.js` 换回 HEAD 的版本，新测试失败，报出的正是原来那 5 个块的 `+0x0` 差异和 `mem.heap`。未改动的工作区上测试通过。

**多存档结果。** 在该存档上重跑运行器（用的是当时的工作区，含其他分路未提交的改动），输出在 `copy/game-oracle/w1x1/`：

| 结果 | 步数 |
|---|---|
| ok | 141 |
| 停 | 15 |
| 差异 | 1 |

唯一的差异是 J1 残留。人员读取和整个 DATABASE 步都变成 0 差异。`game-steps-multi.test.js` 删掉了这两条 KNOWN（2007-205 下的 “diff 21”）。M2 自己的测试 `game-dbm2.test.js` 在 222 上 34 项全过。在隔离副本（HEAD `1d3ab0f` 加本路文件）上，`game-steps-multi.test.js` 和 `game-dbx1.test.js` 一起跑，7 项全过，峰值 RSS 2.84 GB。有一条“不在基线”的提示：tcr 步 `0043c53c/006b4980#1`（W1-L4 带来的，与本路无关），由协调者重写基线。

**剩余。**

- 其他文件里可能还有同类写法：移植从栈内存 E+4 等位置重读自己的参数值。调用者若不压栈，就会读错。按文件 grep `u32(E + 4)` 可以找出这类地方，其中不属于本路的文件没有改。
- 这一类错误要靠 222 走不到的路径才能暴露。今后各腿移植可以统一用 JS 参数取参数值，只在原版写参数格或者取参数格地址时才用栈内存。


## 37. W1-DS：叶子函数的死栈帧

**问题。** 原版有些函数读自己帧里从没写过的栈字节，读到的是更早的调用留下的：返回地址、压栈的参数和计数、被调函数保存的寄存器。共享的叶子移植（流读写、日期、文本读取 `0097f010`）原来不写这些帧，所以单步从快照起跑时 0 差异，连起来跑就不一样。已知的读取者是 `00806a10`（把入口 -0x17 那个从没写过的字节随三元组拷进每个时段记录的 +5 / +0xb）和 `007e5200`（按值传的 10 字节记录的 +3）。

**工具（`tools/game-oracle/w1ds_*`，输出只在终端，不写存档数据）。**

- `w1ds_origin.py`：在 Unicorn 里从快照重跑一步，在被观察函数的每次入口打印指定偏移的栈字节，以及最后写它的指令地址（`--who` 再带上写时 esp 处的 4 个字，可看出是哪个函数入口的 push）；`--probe` 打印每次入口的 ecx / ebx / ebp / esi / edi 和栈顶若干字。两遍运行：第一遍找地址，第二遍只钩这段地址的写。
- `w1ds_js.js`：同一步用移植跑（`game-dbj4-link.js` 的注册），同样打印这些字节和最后写它的移植函数（`--chain` 再带调用链）。两边逐次对照，就知道哪一帧没写对。

**模型。** 移植入口的 R.sp 当作原版入口 esp（返回地址槽），按反汇编在它下面写原版的压栈；返回地址用调用指令的下一条地址；调用者保存的寄存器从寄存器影子 `R.regs`（`{ebx, ebp, esi, edi}`，未知为空，空的不写）取。被调函数照原版以 `withRegs` 得到调用者此刻的寄存器值。只写入口 esp 以下（死栈），只有一个例外：调用者已经把参数放在原版的位置（J 路的 `at` / `vat`，以及这里的移植自己调用时），叶子函数自己写参数槽（`009746d0` 把读到的字节数写回 n 槽，`0097441x` 从自己的参数槽写出）就写在那里；判断方法是参数槽里的值和传入的参数相同（`game-stream.js` 的 `entry`），不同时在入口下面另起一个帧放参数。

| 函数 | 写的内容 |
|---|---|
| `009741a0`（u8 读） | 压 1、p，返回地址 `009741ac`；调用者的 esi 传给 vf +0x18 |
| `009741b0` / `009741e0` / `00974210`（u16 / u16 / u32 读） | 保存 esi、edi（影子）；压 n、p；返回地址 `009741c0` / `009741f0` / `00974220`；vf +0x18 的 esi = 流、edi = p。`00974210` 换字节序时还把原值写进 p 的参数槽（入口 +4），这一格在入口 esp 之上，不写（目前的存档都不换字节序） |
| `009745f0`（n 个 UTF-16 单元） | 保存 ebx、esi、edi；压 2n、p；返回地址 `00974609`；vf +0x18 的 ebx = n、esi = p、edi = 流 |
| `009746d0` / `00974700`（读 / 写恰好 n 字节） | 保存 esi；压 n 槽地址、n、p；返回地址 `009746e5` / `00974715`；n 槽（入口 +8）接收实际字节数；vf +0x14 / +0x1c 的 esi = n。vf +0x14 以下（`00974a30` 及更深）不写 |
| `00974400` / `00974410` / `00974440`（写 u8 / u16 / u32） | 值放在自己的参数槽（入口 +4，换字节序时写换后的值）；压 n 和槽地址；返回地址 `0097440c` / `00974430` / `00974480` |
| `00975bd0`（闰年） | 年份是 4 的倍数时保存 esi（做除以 100 的除法前） |
| `009770e0`（每月天数） | 压年份；调 `00975bd0` 的返回地址 `009770ea` |
| `009773e0`（设日期） | 保存 ebx、ebp、esi、edi；之后 esi = 日、ebp = 年、edi = 日期对象、ebx = 月；按路径压年、月并调 `009770e0`（返回 `00977406`，日超过月长时再一次 `00977419`，此后 si 改为月长、esi 高半保留），压年调 `00975bd0`（返回 `00977439`），有星期时调 `00976090`（返回 `00977477`）、压移动天数（只知道低 16 位）调 `009762d0`（返回 `0097749a`） |
| `00995770`（SI_DATE 设日期） | 赛季码 ≥ 600 时保存 esi、edi；压星期、年、月、日，调 `009773e0`（返回 `009957cb`） |
| `0097f010`（文本读取，`game-db-link.js` 的适配） | 帧不再填 0xcd（原版这里是栈上原有的字节）；长度读 `00974210` 在入口 -0x818（返回 `0097f02a`，压 LEN 地址）；成功后保存 ebx、esi、edi，`0097b030` 的压栈 0 和返回 `0097f045`；每个单元的 `009741b0` 在 -0x824（返回 `0097f0ed`，ebx = 单元地址、esi = 本段单元数、edi = 序号）；每段后 `0097b290` 的压栈（段长、缓冲区）和返回 `0097f107`；多读的一个单元在 -0x824（返回 `0097f06d`）；文本进共享池时 `0047b040` 的压栈和返回 `0097f0a4`、`0097aa40` 的压栈和返回 `0097f0b0` |

**寄存器影子的来源（J 路的移植）。** 在连续加载的赛事里，`00806a10` 拷到的字节来自：

- `009770e0` 在 `009773e0` 下的返回地址 `009770ea`（上表）；
- `005024d0`（J4，`game-rules-files.js`）保存的 esi、edi：它在 `004fd6d0` 的 vf +0x28 下，`004fd6d0` 又在 `00450d90`（数组的 vf +0xc）下。现在 `00450d90` 保存 ebp、esi，写返回地址 `00450db0`，以 ebp = 下标、esi = 数组调 `004fd6d0`；`004fd6d0` 保存 ebp、esi，写返回地址 `004fd6f7`，同样传给 vf +0x28；`005024d0` 保存 esi（= 数组）和 edi。edi 来自 J1 的 `006cb590`：它两处调数组 vf +0xc 时 edi 都是列表（this + 0x4c），ebx / esi 分别是 this / 下标和下标 / 新日期，ebp 是它对齐前的帧（入口 -4）；
- `007cee40`（J1，`game-rules-transfer.js`）保存的 ebx（入口 -0x30）：`006cb590` 调 `00806120` 时 ebx = 年份、esi = 0，`00806120` 原样传给 `007cee40`。现在 `007cee40` 按影子写 ebx、ebp、esi、edi 四格。

J1 的 `game-rules-base.js` 新导出 `withRegs`、`saveReg`。`game-rules-files.js`（J4）因为 `005024d0` 的保存寄存器必须在那里写，也改了三个函数（`00450d90`、`004fd6d0`、`005024d0`，只加写栈和影子，不改堆上的效果）。

**测试专用补丁并入正式链接。** `game-dbj4-link.js` 去掉了 `keepStack`（`0097f010` 不填充）和 `readFrames`（四个读取和 `009746d0` 的压栈）：两者现在由 `game-db-link.js` 和 `game-stream.js` 做，浏览器链路也一样。`tools/game-oracle/w1s_steps.js` 里那份 `0097f010` 不填充包装（S3 的文件）现在不起作用（适配不再调用 `R.alloca`），可以删掉。

**J2 去拼接。** `game-dbj2.test.js` 不再拼接 `007aa150`、`007f9e00`：load、body 两步整步 0 差异（J1 的 `007aff50` 在下面的 J1 残留解决后也不再拼接，`SPLICED` 为空，load、body 和全部反向对照仍过）。去拼接的过程：只有新的叶子帧时 load 差 52 个堆字节（26 个时段记录的 +5 / +0xb），加上数组那条链的影子后 12 个，再加 `007cee40` 的影子后 0。body 不再拼接任何调用，从 `SPLICED` 里去掉。load 的反向对照换了植入点：经理自己的第二个赛事（id 0x1bf7a）建造时 n 改成 1（原值非 0，测试断言）；原来的植入（第一个赛事的 n 改一位）不再有拼接处报出，运行会走到未移植的报错函数 `00981500` 而中止。

**J1 残留（已解决）。** 用两个工具对照，`00806a10` 拷到的字节在原版里来自文本分配器 `009c6560` 入口保存的 ebx（原文本缓冲区指针）和 edi（较短的长度）。调用链是 J1 的移植 → `0097cd70`（由 C 字符串构造 STRING）→ `0097cbb0`（设文本）→ `0097b4b0`（设文本，返回 `0097cbf7` 之下的 `0097b511` / `0097b4df`）或 `0097b290`（追加）→ `004b1710`（写前复制）→ `0047aff0`（返回 `004b17f7`）→ 分配器 vf +0x10（返回 `0047b024`）。这几层在 W1-C 的文本移植里是 JS 内部调用，没有栈帧。现在 `game-db-link.js` 的文本适配在效果之后按原版顺序补写这几层的帧（`constructAt`、`setTextAt`、`textCallAt`、`writableAt`，四个函数，先取调用前的节点状态：引用数、长度、容量、缓冲区、池是否锁定），只写到这几个调用为止，更深的帧不写。只在适配里给 `004b1710` 写帧不行：移植里它的入口 esp 和原版差 0x60。补帧后时段记录不再有差异，剩 1 个字节：`007a61e0` 打包字的第 4 字节（入口 -5）在原版来自 `00820ae0` 入口保存的 esi（入口 -4，新对象指针的最高字节）。`008209a0` / `00820a40` / `00820ae0` 的共用部分（`game-rules-base.js` 的 `child`）现在按影子保存 esi、edi；`0085ec50`（`game-rules-nations.js`）调 `00820ae0` 时以 `withRegs` 给出 esi（新对象）和 edi（它的 +0x30）。其余约 96 处调用点没有给影子，那里不写（未知不写）。J1 步（存档 222，合并链接，保留死栈）的堆差异从本棒之前的 89 字节变成 0。这些帧写入函数读内存时用 `m.read`（不经 `m.u8` / `m.u32`），因为它们读的节点、池和缓冲区字段不一定在原版的路径上，经 `m.u32` 读会被逐调用测试的读检查报为“读得比原版多”（第一版就是这样在 I、J2、J3、J4、K、L、M1、M2 的逐调用测试里报了错）。反向对照：把 `009c6560` 帧里保存的原文本指针改一位，J1 步差 54 字节（时段记录的 +5 / +0xb）；把 `0085ec50` 给的 esi 影子改最高字节，差 1 字节；改回后都是 0。

**反向对照。** 把 `009770e0` 写的返回地址 `009770ea` 改成 `009771ea`（正是 `00806a10` 拷的那个字节）：J2 的 load、body 两个整步都报差异；改回后 4 项全过。



**协调者复核补记（37）。** 在 HEAD `4112959` 加本路文件的隔离副本上复核：J2 和多存档测试 33/33（J1 步 `007b1025/007aff50#1` 去掉 KNOWN、加入 222 基线）；全量 10,743 项 0 失败。植入：`child()` 的 esi 存到 E-0xc，J2 load 整步和 222 两项都报出；`009746d0` 压栈的字节数高字节改 1，J4 c31 报出。`readU16` / `readU32` 叶子帧的返回地址改 1 都没有被抓到：222 上没有任何代码复制这两个槽，和本路自报的“从不被复制的槽抓不到”一致，记为 222 数据限制。W1-N1 指出 `0097cbb0` 文本帧在节点为 0、文本为空时先读了节点状态（原版此时 `0097b4b0` 直接返回），读档已走不到，留作小修。

## 40. W1-X2：端口不得从栈内存重读自己的参数

**问题。** 39 节的错误是一类写法：端口从自己的参数槽（入口 esp + 4、+ 8……，即 `m.u32(u32(E + 4))`）重读参数值，而不用传给它的 JS 参数。调用者经 `at` / `vat` 进入时，参数已经写在槽里，两者相同，所以 222 上看不出来。调用者用 `R.call` / `R.vcall` 时不压栈，槽里是别的帧的字节。本节排查 `src/game/*.js` 全部端口。

**工具。** `tools/game-oracle/w1x2_scan.js`，只读源码，不执行：

- 按文本顺序跟踪 R.sp 的绑定（`E = R.sp`、`S = u32(R.sp - 8)`、`frame(R, n)` 等），把离入口 esp 偏移 ≥ 4 的引用都列出来，标出用法：读、写、取地址；
- `--reads`：某个槽只被读、从不被写、也不取地址的函数，即重读的候选；
- `--addr`：取了参数槽地址但自己从不写它的函数，被调函数读到的是调用者压的值。

扫描按名字跟踪，同名变量会误报（例如 `s`、`t`、`p` 在别处绑定过 R.sp），候选逐个看过源码。拿不准的用反汇编核对，例如 `0071baa0`：`[esp+0x28]`（第二个参数 x）每次循环重读，函数内没有写它。

**分类。**

- (a) 合法：原版写自己的参数槽，或取槽的地址（读取函数的目标、按值对象的析构等），或写后再读；
- (a') 按值传的结构或变参：参数本身就在栈上，由调用者在原位构造。包括 `fileObject` 模板（`00656a20` 等 7 个）、J3 的 `007cc3a0` 模板、`0064c680`、`0097aeb0`、`007d6840`（调用者先在栈上写好记录，`at` 不带参数）、`007fcc00`（cdecl 变参，以 0xff 结尾）。这些端口只能用 `at` / `vat` 或 `raw` 调用；
- (a*) 写低字节、读整字：`009dcf40` / `009dd060`（`game-rules-base.js`）和 `setLanguage`（`0072e070`，`game-db-lang.js`）。它们先写槽的低字节，再把整个字传下去，高 3 个字节是调用者压栈时留下的。这是原版的行为，照搬。现有调用者都用 `at`；
- (b) 重读未改动的参数：应当用 JS 参数；
- (d) 取地址交给被调函数读：`007db300`（`game-rules-files.js`）把键参数槽的地址交给比较函数。端口自己不写这个槽，靠调用者压栈。

| 文件 | 有参数槽引用的函数（扫描） | (b) 已改 | (b) 只列出 | (a') | 其余 (a)、(a*) 或误报 |
|---|---|---|---|---|---|
| `game-db-managers.js` | 21 | 3 | | 1 模板 | 17 |
| `game-db-mgrs2.js` | 6 | 1 模板（2 个端口） | | | 5 |
| `game-db-small-mgrs.js` | 20 | 7 | | 1 | 12 |
| `game-rules-comps.js` | 17 | 4 | | 2 | 11 |
| `game-rules-groups.js` | 19 | 2 | | 1 | 16 |
| `game-rules-files.js` | 39 | | 11 函数加 1 模板（13 个端口），另 (d) 1 | 1 | 26 |
| `game-db-lang.js` | 6 | | | | 6 |
| `game-rules-base.js`（J1） | 2 | | | | 2 (a*) |
| `game-stream.js`、`game-util.js`、`game-db-link.js`（W1-DS） | 25 / 5 / 0 | | 0 | | 全部 (a) 或误报 |
| `game-db-people.js`、`game-events-cfg.js`、`game-load-body.js` | 1 / 2 / 1 | | | | 全部 (a) |

W1-DS 的三个文件没有 (b)：`game-stream.js` 的 `writeFrom`、`exact` 写自己的参数槽，再把槽的地址交出去，这是原版的行为（31、37 节）。调用者没压栈时，`entry` 另起一个帧，把参数写进去。`game-util.js` 的命中都是对象指针 `s` 的字段（误报）。`game-db-link.js` 只有 `at` 本身。

**修正（(b)，取 JS 参数；u8 / u16 参数按原版读的宽度截断）。**

- `game-db-managers.js`：`004f00a0`（三个字）、`0040cb30`（a、b）、`006b1410`（kind 的低字节）；
- `game-db-mgrs2.js`：`reallocAppend` 模板（`0078a000`、`00652c30`）；
- `game-db-small-mgrs.js`：`0076f1f0`（flag）、`0078b9c0`（kind、首字）、`00787710`、`0079b900`（流）、`0071baa0`（x）、`0071a800`（x）、`0071b990`（x 的低 16 位）；
- `game-rules-comps.js`：`007f4310`（流）、`007f6490`（folder）、`008ba260`、`008b9bb0`（code）；
- `game-rules-groups.js`：`006c8ee0`（下标字节）、`0088cf20`（level）。

改前先查了每个端口的调用者：都把这些参数作为 JS 参数传入（`at` / `vat` / `pat`），没有只在栈上写参数、不带 JS 参数的调用者。`007d6840` 就是这种调用者，所以它不改。

**没有改的 (b)。** `game-rules-files.js`（J4）的工作区里有 W1-DS 未提交的改动，本路没有改这个文件，只列出建议。涉及的函数是 `007aa150`（流 s、w）、`discSetup` 模板（`008a9b20` / `00880070` / `0089cd10`，rules）、`00889fe0`（下标、rules）、`0089d180` 和 `0088d410`（端口签名里没有参数，从槽读下标和 rules）、`007c17c0`、`00817910`、`00817840`、`0081eef0`（流）、`007d1ca0`（src、flag）、`007db300`（函数指针 fn）。`007db300` 的键槽（d）可以照 `game-stream.js` 的 `entry` 处理：槽里的值和参数相同时用这个槽，否则在入口下面另写一格。直接写 E+4 会改到不压栈的调用者的局部变量。

**约定（今后的端口）。**

1. 参数值一律取 JS 参数。按原版读的宽度截断：字节参数用 `& 0xff`，字参数用 `& 0xffff`。
2. 只在三种情况下用参数槽：
   - 原版写这个槽（包括把槽当局部变量用、读取函数写进去）；
   - 原版取这个槽的地址；
   - 原版写后再读。
   这时槽是原版的局部存储，读写都照原版。
3. 按值传的结构和变参本来就在栈上，由调用者在原位构造，端口可以从栈上读。这类端口在注释里写明“只能用 at / vat / raw 调用”。
4. 写低字节、读整字这类依赖调用者压栈的地方（a*），在注释里写明。新调用者必须用 `at` / `vat`。
5. 调用另一个端口时，优先用 `at` / `vat`：它们写参数槽，原版被调函数读死栈或参数槽的副作用也就照原样出现。直接用 `R.call` / `R.vcall` 时，被调端口只能依赖 JS 参数。

**测试。** 新文件 `src/test/game-argslot.test.js`，不用存档，也不用 exe。对 `0078a000`、`00652c30`、`004f00a0`、`0071b990`、`0071a800` 各调两次：一次用 `R.call`，参数槽先填 0xa5（不压栈）；一次先压栈再调用。两次结果必须相同。最后一项是工具自检：在同一套检查里换上修正前的写法（从 E+4 重读），`R.call` 那次必须报错。

**反向对照。** 在 scratchpad 的副本里，把 `game-db-managers.js`、`game-db-small-mgrs.js`、`game-db-mgrs2.js` 换回 HEAD 的版本，五项都失败，读到的值是 0xa5a5a5a5；工作区上 6 项全过。


## 41. W1-N1：读档整体验收（第一棒）

**目标。** 38 节说明，`0043bb30`（GAME::load）在各步之间自己调用的代码没有任何快照对比较过，D 路等约 120 行因此停在 open。本棒移植 `0043bb30` 的函数体，让整次读档以我们的移植运行（每一步的被调函数也是我们的移植），从第一条快照跑到读档结束，与原版整体比较。

**移植（`src/game/game-load-body.js`，新文件；tier 按 V-A 处理）。**

- `0043bb30`：按反汇编逐条移植。帧照原版：入口 esp 记 E，序言后 B = E - 0xf68，局部变量都在 B 加原版偏移处（三个流对象 +0xfc / +0x6e4 / +0xb20，两个文件夹 +0x14 / +0xa0，文件名 +0xc0，摘要 +0x538，步数计数 +0x10，注册表取出的 30 个管理器 +0x44..+0xbc，按值参数指针 +0x20）。每次调用都用原版的 esp：参数和按值结构写在原版压栈处，返回地址写在其下，被调函数以 R.sp = 入口 esp 进入。SEH 帧（E-0xc，处理函数 `00a43398`，E-4 的状态字节）照原版挂到 fs:[0]，保存的寄存器从寄存器影子写入；每次调用时把原版此刻的 ebx / esi / edi 放进 `R.regs`（ebp 恒为 GAME），供 W1-DS 的叶子帧使用。
  - 第一次调用（first ≠ 0）：保存文件夹和文件名，`00749ae0` 只读库头，报告一步（`00437d30`），返回 al = 1。
  - 第二次调用：解包、删临时文件、移动解包出的文件、重置各管理器（`004364a0`）、读游戏头和摘要、随机种子，然后按序调用数据库、规则组、比赛事件配置和 25 个管理器的读取，最后设置 GAME（`00436750`、`0061c970`、注册表写入 `00994f90`、`0097fa80` 等），返回 al = 0。
  - 存档 222 走不到的路径一律抛 Unported 并写明是哪条：某一步失败后的报错路径（`0043c8e1`）、第一次调用没有文件夹（`00436310`）、有网络客户端（`00436be0` 非 0）、+0x169 置位时的注册表键（`009970b0`）。
- `00996260`（局域网广播）：原版在 Unicorn 里也不运行（`gamevm.py` 的 SKIP：直接返回 0，弹出一个参数），移植里是同样的替身。

**整体检查（`src/test/game-load-whole.js` 工具，`src/test/game-load-whole.test.js` 测试）。**

- 起点：分步快照的第 0 条（驱动第一次调用读档时）。驱动参数（返回地址、文件夹、文件名、keep）取自第 1 条记录入口 esp 以上的栈，GAME 取自 `0043ac70` 那一步的 ecx。注册用 `w1s_steps.js` 的 regAll（与它的 "other" 步骤相同），再加本棒的 PORTS。照 `w0.load` 循环调用，直到返回 al = 0。
- 终点比较：与最后一条记录（读完的游戏）比 .data、堆、分配器（存活块、空闲表顺序、brk、live）、替身计数、打开的文件、查找句柄、文件覆盖层、入口 esp 以上的栈（驱动的帧），以及调用次数和每次的 al。
- 沿途检查：`0043bb30` 自己发起的 39 步（index 里 func 为 `0043bb30` 的 pre 记录）按“被调函数 + 入口 esp”认出。进入时与该步 pre 记录比（检查步骤之间的代码），返回时与 post 记录比（检查这一步）。某步 pre 或 post 不同，计 1 处差异；因为差异可能在终点之前被覆盖掉（见反向对照）。入口 esp 以下的栈和 ecx 只报告不计数。
- `--splice KEY`（临时选项，输出里列出）：列出的步骤不运行。进入时照样与 pre 比较，然后把 post 记录的整个状态装进运行时，返回 post 的 eax。测试目前拼接 J2 的规则组读取 `0043c385/007b0e80#1`（J1 的 `007aff50` 在它下面），W1-DS 合入后去掉。
- 输出 JSON（`copy/game-oracle/w1n/whole-222.json`）记录结果，以及“步骤之外以我们的移植调用过的地址”（`ours_outside`）和测试侧函数（`test_outside`）。

**结果（存档 222；HEAD `32449f1` 的干净导出加本棒文件；工作区上结果相同）。**

| 运行 | 结果 | 差异 |
|---|---|---|
| 拼接 `007b0e80` | ok：39/39 步认出，每步 pre、post 都相同，终点 0 差异，两次调用 al = 1、0 | 0 |
| 不拼接（HEAD） | 从 `007b0e80` 的 post 起不同，其后 31 步都带着这些差异 | 161：堆 128 字节（时段记录 +0x5 / +0xb 一类的死栈残留，另有 +0x3 / +0xd / +0x17），`mem.heap`、`vfs`（一个临时目录里的赛事历史文件内容不同，长度相同），31 个步骤 |
| 不拼接（工作区，含 W1-DS 未提交的改动） | 同上，差异少了 | 43：堆 41 字节（21 块的 +0x5 / +0xb），`mem.heap`、`vfs` 同一个文件 |

- 帧：39 步进入时，`0043bb30` 自己的帧（B 到 E）与原版逐字节相同；压栈区只有 3 处不同（`0099b730` 的按值文件名尾部 2 字节，两次 `009750a0` 的按值文件类型尾部 1 字节），都是原版不写、留着旧值的字节，被调函数不读（post 相同）。
- ecx：只有 `008ef950` 和 `00994f90` 两步不同，前者是静态函数，后者是 cdecl，原版那里的 ecx 是前面代码留下的值，被调函数都不读。
- 耗时约 13 秒，峰值 RSS 1.03–1.13 GB。

**反向对照。** 在 scratchpad 副本里改 D 路的开放行 `004364a0`（重置各管理器）：把 GAME+0x58 的写入值 1 改成 2。整体检查报 5 处差异：从 `0043c171/009750a0#1` 的 pre 起，.data `0x00d4a758` 不同，到拼接的 `007b0e80` 的 pre 为止都带着。终点本身是 0：拼接把 post 的整个状态装进来，覆盖了这个字节。所以步骤级的计数是必要的，只比终点会漏掉。未改动的副本 0 差异。

**覆盖认定（`tools/game-oracle/w1n_cover.py --whole FILE`）。** 整体检查 0 差异时，步骤外的运行由伪步骤 `0043bb30/whole#1` 认定，条件是整次运行在步骤外以我们的移植调用过这个地址；只有测试侧函数调用记 `stand-in`，都没有记 `not-called`；整体检查不是 0 记 `whole-not-0`。拼接的步骤不影响这一条：它们里面的函数由各自的步骤认定（`step-not-0`），步骤之间的代码确实运行了。不带 `--whole` 时输出不变（与提交的 `w1n-cover.tsv` 逐字节相同，移植端数据用本棒在 HEAD `32449f1` 上重跑的 `ports-222-n1.json`）。

- 认定：1,110 → 1,188（+78）。整体检查换成反向对照的结果（5 处差异）时回到 1,110。
- 账本在 scratchpad 里重建（`build_w1_ledger.py --cover`）：1,557/1,693 → 1,619/1,693（95.6%）。D 路 121/184。`0043bb30` 本身记 step-verified。
- 账本里仍为 open 的 74 行（D 路 63 行）按原因分：42 行在原版的步骤外运行，但我们的移植在步骤外没有经运行时调用它们（`not-called 0043bb30/whole#1`，其中 14 行也落在非 0 步）：移植里直接写成 JS（文本、日期、随机数、文件名、编译器的数组构造和析构迭代器、CRT），或者只在 J1 / J2 的非 0 步里经运行时调用。21 行只差非 0 步（`step-not-0`，J1 / J2 和 tcr 步）。10 行在 ok 步里没有被经运行时调用（`not-called`，其中 1 行也落在非 0 步）。`009740b0`（free）在步骤外只由测试侧替身调用（`stand-in`）。

**未做。**

- 只做了存档 222。其他存档有分步快照的，可以用同一工具 `--save` 跑。
- 去掉拼接要等 W1-DS（J1 的死栈残留）。不拼接时剩下的差异见上表。
- 走不到的路径（报错、网络、注册表键）没有移植，遇到时报 Unported。
- `0043bb30` 没有逐函数用例，也没有做抽样变异；它的验证就是整体检查和 39 步的逐步对照。
- 工作区里 W1-DS 的 `game-db-link.js` 文本帧适配（`0097cbb0`）在入口无条件读 STRING 的节点：节点为 0 且文本为空时会越界。原版这时不读节点（`0097b4b0` 在长度为 0 时直接返回）。本棒中途遇到过一次，是因为当时 `00996260` 没有照 SKIP 处理；照 SKIP 处理后这条路径走不到，但这个适配本身仍需要修。

**腿测试（222，一次一个文件，经 heavy.sh）。** 用预加载的计数器 `tools/game-oracle/w1x2_hits.js` 统计改过的端口被调用的次数，并检查每次调用时参数槽里是否就是传入的参数：

| 文件 | 结果 | 走到的已改端口（调用次数） |
|---|---|---|
| `game-dbm1.test.js` | 8 / 8 | `0076f1f0` 95、`0078b9c0` 22、`00787710` 28、`0079b900` 15、`0071baa0` 3、`0071a800` 1578、`0071b990` 4 |
| `game-dbm2.test.js` | 34 / 34 | `0078a000` 3513、`00652c30` 5 |
| `game-dbj3.test.js` | 17 / 17 | `007f4310` 7、`007f6490` 6、`008ba260` 14、`008b9bb0` 7 |
| `game-dbj2.test.js` | 27 / 27 | 同上四个（4 / 4 / 8 / 4），`006c8ee0` 90、`0088cf20` 12 |
| `game-dbx1.test.js` | 1 / 1 | （没有走到） |
| `game-dbl.test.js` | 9 过 4 败 | `004f00a0` 19、`0040cb30` 31、`006b1410` 6 |

18 个改过的端口在 222 的记录里都走到了，每次调用参数槽都和参数相同（调用者都压了栈），所以 222 上结果不变，这次修正只影响不压栈的调用者。`game-dbl.test.js` 的 4 项失败（prm、award、tactics、tcr 四步，都是 `reads 0x31028172`）与本路无关：把本路改的 5 个端口文件换回 HEAD，其余用同一工作区，结果是同样的 4 项、同样的原因。它来自工作区里其他分路未提交的改动，交协调者核对。


**协调者复核补记（41）。** 在 HEAD `c81fb27`（含 W1-DS）加本路文件上复核：带拼接的测试通过；植入 `game-load-body.js` 写 GAME+0x17a 的 5 改 6，整次比对报出（82 处，原 74 处）。不拼接仍有 74 处：J2 load 步在整次运行里前状态完全一致，后状态差 41 字节（21 块的 +0x5/+0xb，原版是文本字符，我们是别的值）和一个临时文件。说明 J2 load 读到了步骤入口以下、更早的步骤留下的死栈，快照里是原版的残留、整次运行里是我们的；这是死栈建模的下一棒（W1-DS2），不是本路的问题。HEAD+X2+N1 全量 10,750 项 0 失败。

## 43. W1-X3：参数槽补丁、空文本帧和运行器清理

**J4 参数槽（`game-rules-files.js`）。** 40 节为这个文件准备的补丁写于 W1-DS 提交之前。本路逐处对照 40 节的约定，再按当前文件应用：

- 改为取 JS 参数：
  - `007aa150`：流 s 和第二个参数 w。原版此后把 E+4 当作字节局部变量（读入版本字节），这一处仍写槽，照旧；
  - `discSetup` 模板（`008a9b20`、`00880070`、`0089cd10`）和 `00889fe0`：rules；下标按字节取 `& 0xff`；
  - `0089d180`、`0088d410`：签名补上 (i, rules)。后者的下标字节取 `i & 0xff`；
  - `007c17c0`、`00817910`（3 处）、`00817840`、`0081eef0`（3 处）：流；
  - `007d1ca0`：src、flag；
  - `007db300`：比较函数 fn。反汇编里，fn 在每次调用时从 `[esp+0x20]`（即 E+8）取，函数内不写这个槽。
- 每一处都先确认函数里没有写这个参数槽，再改。
- `007db300` 的键槽（40 节 (d)）照 `game-stream.js` 的 `entry` 处理，本文件里的副本叫 `keyFrame`：
  - 调用者已在 E+4、E+8 压了 key 和 fn 时，就用这个帧；
  - 否则在入口下面另起一帧，写入两个参数，整个函数以新帧为入口 esp。比较函数拿到的是新帧里键槽的地址。
  - 调用者的局部变量不会被写到。现有的唯一调用者（比较函数为 `0071d170` 的那一处）用 `at`，走第一种情况，行为不变。

**`0097cbb0` 文本帧（`game-db-link.js`）。** 原版的执行路径：

- `0097cbb0` 只在非 "-" 路径上读 `[s+4]`；
- 它调用的 `0097b4b0` 在长度为 0 时保存 esi、edi 后就返回，不读节点的长度、容量、缓冲区，也不读池。

适配原先在入口无条件取节点状态（`nodeState`），节点为 0 时会越界。现在改为：

- 只在“不是 "-" 且文本非空”时取节点状态；
- `setTextAt` 遇到空文本时，只写 `0097b4b0` 的两个保存槽（入口 -0x1c = s，-0x20 = edi），不再进入 `textCallAt`。

帧的内容与改前相同，改前这条路径写的也是这两个槽。`0097b4b0` 自己的适配也是先取节点状态，长度为 0 时同样多读。它不在本路范围内，留作待办。

**运行器。** `tools/game-oracle/w1s_steps.js` 原先给 `0097f010` 套了一层 keepStack 包装，它只替换 `R.alloca`。W1-DS 之后，`0097f010` 的适配（`textRead`）按入口 esp 的固定偏移放缓冲区，不再调用 `R.alloca`，这层包装没有作用，本路删去。

**测试**（经 heavy.sh 逐个文件运行）：

| 文件 | 结果 | 峰值内存 |
|---|---|---|
| `game-argslot.test.js` | 9/9 | 59 MB |
| `game-textframe.test.js`（新） | 2/2 | 55 MB |
| `game-dbj4.test.js` | 69/69 | 1.59 GB |
| `game-dbj2.test.js` | 27/27 | 1.39 GB |
| `game-steps-multi.test.js` | 6/6 | 2.94 GB |

- `game-argslot.test.js` 新增 3 项：`0088d410`、`0089d180`、`007db300`。`007db300` 那项还检查：不压栈的调用者，入口之上的字保持原样。
- `game-textframe.test.js` 把文本效果换成桩，经 `m.read` 记录适配读过的地址。空文本和 "-" 各一项：节点为 0 时，只读文本和 s+4，帧的各槽与原版一致。

**反向对照**（scratchpad 副本里做）：

- `0088d410` 的 rules 改回从 E+8 重读，argslot 的对应项失败；
- `007db300` 改回 `E = R.sp`（不另起帧），对应项失败，入口之上的字被改写；
- `game-db-link.js` 换回改前版本，textframe 两项都失败，报 `memory access out of range: 0xd4bd1c`，即读池表。

## 44. W1-N2：剩余行的认定（内联、未执行、缺口）

**问题。** W1-N0/N1 之后账本 1,630/1,693，剩 63 行（D 55、H 3、K 3、`+` 2）。覆盖规则（38、41 节）要求每次运行都在 0 差异的步骤或整次读档里，而且我们的移植经运行时调用了它。多数剩余行不满足后一半：调用它的移植直接用 JS 做了它的工作（直接调 JS 函数，或把效果写在调用者里）。

**逐次运行的调用者（`tools/game-oracle/w1n_inline_calls.py`，Unicorn，存档 222）。** 与 `w1n_calls.py` 同样的步骤切点；在每个目标函数入口读 [esp] 的返回地址，归到所在函数（`where.py`）。由跳转进入的（thunk、尾调用）记到返回地址所在的函数，即实际的调用者。自检：每个目标的调用记录次数与逐步计数一致（63/63）。耗时 527 秒。

**逐次认定（`tools/game-oracle/w1n_inline.py`）。** 对每次运行重复 `w1n_cover.py` 的判断：covered（外层某步为 0 且经运行时调用了移植）、inline（没被调用：调用者的移植做了它的工作）、port-not-0（移植被调用了，但该步不是 0）、stand-in（只有测试侧函数）。未覆盖运行的调用者按步骤归到最近的、账本里已认定的调用者：已认定的直接算；本身是开放行的，换成它在同一步里的调用者，递归；该步里它自己已被覆盖的，不再需要别的。输入必须给出与已提交 `w1n-cover.tsv` 相同的认定（不同时报警）。

**结果（`tools/game-oracle/w1n-inline.tsv`，手写，`--check` 校验）：**

- 内联（52 行）：D 45、H 3、K 3、`+` 1（`009797b0`）。每行列出调用者（已认定的移植地址）和 JS 位置。逐个对照了反汇编：
  - 文件夹一组（`00980200` 的列表、`009800e0`、`00981eb0`、`00980720`、`00980740`）：文件名、文件类型、日期、宽窄字符转换、查找、删除和改名。与原版一致，包括 `00980a70` 从 wcslen 处（即结尾的 0）开始往回找分隔符、`009868b0` 查找失败时照样展宽栈上旧值。
  - 日期（`00995770`、`00995c20`）：闰年、月天数、按日月年设日期、加天数。
  - 随机数（`00982980`）：set_seeds、mt_seed、mt_twist。
  - 内存流（`00981f20`、`0097f3d0`）、属性表（`009800e0`、`00992c00`、`00992c40`）、字符串堆（`009c60e0`、`009c6410`，`src/core/string-alloc.js`）、文本展宽（`0097b4b0`）。
  - CRT 的 realloc / free / tolower 跳转、编译器的数组构造和析构迭代器及其 SEH 序言、尾声、展开函数、`__chkstk`、atexit 一组（`_atexit`、`__onexit`、`__dllonexit`）。
- 由 thunk 进入的四处：`00429b40`（jmp `005abab0`）、`00428120`（尾跳 `007ce5c0`）、`00992c40`（尾跳 `00985840`）、`00981660` / `009817b0`（改写参数槽后跳 `00981600`）。运行记录给出的是 thunk 的调用者，表里把 thunk 端口也列为调用者，它们也已认定。
- 照原版没有做、但只影响死栈的：SEH 帧、`and esp, -8` 的对齐帧、迭代器和 thunk 对自己参数槽的改写（返回后弹出）。内存流的 malloc / realloc 在失败时经新处理器 `00973fe0` 重试，没有建模，222 上走不到。
- 与原版返回值不同、但调用者不用的：`game-util.js` 的 atexit 返回 0；原版在 Unicorn 里因 `__dllonexit` 的替身返回 0 而得到 -1。四个调用点都是 `add esp, 4`，不读返回值。
- 未执行（0 行）：账本每一行都来自 222 的读档，没有这一类。
- 缺口（11 行）：
  - 10 行的移植在 J2 的两步（`0043c385/007b0e80#1`、`007b115d/007b0730#1`）里经运行时被调用，但这两步还不是 0（死栈，W1-DS2 在做）：`00401230`、`006dcc10`、`00758100`、`0079e100`、`007b0af0`、`009740b0`、`009741e0`、`0097f940`、`009824d0`、`009c9640`。其余运行都已覆盖。W1-DS2 把这两步做到 0 后重跑 `w1n_ports.js` 和 `w1n_cover.py`，除 `009740b0` 外都会直接变成 covered；`009740b0` 另有 2,370 次运行由已认定的调用者内联（R.free），届时把它在表里改成 inlined 即可（调用者已列出）。
  - `00996260`（局域网广播）：原版在 Unicorn 里也不运行函数体（`gamevm.py` SKIP：返回 0，弹出一个参数），移植照做；真实函数没有移植。

**小修。** `009740b0`（operator delete）在整次读档里原来只经测试侧替身调用（`src/test/game-db-standins.js`）。现在替身表里放的就是 `game-load.js` 的移植函数对象本身，`w1n_ports.js` 认作我们的移植。HEAD 加这一个文件重跑：移植端 157 步，ok 153，与 HEAD 相同；整次读档（拼接 J2）0 差异，`test_outside` 由 `[009740b0]` 变为空。覆盖认定的结论不变，只是 `009740b0` 的原因少了 stand-in。`game-dbk.test.js` 38/38、`game-db.test.js` 148/148。

**账本规则（`build_w1_ledger.py`，与 W1-N0 的规则分开）。** 表中 class 为 inlined 的行，若低于 step-verified，且列出的每个调用者都是账本行、在本规则运行之前已认定（来自各路账本或 W1-N0 覆盖，不能来自本规则，所以不会链式认定），则升为 step-verified，source 记 `inlined in <callers> (W1-N2)`。调用者不在账本或未认定时，该行保持开放并报警。fn-verified 不会被替换。新增 open_reason 列：表里有的行写类别和说明，否则写 W1-N0 的原因。`w1_progress.py --list` 显示这一列。

**反向对照（scratchpad 里做）：**

1. 把覆盖表里 `00980200` 改为 open：它自己和以它为调用者的 11 行掉回开放（52 → 41 行升级），并逐行报出原因；其余不变。
2. 把 `0097f590` 的调用者改成不存在的 `00980201`，把 `00986450` 的调用者改成开放行 `009817b0`：两行都保持开放并报警。`--check` 报 4 处：缺少真正的调用者 `00980200`，所列调用者未认定。
3. 把缺口行 `0097f940` 标成 inlined：`--check` 报出它的运行里有 port-not-0。

**账本（scratchpad 重建）。** 1,630/1,693 → 1,682/1,693（99.4%，KB 99.7%）。D 174/184，H、K 全部完成，`+` 5/6。剩下的 11 行见上面的缺口。

**未做。**

- 只做了存档 222。
- 已提交的 `w1n-cover.tsv` 由协调者用 HEAD 加 `game-db-standins.js` 重新生成（输入 `copy/game-oracle/w1n/ports-222-n2.json`、`whole-222-n2.json`）；结论不变，只有 `009740b0` 的原因变。
- J2 两步做到 0 之后的重跑和 `009740b0` 的改类，见上。


**协调者复核补记（44）。** 抽查 `005d2f30`：反汇编与 `game-util.js` 的 `clear` 逐条一致（指针为 0 跳过；标志字节为真才逐个经 vf +0x28 析构并清零；16 位有符号计数）。在 HEAD 加本路文件的隔离副本上，用本路的端口运行和整次运行重算覆盖表（只有 `009740b0` 的原因少了 stand-in），重建账本 1682/1693（99.4%，按代码量 99.7%）。自做反向对照：覆盖表里把 `0043a280` 改为未认定，以它为调用方的 `00a3ff4c` 随之保持未认定并给出警告。`game-db`、`game-dbk`、整次读档 187/187，全量 10,755 项 0 失败。“内联”是单列的认定方式（来源注明 W1-N2 和调用方），不与逐函数验证混记。

## 42. W1-DS2：整次读档的最后一个拼接

**问题。** 41 节的整次读档在不拼接 J2 的规则组读取（`0043c385/007b0e80#1`）时差 74 处：这一步的前状态完全相同，后状态差 41 个堆字节（21 块的 +0x5 / +0xb）和一个临时文件。步骤测试从快照起跑，入口以下的死栈是原版的残留；整次运行里是我们自己的残留。本棒找出原版这些字节由谁写、我们为什么不同，补上帧，去掉拼接。

**工具（`tools/game-oracle/w1ds2_*`，只在终端输出地址和计数，不写存档数据）。**

- `w1ds2_deep.js`：跑整次读档（`game-load-whole.js` 新加的 `onCheck` 钩子），在每一步的 pre / post 比较 R.sp 以下的死栈，报差异字节数和范围；`--at KEY` 之后可以：`--watch FN --off lo:hi` 打印某端口每次入口的栈字节（`--who` 带最后写它的端口链，`--who-from KEY` 从更早的步骤开始记，`--cd-only` 只列 0xcd 字节并按写者分组）、`--seq FNS` 按顺序列出端口入口和 esp、`--fwrite` 列出每次 fwrite 的缓冲区和端口链、`--files` 列出覆盖层文件的不同偏移。
- `w1ds2_seq.py`：原版一侧的 `--seq`：在 Unicorn 里从某步的 pre 重跑，按顺序列出所列函数的入口、esp 和返回地址。
- `w1ds2_heapw.py`：在 Unicorn 里从某步的 pre 重跑，列出写某个地址的每条指令、esp、寄存器和栈顶若干字。
- 37 节的 `w1ds_origin.py`（原版 `00806a10` 每次入口的字节和最后写者）照旧使用。

**根因一：同一个地址注册了两份端口。** 用 `w1ds_origin.py` 和 `w1ds2_deep.js --watch 00806a10` 逐次对照，532 次入口里有 40 次 -0x18 那个字不同：原版是 `005024d0` 入口压的 edi（数组，`00d539bc` 一类），我们是 `009773e0` 调 `00975bd0` 的返回地址 `00977439`。两边端口入口的顺序和 esp 完全相同（`--seq` 对 `00806a10`、`005024d0`、`008069c0`、`009773e0`、`00450d90` 的 5,850 次入口逐条相同），可最后写者不同：整次运行注册时（`w1s_steps.js` 的 regAll），`game-db-managers.js` 在 J4 之后注册，它的 `005024d0`（`dropSlot` 模板，同时用于 `006d0ea0`、`0066ba00`）覆盖了 J4 那份按 W1-DS 写了 esi / edi 的端口。J2 的步骤测试用 J4 的链接，所以看不出来。三个函数的反汇编开头都是 `push esi; push edi`，现在 `dropSlot` 按寄存器影子写这两格（未知不写）。改后 `00806a10` 的 532 次入口与原版逐字节相同，差异从 74 处降到 34 处。

`src/game` 里定义不同的重复地址一共 6 个（`0071d170`、`00a400a6`、`00a40114`、`005024d0`、`00977690`、`0066b810`）；除 `005024d0` 外，两份都没有死栈帧，不影响这里。

**根因二：`0085ec50` 第二次调 `00820ae0` 没有影子。** 剩 1 个堆字节：`007a61e0` 打包字的最高字节（原版 0x33，我们 0）。`w1ds2_heapw.py` 指出原版的值来自 `007a61e0` 读到的死栈，即 `00820ae0` 入口保存的 esi（新对象指针）。W1-DS 只给了 `0085ec50` 的第一次调用 `withRegs`；第二次调用在同一 esp，原版同样保存 esi。现在第二次也给 esi、edi。堆差异变为 0，剩临时文件。

**根因三：读 .cm4 时打开文件的帧。** 临时文件是 `007c3660`（规则组，按一条空白记录量记录长度）写出的。它把栈上记录里从没写过的字段原样写进文件，原版这些字节是 0。我们的先是 0xcd：`009891b0`（`game-files.js`）用 `R.alloca(0x810)` 填了 0xcd。去掉填充后，差异变成 6 个字节，内容是文件路径的字符：我们的 `009891b0` 在 `0099b730`（解包 .cm4，`game-cm4.js`）下面的 esp 和原版不同（原版 307fea80 / 307fe5c0，我们 307feae0 / 307fe634），把路径写到了 `007c3660` 记录所在的地方。原因是 `game-cm4.js` 的四个函数和流的两个打开函数都用 `R.alloca` 放局部变量，帧的大小和位置与原版不同，打开文件时也不按原版的 esp 调用。

按反汇编补的帧：

| 函数 | 帧 |
|---|---|
| `009891b0`（`game-files.js`） | 路径对象 L 在入口 E - 0x810，不填充；`0097fc00` 的压栈（类型、名字）和返回 `009891cc`；`009890e0` 的压栈（路径）和返回 `009891d6`；保存调用者的 esi（影子），压模式、路径，fopen 的返回 `009891f6`。路径超过 0x800 个单元时的释放不写帧 |
| `009748e0` / `009750a0`（`game-stream.js`，`openFile`） | SEH（状态 E-4 = 0，处理函数 `00a87ff8`，E-0xc 为原 fs:[0]，TEB 已映射时才写，不挂链）；保存 ebx、ebp、esi、edi；`009891b0` 在 E-0x30 进入，压目录、名字、按值文件类型的地址、模式串，返回 `0097495f` / `0097497e` 和 `0097510a` / `00975129`；ebp = 目录、edi = 名字、esi = 流、bl = 共享模式时 1。`009750a0` 没有 BOM 时重开：fclose 的参数留在 E-0x20（返回 `009752e8`），`009891b0` 在 E-0x34（返回 `00975301`） |
| `0099b730`（`unpack`） | SEH（`00a8c3c1`）、0x440 局部、保存 ebx、esi；流对象在 E-0x448；按值文件类型在 E-0x470；`009750a0` 在 E-0x47c（压 0、0、3、类型、名字、来源目录，返回 `0099b7c8`）；目录副本按值在 E-0x460，`00980170` 和 `0099b4f0` 在 E-0x468；各次关闭、释放缓冲区按原版的 esp 和返回地址 |
| `0099b4f0`（`entries`） | SEH（`00a8c379`）、0x494 局部、保存 ebx、ebp、esi、edi；X = E-0x4b0；类型字节 X+0x13、文件类型 X+0x14、魔数 X+0x24、名字 X+0x28、文件流 X+0x68；`009748e0` 在 X-0x24（压 4、0、按值类型 X-0x18、名字、目录）；其余调用都在原版的 esp，ebp = 缓冲对象、esi = 源流、edi = `00ab534c`（第一次读之后）、bl = 2 |
| `0099b450`（`copyRun`） | 保存 edi、ebp；计数读进源流参数槽（入口 +4，调用者已压栈；没压时用 `entry` 另起一帧）；之后保存 ebx、esi；每段的读、写在 E-0x1c（返回 `0099b49b` / `0099b4aa`） |
| `0099b350`（`buffer`） / `009b06d0`（`memoryMb`） | 物理、虚拟内存的两个字在 E-8 / E-4；`009b06d0` 在 E-0x20，状态块在它的 E-0x20，GlobalMemoryStatus 在它的 E-0x30；分配在 E-0x1c（返回 `0099b3a5`） |

这些只写入口 esp 以下，不改堆上的效果。W1-D 的逐调用测试（`game-w1d.test.js`）43 / 43 通过。

**结果。** 不拼接，存档 222 整次读档 0 差异：39 / 39 步认出，每步 pre、post 都相同，终点 0，两次调用 al = 1、0。约 15 秒，峰值 RSS 约 1.05 GB。`game-load-whole.test.js` 的 `SPLICE` 改为空。



**协调者复核补记（42）。** 在 HEAD 加本路文件的隔离副本上：整次读档不拼接，0 差异，39/39 步，约 15 s，RSS 约 1.09 GB。自做两处植入：去掉 `0085ec50` 第二次调用的寄存器影子，报 33 处；`dropSlot` 只写 esi、不写 edi，报 72 处。J2、J4、M2、w1d、多存档共 179/179；全量 10,755 项 0 失败。J2 的 load 和 body 两步（`0043c385/007b0e80#1`、`007b115d/007b0730#1`）随本次提交加入 222 基线。

## 45. W1-Z1：其他存档上的比赛规则（J2、J4）

**目标。** 多存档测试里 J2、J4 的 KNOWN 项：竞赛文件 `007aa150`（c01/c02/c03/c06/c24/c31）在 2003-240、2004-005、2007-205、2023-017 上停在未移植函数；经由它们，J2 的 load 和 body（`0043c385/007b0e80#1`、`007b115d/007b0730#1`）也停下；2007-205 的第 5 组设置 `007b07f2/007a6990#5` 停在 `00891240`。

**新移植**（都不在 222 的读档集合里，所以不成为账本行）：

- `game-rules-files.js`：
  - `007bff20`（`007c17c0` 的 0x34 字节记录：引用 + 两对 u16/日期 + 两次 `007bf190`）、`007bf190`；保存寄存器槽和返回地址按原版写。
  - 设置记录构造函数：类型 1、6–10、12、13（`007e3de0` 派生），类型 52、55（`008115b0` 派生）。
  - 这些记录的 vf2：`008b70b0`、`008b7150`、`008b7200`、`008b6db0`、`008b6eb0`、`008b7330`、`008b6fd0`，以及 `00818c30`、`00818b70`、`0080eb40`，用共享的 `readRun`（按偏移依次读，第一次失败返回 0）。`readRun` 在入口写调用者的 esi、edi 槽（寄存器影子已知时）。
  - `008b97d0`、`008b99d0`（杯赛命运动作，带版本门 7 和 4）。
  - `008125c0`、`00812640`（16 字节记录数组的追加和扩容）。
  - `005ea110`、`007b4790`（RESULT 构造和读取）、`007b04b0`、`007afeb0`（链表追加和节点）。
  - `00890690`、`00892690`（一个国家的纪律和赛程规则设置）。
  - `0080fd10` 调用读取函数时给出寄存器影子 esi = 循环计数、edi = this、ebx = 流。原版把读取函数入口保存的 esi 槽高半字当作记录第二个字的高半字；之前那里是别处留下的 0x076c，2004-005 上差 32 字节。
- `game-rules-groups.js`：`00891240`（手写：8 个赛事，再按版本 5 和等级加 0–2 个；第一个槽在压入 ebx、esi 之前分配，栈位置不同），以及它的 10 个构造函数（`w1j2_xlate.py` 草稿，已对照反汇编抽查 `00890b30`）。

**结果**（`w1s_steps.js --only 007aa150,007b0e80,007b0730,007a6990`）：

| 存档 | J2 load / body | 竞赛文件 | 第 5 组设置 |
|---|---|---|---|
| 2003-240 | 0 | c02、c06：0 | — |
| 2004-005 | 0 | c02、c06：0 | — |
| 2007-205 | 3 字节差异 | c01、c02、c03、c06、c24：0 | 3 字节差异 |
| 2023-017 | 0 | c01、c02、c03、c06、c31：0 | — |

**剩下的 3 字节（2007-205）。** 第 5 组设置新加的赛程组记录（`007d6d40` 在栈上构造、`007d6840` 按值复制），+5..+7 三字节是栈残留：

- 原版这里是调用者的 ebx。`007b0730` 把 `new` 出来的竞赛管理器指针放在 ebx，一路不变传到 `00401050`，后者入口压入 ebx。
- 位置：组的 vf +4（`0074ff40`）→ `007e5dc0` → `00401050`，就在 `00891240` 的入口 esp − 0x3c。
- 用 `w1ds_origin.py --save livepool --pre 139` 确认：从 pre 记录重跑时，寄存器未知（为 0），那三字节也是 0。
- 我们这边 `0074ff40`、`007e5dc0`（`game-db-small.js`）和 `00401050`（`game-db-pool.js`）不建栈帧，那里留下的是 `007bb480` 压入的赛事 id。
- 从 `007a6990` 开始的单步，本来就没有寄存器可用。load 和 body 两步要做到 0，需要给这三个函数建帧（由其他分路负责），再从 `007b0730` 把 ebx 传下去。

三步都以 `ZRES` 记入 KNOWN。

**测试**（各自经 `heavy.sh` 单独运行）：`game-dbj4.test.js` 69/69（1.60 GB），`game-dbj2.test.js` 27/27（1.42 GB），`game-load-whole.test.js` 1/1（1.10 GB），`game-steps-multi.test.js` 6/6（改 KNOWN 后，2.94 GB）。

**反向对照**（在隔离副本里植入，用 `w1s_steps.js --src` 跑）：

- `007bff20` 第二次 `007bf190` 读到 +0x1c（应为 +0x28）：2023-017 的 c01/c02/c03/c06/c31 分别报 1243、541、9、242、22 处差异。
- `00890690` 的列表长度 10 改为 9：2007-205 的 c24 报 2 处差异。

## 46. W1-Z2：其他存档的转会、新闻、再生和奖项读档

**目标。** 存档 222 以外的四个存档（2003-240、2004-005、2007-205、2023-017）上，L 的转会步（`0043c449/006d5600#1`）、NEWS::load（`0043c416/0064f630#1`）、REGENERATION_MANAGER::load（`0043c5de/0066d250#1`）、AWARD_MANAGER::load（`0043c76d/005d5550#1`）停在未移植的函数上。这些函数都不在 222 的读档里，所以不是账本行。

**做法。** 先用 `w1n_calls.py` 记下每个存档每步进入的函数，与已注册的端口对比，列出缺的函数；再逐个按反汇编移植。直线式的读取函数和新闻项构造函数（只有按版本的分支、失败即返回）用一个从反汇编机械翻译的脚本生成（scratchpad 里，不入库），翻译结果先和三个手写移植对照一致后才用。含循环、按类型分派、读局部字节等的函数手写。

**移植（全部经反汇编核对入口 esp、参数槽和版本门）：**

- `game-db-managers.js`：
  - `006c31b0`、`006c5a80`：转会列表的节点构造和追加（计数为 0 时分配首节点）。
  - `004022a0`、`0041ae60`、`0041b020`、`004020f0`、`004035d0`、`005d4ae0`、`00404ca0`：奖项管理器的条目、构造和读取。
- `game-db-small-mgrs.js`：
  - `0065e490`：退休考虑项的读取（版本 2 前 u16 +0x1c 取默认，版本 4 前 u32 +0x20 = -1）。
  - 新闻：三个存档出现、222 没有的新闻类型的构造函数（`itemCtor`）和读取函数，以及它们用到的子对象读取、人员/俱乐部列表、字节和字列表的追加（`004bca40`、`00478be0`、`004c72b0`）、按类型取引用的 `00782de0`、带四个列表的 `0055dcc0`、`00549530`（奖项人员列表）、`00573e30`、`005845b0`、`0074b2b0`、`00553ab0` 等。机械翻译的部分在源文件里单独成段并注明。

**结果（`tools/game-oracle/w1s_steps.js`，只跑这四个步骤的被调者）：**

| 存档 | 转会 | 新闻 | 再生 | 奖项 |
|---|---|---|---|---|
| 2003-240 | 0 | 停在 `00552a10` | 0（原本就是） | 0（原本就是） |
| 2004-005 | 0 | 0 | 0 | 0 |
| 2007-205 | 0 | 0 | 0 | 0 |
| 2023-017 | 0 | 0 | 0 | 0 |

`game-steps-multi.test.js` 的 KNOWN 里相应各行删除，2003-240 的新闻改为停在 `00552a10`。

**未做。** 2003-240 的新闻还缺 7 个函数（按调用记录）：`00476670`、`005240e0`、`005525e0`、`00552a10`、`005761d0`、`006211c0`、`00774c10`。它们都有循环或读局部字节，需要手写。

**反向对照（scratchpad 副本）。** `006c5a80` 的计数加 2 而不是加 1：四个存档的转会步都报 `.data 0x00d539cc` 处的差异。`00782de0` 先写的 -1 改成 -2：2023-017 的新闻步仍是 0。这个值在读到引用后总会被覆盖，该存档没有走到保留 -1 的分支，所以这一处植入在现有数据上看不到。

**测试（经 heavy.sh，一次一个文件）。** `game-dbl.test.js` 13/13（1.16 GB），`game-dbm1.test.js` 8/8（1.07 GB），`game-load-whole.test.js` 1/1（1.13 GB），`game-steps-multi.test.js` 2/6（2.84 GB）。多存档测试的 4 处失败都是“KNOWN entries that now pass”，涉及的都是 J2/J4 的条目（W1-Z1 的规则文件使它们通过了），没有新差异，也不涉及本路的 L/M1 条目。


## 47. W1-Z3：其他存档的数据库各步和 009740b0 的认定

**移植（都不在存档 222 的读档里运行，所以不是账本行）：**

- F 路 CLUB 读（`game-db-club.js`）：`00796050`，工厂类型 4（PLAYER_FIRST_OPTION_INFO）的 vf1。读 +4、+8、+0xc 三个 u32，再经 +0x10 处日期的 vf +0x10 读日期。
- E 路连接（`game-db-main.js`）：`007960a0`，工厂类型 4 和 7 共用的 vf2。对 +0xc 调 `00731750`，返回 1，与 `00796320` 同形。
- H 路人员读（`game-db-people.js`）：
  - 两个过滤列表（0x18）：`0044ac30` / `0044ac90`（训练）、`0044ab90` / `0044abf0`（名人堂）。与已有的 TEAM / NEWS 列表同形，只少了标签后的字段。
  - 国家过滤：`004410f0`（工厂，0x28）、`006e02d0`（构造）、`006e0310`（vf17，造规则）。
  - 国家过滤规则：`006e06f0`、`006e0a70`、`006e0a00`、`006e08b0`（构造），`006e07e0` / `006e03c0`（读）。
  - 步长数组插入：`009a8820`。
  - 媒体决定：`004b4510`（构造）、`00781bb0`（读）、`007706c0`（20 格环形数组的追加）。
- D2 比赛日（`game-load.js`）：`007b2580`，FIXTURE vf3。new 100 字节，经 `007b24f0` 构造，再用 rep movsd 把 25 个双字整体拷过去。

**照原版的细节：**

- `006e03c0` 先读计数（放在帧里唯一的局部），循环“计数 + 1”次（dec 后 jns）。每次读两个 u32，都读进流参数的槽位，各插到数组下标 0。读的结果都不检查。
- `007706c0` 的下标按有符号字节算：满 20 时起点前移，到 20 回绕，计数回到 19。

**只移植了实际走到的路径（其余抛 Unported，没有存档走到）：**

- `006e0310` 的 'cnfr' 规则（`006e0020`）。
- `006e0a00` 传入列表的情况；规则读档时传 0。
- `006e08b0` 在 +8 数组非空时的情况；构造时这个数组刚清空，总是空的。

**结果（`w1s_steps.js`）：**

- 2004-005：F 的 CLUB 读、E 的连接、H 的人员读、整个 DATABASE 步都为 0。
- 2023-017：H 的人员读、整个 DATABASE 步为 0。
- 2007-205：D2 比赛日步越过 `007b2580` 后，停在 `0061c430` 对当天比赛的处理（`fixtures to handle`）。
  - 按 `w1n_calls.py --save` 的调用记录，这一步在原版里调用 256 个函数，其中约 147 个没有移植：比赛日、俱乐部和球员状态，加上 `matchDaySetUp` 的后半段。
  - 这超出本路范围，KNOWN 里改为这个新停点。
  - 所以 `007b2580` 只运行过，还没有经过 0 差异步的比较。

**反向对照：** 在 scratchpad 的副本里植入两处错误，`w1s_steps.js --src` 都报出差异：

- `00796050` 的第三个 u32 读到 +8：2004-005 的 CLUB 读和 DATABASE 步各报 6 / 7 处差异。
- `009a8820` 存入 v+1：2023-017 的人员读和 DATABASE 步各报 90 处差异。

**009740b0（operator delete）。** `--check` 报出的 `port-not-0: 3` 来自它的默认输入：`ports-222-n2.json` 和 `whole-222-n2.json`，都在 W1-DS2 之前生成，那时 J2 的两步还不是 0。改用 W1-DS2 之后的端口运行和整次运行（HEAD 加本路文件，无拼接）后：

- 逐次判定为 covered 43,114、inline 2,360，没有 port-not-0。
- inline 的直接调用者：
  - `00657780`：2,326 次，在 `0043c80a/006578a0#1`；
  - `0097f700`、`009865c0`、`00986630`：其中 7 次在 `.cm4` 解包步 `0043bf63/0099b730#1`；
  - `009866a0`、`009868b0`：分别归到已认定的 `00980720`、`00980200`。
- 逐个对照了反汇编，这些调用者都是 `call 009740b0`，移植里写成 R.free：
  - `game-load.js` 的 `resetPeople` 和 `dropOwned`；
  - `game-files.js` 的 `folderFree` 和 `narrowed`；
  - `game-folders.js` 的 `removeW` 和 `findFirstW`。
- `.cm4` 解包 `0099b730` 自己释放缓冲时直接调用导入表（`0099b81d call [00ab51dc]`），不经过 `009740b0`。所以 `game-cm4.js` 不改：改成经运行时调用 `009740b0`，就会多出一次原版没有的调用。
- 处理：`w1n-inline.tsv` 这一行改为 inlined，并写明 JS 位置。在 scratchpad 工作树（HEAD 加本路文件）里按 `w1n_ports.js` → `w1n_cover.py --whole` → `w1n_inline.py --check`（用新输入）→ `build_w1_ledger.py` 重跑：
  - 账本 1691 → 1692/1693，`009740b0` 记为 step-verified（inlined in …，W1-N2 规则）；
  - `--check` 只剩已知的 `00a3ff52` 一条；
  - 用旧的默认输入，仍报 3 次 port-not-0。

**未做：**

- 2007-205 的 D2 比赛日处理。
- `w1n_inline.py` 的默认输入仍指向 N2 的旧文件。协调者重建账本时请显式传 `--ports` / `--whole`，或者重新生成默认输入。


**协调者复核补记（45–47）。** 三路合并在 HEAD 的隔离副本上复核：多存档 6/6（峰值 RSS 3.04 GB）。每路各植入一处错误，都被多存档测试报出：Z1 把 00890690 的列表长度 10 改 9（2007-205）；Z2 把 006c5a80 的计数加 2（2003-240、2004-005、2023-017）；Z3 让 009a8820 存 v+1（2023-017）。J2、J4、L、M1、F、H、DATABASE、整次读档等各路测试 503/503。全量 10,755 项中 1 项失败：页面节奏计时测试，单独重跑两次都是 9/9，属负载下的计时抖动。Z2 约 47 个直线代码函数由脚本按反汇编逐调用翻译，写法与手写端口相同，只引用地址和偏移，不含原版数据。

## 49. W1-Z5：2007-205 比赛日设置的当天比赛处理（第一棒）

**背景。** 2007-205 的 D2 步 `0043cb6e/0061c970#1` 停在 `0061c430` 对当天比赛的处理（第 47 节）。只有这个存档在读档日有比赛要处理，222 和其他存档都不走这条路径。

**工作划分。**

- 新工具 `tools/game-oracle/w1z5_tree.py`：从这一步的 pre 记录重跑原版，用块钩子按“esp 比上一块低 4 且返回槽是上一块的结尾”认出每次调用（直接、虚函数、导入桩都算），按调用路径汇总成调用树。重跑结果与 post 记录一致（rerun_differs 为空）。
- `tools/game-oracle/w1z5_ports.js` 列出步骤运行器 regAll 注册的全部端口地址，用来在树上标出已移植和未移植。
- 树上从 `0061c970` / `0061c430` 往下、中间全是未移植函数的，共 142 个；另有 3 个由已移植函数回调（`00a400ac` 的构造回调 `0042c6d0`、`005d2f30` 的 `007d9b10`、`004fd6d0` 的 `006de220`）。
- `tools/game-oracle/w1z5_dis.py` 反汇编到 int3 为止，并标出调用和跳转目标是否已移植。用它找出 22 个 vtordisp 转接（`sub ecx,[ecx-4]; add ecx,k; jmp`）的跳转目标：它们不是独立调用，树上看不到，但也要移植。合计约 167 个函数。
- 计划写在 `tools/game-oracle/w1z5-blocks.tsv`，分 8 块（b1、b2、b3、b4a、b4b、b5、b6、b7），每块有一个可以单独比较的根调用，并写明依赖。
  - b6 是 `0061c430` 自身余下的部分，加上 `006dd2d0` 和经理循环。b6 完成后，这一步才会越过 `0061c430`。
  - b7 是 `0061c970` 尾部的四个调用，与 b1–b6 无关，可以并行做。
- 比赛模块（`src/` 的 match 文件和 `port-ledger.tsv`）里没有可直接复用的移植：只有 `00401050`（已注册）和若干注释提到的地址。

**逐块比较的方法。**

- `tools/game-oracle/w1z5_trace.py`：在这一步的重跑中，只给块根记录进出（复用 `w1d_trace.Hooks` / `Tracer`），可用 `--max` 只取前 N 次。
- `src/test/game-matchday.test.js` 用 `game-trace.js` 的 `check`：从每次根调用的 in 状态，在注册全部端口（regAll）的情况下运行移植，与 out 状态比较 .data、堆、分配器、调用者栈和 eax。每块另有一个植入错误的反向对照。

**本棒移植**（`src/game/game-matchday.js`，全局名 `CMGameMatchday`，经 `game-load.js` 的 PORTS 注册）：

- b1，根 `006dc9f0`（球员的比赛日记录，200 次）：
  - 根本身：新建两个记录，挂到两个列表和球员身上，再调用球员的一串设置函数；
  - 设置函数 `00769fc0`、`00769f00`、`0076adb0`、`0076acf0`、`0076ad70`、`0076d330`；
  - 转接 `0076dc00`、`0076db70`、`0076db80`、`0076dd00`、`0076dd10`、`0076dd60`–`0076dda0`、`0076d8f0`，及其目标 `007269d0`、`007268b0`、`007268d0`、`0075f420`–`0075f4c0`、`0076dd20`。
- b2，根 `00732280`（按种类和等级随机挑俱乐部，880 次）：`0075ba10`、`0075ba40`、`00493370`、`00721ad0`（按类型查表的 switch，第 17 类用随机数二选一）、`00796d00`、`0097c380`（只移植 exact = 1 的查找）。

**照原版的细节：**

- `00732280` 的循环计数放在参数槽里：flag 槽有时整字递减，有时按字节递增。人员被替换时，人员参数槽也改写。
- 球队下标循环读 E-8 处的整个双字，但只写过它的低字节；`00493370` 只用低字节。
- `0097c380` 的循环把下标存在 exact 槽，把标签被临时置 0 的那个字存在 from 槽的低半字。
- `00796d00` 的静态 STRING 只构造一次，atexit 用 game-util.js 的替身（只读 `00f94ea8`）。

**未走到的路径。**

- 这一步里 `00732280` 只出现 kind 15、16，flag 1，并且都带人员。
- flag 0、kind 17 和无人员的分支按反汇编移植，但没有被比较过。
- `00769f00` 的 -1 分支、`00493370` 的越界分支、`0097c380` 的非 exact 分支抛 Unported。

**结果：**

- b1：200/200 次根调用 0 差异。
- b2：880/880 次根调用 0 差异。
- 这一步仍停在 `0061c430`：它的端口要到 b6 才扩展。KNOWN 的停点不变，只在注释里记了进度。

**测试**（隔离副本：HEAD 加本路文件，各自经 heavy.sh 运行）：`game-matchday.test.js` 5/5（1.74 GB），`game-load-whole.test.js` 1/1（1.13 GB），`game-steps-multi.test.js` 6/6（3.11 GB）。

**反向对照：** 在 scratchpad 副本里把 `0075ba40` 读的偏移从 +0x12c 改成 +0x130，`game-matchday.test.js` 的 b2 根调用比较报出差异（.data 和 eax）。多存档测试报不出这个错误，因为这一步在到达 b2 之前就停在 `0061c430`。

**剩余与估计：**

- b3（30 个函数，随机数多）：一棒。
- b4a：一棒，`00609ae0` 有 4.9 KB。
- b4b（28 个）、b5（23 个）：一棒到两棒。
- b6（23 个，含 `0061c430` 的经理循环和递归）：一棒。
- b7（22 个，可以并行）：一棒。
- 合计还要约 5–6 棒，之后这一步才能整步比较。

**协调者复核补记（49）。** 隔离副本（HEAD 加本路文件）：game-matchday、整次读档、game-db 共 154/154。自做植入两处：把 clampW 的上限改为 0x270f，没有被抓到，因为 2007-205 上这些值都不到上限，这个分支没有数据走到，记为待补；把 0076adb0 写入的字段从 +0xe 改到 +0x10，b1 测试报错。game-matchday.js 还没有接入浏览器打包，读档模块整体都还没有接入，这是单列的待办。本路在多存档测试里只加了两行注释，W1-Z4 同时在改这个文件，所以这次没有提交。

## 48. W1-Z4：2003-240 的新闻读档和 2007-205 的 ebx 栈残留

**1. 2003-240 的 NEWS::load（`0043c416/0064f630#1`）。** 在 `game-db-small-mgrs.js` 的 W1-Z2 新闻段之后手写移植（逐条对照反汇编的入口 esp、局部和参数槽）：

- `00552a10`：一种新闻项的 vf +0x5c。列表 +0x24 重置，俱乐部引用 +0x20，字节计数（局部 E-0x11），每项读俱乐部和 i32，以 (俱乐部, i32) 追加；之后 u16 +0x30、i32 +0x34、u8 +0x38，新闻版本 0x1b 起 u8 +0x39 和 `005529a0`（结果不看）。
- `005525e0`（GROUP_DRAW_NEWS vf +0x5c）：计数读进流参数自己的栈槽 E+4。
- `005761d0`（PLAYER_IN_NATIONAL_SQUAD_NEWS vf +0x5c）和它的条目读取 `006211c0`：循环计数放在流参数槽 E+4；0x24 字节条目就地构造；第二、三个列表的临时人员槽分别是 E-8 和 E-4（后者覆盖先前保存的 this）。
- `00774c10`、`005240e0`：在栈上建一个流数组视图（vftable + this），经视图的 vf +8 读规则列表；每条规则 8 字节，new 失败或读失败返回 0。
- `00476670`（8 字节步长数组按有符号字节数重新分配，可选清零）和 `0064aed0`（该数组的 vf +4 追加）。`0064aed0` 不在 Ghidra 导出的函数表里，所以 W1-Z2 的调用记录没有列出它；移植上面几个后它成了新的停点。

结果：2003-240 新闻步 0 差异，KNOWN 删除。这些函数都不在存档 222 的读档里，不成为账本行。

**2. 2007-205 的 3 字节残留。** 原版 `007b0730` 在 new 出竞赛管理器后把指针放在 ebx，经 `007a6990`、组设置函数（如 `00891240`，都不改 ebx）一直到组的 vf +4：`0074ff40` → `007e5dc0` → `00401050`，后两者入口压入 ebx。`007d6d40` 之后在栈上构造的赛程组记录从 `00401050` 的 ebx 槽拿到 +0x35..+0x37 三个字节。

- `007b0730`（`game-rules-groups.js`）调用 `007a6990` 时用寄存器影子给出 ebx = 管理器指针。`007a6990` 在压入 ebx 后用 bl 做阶段计数：影子已知时，低字节随 bl 变化。
- `0074ff40`、`007e5dc0`（`game-db-small.js`）和 `00401050`（`game-db-pool.js`）在影子已知 ebx 时按原版写帧：保存的寄存器、压入的参数，并把被调者放在原版的 esp 上（0074ff40 在 E-0x10 进入 007e5dc0，esi = 列表；007e5dc0 在 E-0x18 进入 00401050，esi = n，edi = 列表）。
- 影子不知道 ebx 时什么都不写，与以前相同。原因：其他路有很多调用点用 R.call / R.vcall 在自己的 esp 上调用这些函数，那里写帧会落进调用者的帧。`game-db-pool.js` 自己调用 `00401050` 的四处同理，改为先清空影子再调用（`unplaced`）。

结果：2007-205 的 J2 load（`0043c385/007b0e80#1`）和 body（`007b115d/007b0730#1`）为 0，KNOWN 删除。

**`007b07f2/007a6990#5` 单独作为一步仍差这 3 字节，保留 KNOWN（ZRES，理由已改写）。** 步骤快照的 pre 记录只记 ecx、esp 和 6 个栈参数（`w1a_steps.py` 的 install），没有 ebx，所以 `w1s_steps.js` 无法从快照给 R.regs 设初值。若从调用者 `007b0730` 的帧里推算 ebx，就是测试侧补丁，不做。

**反向对照**（隔离副本，`w1s_steps.js --src`）：
- `00552a10` 追加的 i32 加 1：2003-240 新闻步报 19 处差异。
- `00401050` 写的 ebx 改动最高字节：2007-205 的 J2 load 和 body 各报 2 处差异（+0x37）。

**测试**（HEAD 加本路文件的隔离副本，各自经 `heavy.sh` 单独运行）：`game-steps-multi.test.js` 6/6（2.96 GB），`game-load-whole.test.js` 1/1（1.09 GB），`game-dbm1.test.js` 8/8（1.07 GB），`game-dbj2.test.js` 27/27（1.44 GB），`game-dbj4.test.js` 69/69（1.61 GB），`game-dbe4.test.js` 12/12（1.07 GB），`game-db.test.js` 148/148（1.98 GB）。


**协调者复核补记（48）。** 隔离副本（HEAD 加本路文件）：多存档 6/6（RSS 2.85 GB）。我自己做了两次植入。第一次把 007b0730 传下去的 ebx 改成 mgr+1，没有报错：原版在后面把 ebx 的低字节当作阶段计数器 bl，低字节会被重写，所以这次植入本身无效。第二次把 ebx 的高字节翻转，2007-205 报出新的差异。全量测试只有 5 项浏览器加载测试失败，原因是 W1-Z5 新增的模块没有加进这些测试的脚本列表，已另行修复并提交。修复后这 5 个文件 294/294 通过。本次提交的多存档测试文件，还包括 W1-Z5 在 D2 行上方加的两行注释。

## 51. W1-Z7：比赛日设置 b4a（另做了 b7）

**范围。** 接着第 49 节，移植 2007-205 的 D2 步 `0043cb6e/0061c970#1` 里的两块：b4a（根 `007691d0`）和 b7（`0061c970` 尾部的四个调用）。两块都不依赖 b1–b3，可以单独比较。

**新文件：**

- `src/game/game-matchday-b4a.js`（全局名 `CMGameMatchdayB4a`）和 `src/test/game-matchday-b4a.test.js`；
- `src/game/game-matchday-b7.js`（全局名 `CMGameMatchdayB7`）和 `src/test/game-matchday-b7.test.js`；
- `game-load.js` 各加一行注册；5 个浏览器脚本列表（game-dbe4、dbf、dbh、dbi、w1d 的测试）在 `'game/game-matchday'` 后面各加了这两个模块。

**比较方法。** 用 `w1z5_trace.py` 一次记录块内全部移植函数的进出（不只是根），测试把每个函数的每次调用都当根比较。`argBytes` 取 0，参数槽也比较，因为 `0042cb50` 和 `0042a190` 会改写自己的参数槽。

**b4a 的移植**（9 个）：

- `007691d0`：先 `00609ae0(1)`；再取 +0x2c 列表的第 0 项（`00797330`，尾跳到列表的 vf +0x24）；有项时用 `004c48c0` 取它的日期，`00975770` 求到游戏日期的天数，再按它的 +0x50、`007723d0`、`007724a0` 返回 al 0/1/2。
- `00975770`：两个日期之差，按每年 365 天加年内日差计算。原版有两个分支，结果相同。
- `00769100`、`00796f10`：取对象，第一次用时创建（创建分支按反汇编移植，未测）。
- `007723d0` / `007724a0`：只移植日期参数为 0 的分支（读 +0x4e / +0x4c）；非 0 分支调用 `007722a0` / `007722e0`，抛 Unported。
- `00609ae0`（4.9 KB）：只移植开头。
  - 先建 6 个函数内静态日期（守卫位 1–0x20，在 00d51760）；
  - 再用 `00769100`、`007ce5c0`、`00975770` 求天数，没有对象时取 300。
  - 标志位 0 置位且天数为 0 时返回。3 次调用都在这里返回。
  - 其余部分（vf +0x11c / +0x28 / +0x90、合同和假期日期、`0076aa30` / `0076aa60` 等）抛 Unported（`0x00609cd1`）。存档数据没有走到，没有用例可比，所以没有移植。

**b7 的移植**（26 个）：

- `00652ff0`（10 次）：用比赛的赛事（+4，vf +0x1c）和双方俱乐部（+0x10、+0x18）选人。
  - 存档走的路径：vf +0x58、+0x44、+0x30、+0x34、+0x50 为假，vf +0x40 为真（七个 vf 每次调用都各调了一次），`00402840` 填栈上的指针容器（E-0x18，vftable 00bf4770），然后 `00651e90`。
  - 选中后 +0x30 = 1，所选项的 +4 = 1，返回所选项的 [0]。
- `00651e90`：按对象类型（vf +8 为 1–6）取六个列表之一，否则取第二个参数本身；从 random_below(数量) 开始循环找第一个合格项。随机数次数与原版相同（每次调用一次）。
- `0042cb50`：
  - 先给每个赛事建一个组（0x18 字节）。0072ae60 认可的种类（2、3、5、6、7），同种只建一组，已见种类存在栈上的字节数组里。
  - 再给每场比赛建一个记录（0x44 字节，两个 0x18 数组由 `00a400ac` / `0042c6d0` 构造），挂到它的赛事组下（`0042a190`）；
  - 最后对两项以上的组用 qsort 排序，比较函数是 `00429b10`。
- `00618950`：把 +8 的比赛列表按三轮重排进栈上的指针数组（E-0x1c，vftable 00bf4888，vf +0x1c 为 `00404050`），再清空列表后按顺序放回。`0066b640` 是列表的 vf +0xc。
- `0043b950`：静态列表 00d4a480，然后 `0043ad80(0, 1)`：`00437560`、`00437510`、`00439ef0`、`004373a0`（`00607110` / `00607160` 计数，按 00d54fa0 算出的月份码判断能否被 600 整除）。
- 另外移植了块表里列在 b4b、b5、b6 名下、b7 运行要用的 4 个函数：`007bb880`（b4b）、`0066b640`（b5）、`00402840`、`00618640`（b6）。这些块以后不用再做它们。
- 块表里没有列出的 `00429b10`（qsort 比较函数）也移植了。调用树里看不到它，因为 qsort 移植直接调用它。

**照原版的细节：**

- `0042a190` 在调用 `0072ae60` 之前，把种类字节写进自己参数槽的低字节，再把整个双字压栈。
- `0042cb50` 第二轮把每个新记录写进参数 b 的槽。

**未走到的分支：**

- `00652ff0`：
  - vf +0x58 为真的分支（含 `00461360` 随机数和 `00651e20`）；
  - vf +0x30 / +0x34 分支（`00651e20` / `00651f90`）；
  - `00652bb0`（vf +0x70 结果大于 1 或没有下一阶段时）。
  - 这些分支都按反汇编写出，调用的函数还没有移植，运行到时抛 Unported。
- `00618950`：
  - 第一轮匹配成功的分支（`00616bd0`、`00482f40`）；
  - 列表为空时的 `006186a0`；
  - realloc 失败时的 `00973fe0`。
- `006168f0` 里俱乐部 +0x20 非 0 的分支（调用 b6 的 `00753030`）。
- `007d9b10` 的槽非空时调用 `00461420`。
- `0042cb50`：已见种类的查找（函子 vf 0）和追加分支。存档里只有一个赛事走了 0072ae60，它返回假。
- `00437560`、`00437510`、`00439ef0`、`004373a0`、`0043ad80` 遍历条目（+0xcc，数量 +0xd4）的循环：调用的函数未移植。有条目时抛 Unported，存档里条目数为 0。

**结果**（2007-205 的这一步）：

- b4a：根 3/3，`00609ae0` 3/3；块内其余调用全部 0 差异。
  - 唯一例外是 `00797330` 尾跳到 vf +0x24 的那 1 次：它没有自己的退出记录，记录器把它记在 `007691d0` 退出时（json 的 closed_by_other_ret）。测试把这 1 次单列，其他 2 次比较。
- b7：`00652ff0` 10/10、`0042cb50` 1/1、`00618950` 1/1、`0043b950` 1/1；块内其余函数的每次调用 0 差异。
  - 例外：`0066b640` 在这一步共 220 次，其中 200 次在 b5 的路径上，经 `004fd6d0` 调用还没有移植的 `006de220`，在那里停下。其余 20 次 0 差异，测试精确检查这个数字。
  - `00429b10`、`0042c6d0`、`0055b9d0` 没有退出记录（记录器 skipped_no_ret_hook），只在根调用里比较到。
- 这一步仍停在 `0061c430`（b6），多存档测试的 KNOWN 没有改。

**测试**（各自经 heavy.sh 运行）：

- `game-matchday-b4a.test.js` 3/3（1.30 GB）；
- `game-matchday-b7.test.js` 3/3（1.50 GB）；
- `game-matchday.test.js` 5/5（1.40 GB）；
- `game-load-whole.test.js` 1/1（1.13 GB）；
- `game-steps-multi.test.js` 6/6（2.86 GB）；
- 浏览器加载（`CM_BROWSER=1`）：game-dbe4 12/12、game-dbf 109/109、game-dbh 116/116、game-dbi 14/14、game-w1d 43/43。

**反向对照：**

- b4a：把 `00975770` 的结果加 1，根调用报差异。
- b7：同时植入四处错误：
  - `0042c6d0` 的 vftable 写错；
  - `00404050` 返回下一个元素；
  - `00607110` 的计数加 1；
  - `00651e90` 丢掉选中的项。
  - 四个根各自报出差异。

**这一路完成后可以开始的块：**

- b4b 不再被 b4a 挡住，但它还依赖 b1、b3。
- b7 已做完，不再挡任何块。
- b5、b6 仍按块表的依赖等待。


**协调者复核补记（51）。** 隔离副本用 HEAD 加本路的文件和本路在 game-load.js 及 5 个浏览器列表里的改动，不含 W1-Z6 的 b3。结果：b4a 3/3、b7 3/3，多存档 6/6，全量 10,766 项 0 失败。我植入了两处错误。第一处把 00975770 的每年天数 0x16d 改成 0x16e，没有被抓到，因为追踪到的 3 次调用都是同一年里的两个日期，年份差为 0，这是数据的局限。第二处把日期差里的日改成反向相减，b4a 的测试报错。

## 50. W1-Z6：比赛日设置 b3

**范围。** 块 b3，根 `006dd820`：为一场当天比赛设置球员的比赛日状态。在 2007-205 的 D2 步 `0043cb6e/0061c970#1` 里调用 440 次。它依赖 b1、b2（已完成），用到大量随机数。

**本棒移植**（`src/game/game-matchday-b3.js`，全局名 `CMGameMatchdayB3`，经 `game-load.js` 的 PORTS 注册，一行）：

- 根 `006dd820`：
  - 用 this+0x1c 的随机源，以比赛两个虚基 vf +8 的乘积做种子（`00982980`），再空抽一次 100；
  - 依次调用球员状态的设置函数：俱乐部值（`007597d0`）、两家俱乐部（`00732280`，种类 15、16）；
  - 日期：日为 random(365)，年由赛季减 19、16 或 17+random(14)，按比赛字节 +8 的第 5、6 位决定；
  - `006dce50` 挑出的人员，其 +0xc 起 0x42 字节复制给 vf +0x80 的对象；
  - 状态值：由俱乐部等级（`00754570`）或人员的 +0xbc 换算，加随机扰动，再按两处标志各减 30+random(41)，写入 +0x14（上限 200），最后调用自身 vf +0x180（`0076d700`）。
- 其他函数：`006dce50`（最多 1000 次随机挑人，`0071e9b0` 判断两个位置）、`0071e9b0`、`007597d0`、`0074f9c0`、`00754570`、`0076d360`、`0076d700`。
- 转接 `0076dbd0`、`0076dec0`、`0076ded0`、`0076dea0`、`0076db90`、`0076dba0`、`0076dbb0`、`0076dbc0`、`0076da10`、`0076dcf0`、`0076d9b0`，以及它们的目标 `0065db20`、`0075eff0`、`00726bf0`、`0075f000`、`007268f0`、`00726910`、`00726930`、`00726950`、`0075f8f0`、`0075f400`、`007266f0`。

**照原版的细节：**

- 根有 SEH 帧（E-0xc），映射了 TEB 时挂进 fs:[0]，返回前恢复。
- 日期局部变量在 E-0x14（vftable、日 E-0x10、年 E-0xe），以指针传给 vf +0x120。
- 参数槽被复用：比赛的槽从设种子起存 this+0x1c，后面的随机调用从这里读随机源；球员状态的槽先在低字节存 vf +0xa8 的计数减 1，之后整个槽存 `006dce50` 的结果。
- `006dce50` 把第一个位置写在参数槽的低字节，把第二个位置写在 E-4 处压入的 ecx 的低字节，并把整个双字传给 `0071e9b0`。
- 有符号除法按编译器的魔数乘法，即向零截断（/3、/40、/60、/2、/4）。

**测试**（`src/test/game-matchday-b3.test.js`，用例在 `copy/game-oracle/w1z5/`，由 `w1z5_trace.py` 生成）：

- b3.trace：根的 440 次调用。
- b3s.trace：`006dce50`、`0076d700`、`007597d0`、`00754570`、`0076d360` 各取前 60 次。
- 随机源的状态在 .data 和堆里，和其他状态一起比较，所以随机数调用的顺序和次数也比较到了。

**结果：**

- 根：440/440 次 0 差异。
- 子函数：5×60 次 0 差异。
- 这一步仍停在 `0061c430`（b6 才扩展它的端口），多存档测试的 KNOWN 不变。

**未走到的路径**（按反汇编移植，没有被比较过）：

- 日期按第 5、6 位的两个分支。
- 比赛 +0xc 的字节 +0x24 非 0 的分支（vf +0x1e4 / +0x1dc / +0x1e0）。
- vf +0x124 的另外两种取值（`0074d2f0` 和 0）。
- 状态值：
  - vf +0x90 为空时走 vf +0x84 的整条路径（人员的 +0xbc /60）；
  - 俱乐部路径中低于 50 的曲线；
  - [+0x20] 不是 0、1、2 时“随机取一半”的分支。
- `0074f9c0` 向上走超过一层的循环。
- `007597d0` 类型为 0055de9f 时查 0x6e。

**抛出 Unported 的分支：**

- vf +0xa8 的计数大于 0 时的循环（`007616d0`）。
- 俱乐部类型 0x31c 时的 `007541e0` / `00761d90`。
- 这两处在本存档里都没有走到。

**反向对照：**

- 测试内植入：`0076d700` 多写 1，b3 报错；`00754570` 改读 +0x4a，b3s 报错。
- 在 scratchpad 副本里把年份的随机上界 14 改为 15，b3 测试 239/440 次根调用报出堆差异。

**浏览器脚本表：** 按协调者要求，在 game-dbe4、game-dbf、game-dbh、game-dbi、game-w1d 五个测试的脚本表里，把 `'game/game-matchday-b3'` 加在 `'game/game-matchday'` 之后。


**协调者复核补记（50）。** 隔离副本用 HEAD（已含 b4a、b7）加本路文件，以及本路在 game-load.js 和 5 个浏览器列表里的改动。测试结果：b3 和 b1/b2 的测试 10/10，多存档 6/6，全量 10,771 项 0 失败。自做植入：把 0076d700 写入的字段从 +0x16 改到 +0x18，b3 和 b3s 两个测试都报错。

## 52. W1-Z8：比赛日设置 b4b（另做了 b5）

**范围。** 接着第 49–51 节，移植 2007-205 的 D2 步 `0043cb6e/0061c970#1` 里的两块：b4b（根 `007ce750`，3 次）和 b5（根 `006dc7b0`，20 次）。b4b 的根就是 b5 根里球员的 vf +0x74，所以两块一起做。

**新文件：**

- `src/game/game-matchday-b4b.js`（全局名 `CMGameMatchdayB4b`）和 `src/test/game-matchday-b4b.test.js`；
- `src/game/game-matchday-b5.js`（全局名 `CMGameMatchdayB5`）和 `src/test/game-matchday-b5.test.js`；
- `game-load.js` 在 b3 那一行后面各加一行注册；5 个浏览器脚本列表（game-dbe4、dbf、dbh、dbi、w1d 的测试）在 `'game/game-matchday-b3'` 后面加了这两个模块。
- 用例：`copy/game-oracle/w1z5/b4b.trace`、`b5.trace`（`w1z5_trace.py`，函数表写在各测试文件开头）。

**b4b 的移植**（28 个：块表 27 个，不含 b7 已做的 `007bb880`，另加 `0079a980`）：

- 根 `007ce750`（thiscall，5 个参数：一方 f、日期、参赛项 x、输出字节指针、b）：判断球员能否为 f 在 x 里出场。能出场时 al 1；否则 al 0，并把原因码（1、3–0xb）写到输出指针。
  - 依次检查：vf +0x60、虚基的 vf +0xcc（`0076daa0`）、vf +0x70、`00728a30`、虚基 vf +0x90 的 +0x1c、vf +0x170（`007691d0`，b4a）、vf +0x4c；
  - 然后是 vf +0xe0 经 `00a40114` 转型的对象；`007fd140` 取比赛阶段，`007fcf30` 按赛事规则检查；最后是 vf +0x3c / +0x40。
  - 函数内静态对象 00d5542c（守卫位在 00d55430）。
- 其余：`0075f730`、`0075f6b0`（经转接 `0076db10`、`0076db00`）、`00723c90`、`00522d40`、`007fc850`（只移植开头，见下）、`00769330`、`00797130`、`006cbf90`、`00728a30`、`0075f040`（转接 `0076da70`）、`0079a980`、`007fd140`、`008105a0`、`007b8d10`、`007b5970`、`007a71a0`、`007fcf30`、`007bb820`、`0076b4d0`、`0072ac30`、`0080baa0`、`007695d0`、`0074ec00`。

**b5 的移植**（22 个：块表 23 个，不含 b7 已做的 `0066b640`）：

- 根 `006dc7b0`（6 个参数：一方 s、按位置分组的 8 字节计数、两个计数字节、容器 k、参赛项 x）：
  - 先清零计数；然后遍历 s 的球员表（+0x5c，数量 u16 +0x64）。
  - 每个球员先取 vf +0x28(0) 的值，存在 E-0xa。440 名球员走 `00402410`，经比赛日记录取值；另外 3 名直接走 `0076d820`，即年龄。
  - vf +0x144 为真的球员，用 `00722130` 转型后交给 k 的 vf +4（`006dd140`）。
  - 其余球员先计数，再经 vf +0x74（b4b 的根）检查，输出字节在 E-9。然后按 s 的 +0x20、`0074f120` 判断，按 `006dc5f0` 的位置组计数。
- 比赛日记录管理器：
  - `006de350`：函数内静态对象 00d53ea4。
  - `006de250`：+8 处是 200 项的环。记录已对应这名球员就沿用。否则取环上的一项，没有就新建（`0071d440` 0x16c 字节、`0076e5f0`、b1 的 `006dc9f0`、环的 vf +0xc）。环下标前进，再用 b3 的 `006dd820` 设置。
  - `006dd140`：指针数组追加，每次扩容 0x14 项。
  - `006de220`：b7 的 `004fd6d0` 回调。
- 其余：`0072a3b0`（转接 `00402410`，尾跳到记录的 vf +0x28）、`0075ee40`（转接 `0076d820`）、`0074f120`（跳转表在 0074f144）、`0074f520`、`006dc5f0`、`00411e10`、`00768e00`，以及 `0076d370`–`0076d400` 七个取技能的小函数。

**照原版的细节：**

- 多个循环把字节计数器放在某个槽的低字节，并把整个双字传给 vf +0x24 等取项函数。
  - 放在压入的 this 槽（E-4）里：`0075f730`、`0075f6b0`、`0076b4d0`、`007695d0`、`007fd140`。
  - 放在参数槽里：`00728a30`、`008105a0`。参数槽也比较，所以这里写错会被查出来（第一次运行时 `00728a30` 就因为这一点报了差异）。
  - 放在未初始化的局部变量里：`0074f520`、`0079a980`。
- `007ce750` 在调用 `007220f0` 前压入的两个参数没有弹出，接着留给 `007fcf30` 作为第 2、3 个参数（`007220f0` 是 `ret`，`007fcf30` 是 `ret 0xc`）。
- `007fd140` 的 vf +0x74 下标是调用者 ebx 的高位加上低字节。根调用 `007fd140` 时，用寄存器影子传入 ebx = x。
- `006de250` 在比较后把参数槽改写为球员的 vf +8；`007fcf30` 在 +3 字节检查时把第 1 个参数槽清零。

**未走到的分支：**

- 按反汇编移植，未比较过：
  - `007ce750` 的原因码 1、4、5、6、7、8、9、0xa、0xb 和第一处原因码 3；
  - `006cbf90` 在第一项检查之后的部分；
  - `007fcf30` 的 +0x21 位 0 和位 1 规则，以及日期比较；
  - `007695d0` 的循环和 +0x3c 分支；`0079a980`；
  - `006dc5f0` 走技能判断的大部分分支；
  - `006de220` 的析构分支（[p] 在所有调用里都是 0）；`006dd140` 的扩容。
- 会因调用未移植的函数而抛出 Unported：`00722d30`、`006c20e0`、`00401200`、`0074fd10`、`0079abe0`、`006c7c00`、`00774ad0`、`00411ed0`。
- 直接抛出 Unported 的位置：
  - `007fc850` 在 `00769330` 非 0 之后（0x007fc8c2）；
  - `007fcf30` 中 q 非 0 时的 `0074d2e0` / vf +0x54 检查（0x007fcff6）；
  - `006dc7b0` 在 `0074f520` 非 0 时对后续各方的遍历（0x006dc908）。
  - 本存档的数据都没有走到这三处。

**结果**（2007-205 的这一步）：

- b4b：根 3/3；`007fc850`、`006cbf90`、`00723c90` 等各 3/3；`007fd140`、`007fcf30` 等各 2/2。
  - 例外：`0076daa0`（3 次）和 `007b8d10`（2 次）以尾跳结束，没有自己的退出记录（json 的 closed_by_other_ret）。测试检查这两个次数，不比较它们，由调用者的比较覆盖。
- b5：根 20/20；`006de350`、`006de250`、`006dd140` 各 440/440，`006de220` 200/200，`00722130` 442/442，其余小函数全部 0 差异。
  - 例外：`00402410` 的 440 次以尾跳结束，记录器把它们记在 `00722130` 退出时。测试检查这个次数，不比较它们。
- b7 的测试原先断言 `0066b640` 只有 20/220 次通过：另外 200 次停在当时未移植的 `006de220`。`006de220` 移植后，220 次全部 0 差异。这条断言改为 220，是本路对 `game-matchday-b7.test.js` 的唯一改动，共两行代码和注释。
- 这一步仍停在 `0061c430`（b6），多存档测试的 KNOWN 没有改。

**测试**（各自经 heavy.sh 运行）：

- `game-matchday-b4b.test.js` 3/3（1.55 GB）；`game-matchday-b5.test.js` 3/3（3.00 GB，用例 244 MB，最大）；
- `game-matchday-b7.test.js` 3/3、`b4a` 3/3、`b3` 5/5、`game-matchday.test.js` 5/5；`game-load-whole.test.js` 1/1；
- 浏览器加载（`CM_BROWSER=1`）：game-dbe4 12/12、game-dbf 109/109、game-dbh 116/116、game-dbi 14/14、game-w1d 43/43；
- `game-steps-multi.test.js`：隔离副本（HEAD 加本路文件）6/6（2.99 GB）。在工作区里是 5/6，KNOWN 的 `007b07f2/007a6990#5` 已经通过，原因是 W1-Z9 尚未提交的 `w1s_steps.js` 改动（寄存器影子取自 pre 记录），与本路无关。

**反向对照**（写在测试里）：

- b4b：让 `0076daa0` 返回 1，根的 3 次调用全部报差异（应写原因码 7）。
- b5：让 `006dd140` 不增加计数，根报差异。

**这一路完成后可以开始的块：** b4b、b5 已完成。b6 只剩它对 b1–b5 的依赖，这些块都已完成（b3 由协调者提交），可以开始。

**协调者复核补记（52）。** 隔离副本用 HEAD 加本路的文件和本路在 game-load.js 及 5 个浏览器列表里的改动，不含 W1-Z9 对运行器的改动。结果：b4b、b5 和 b7 的测试 9/9，多存档 6/6。全量 10,777 项中有 1 项失败，是页面节奏计时测试；单独重跑两次都是 9/9，属于负载下的计时抖动。我植入的错误：在 006de350 里把传给 006de250 的 this 改成 this+4，b5 的测试报错。

## 53. W1-Z9：步骤快照记录入口寄存器

**问题。** 2007-205 上 `007b07f2/007a6990#5` 单独作为一步时差 3 字节（新赛程组记录 +0x35..+0x37），来源是 `007b0730` 放在 ebx 里的管理器指针，由 `00401050` 入口压栈（§48）。整步 J2 load 和 body 为 0，因为移植版 `007b0730` 把 ebx 经寄存器影子传下去；单独一步时运行器没有入口寄存器。

**记录（`tools/game-oracle/w1a_steps.py`）。** 每条 pre 记录的 meta 新增可选字段 `regs`：调用指令处的 eax、ebx、ecx、edx、esi、edi、ebp、esp 八个寄存器（常量 `REGS`）。字段在 CMGS 头的 meta 和 index.json 里；没有该字段的旧快照照常读取。`w1s_steps.py` 只是包装 `w1a_steps.main()`，不用改。

**设初值（`tools/game-oracle/w1s_steps.js`）。** 运行一步时，`seedRegs` 从 pre 记录取被调者保存的四个寄存器 ebx、esi、edi、ebp，作为 `R.regs` 的初值（在登记移植之后、`opts.plant` 之前）。记录里没有 `regs` 时不设，和以前一样是未知。这是步骤的真实输入，与内存同等：原版入口处的寄存器就是这些值。`--no-regs` 关掉设初值（反向对照用）。

读 pre 记录的其他代码：`src/game/game-state.js`（`stepIndex`、`replaySteps`，meta 原样传出），以及各腿测试（game-w1d、game-db、game-dbe4、game-dbf、game-dbg、game-dbh、game-dbi、game-dbj2、game-dbj3、game-dbj4、game-dbk、game-dbx1 等），它们只读 ecx、esp、args，不设 `R.regs`，所以不受影响。

**重新生成。** 五个存档（222、2003-240、2007-205、2004-005、2023-017）各用一张 `heavy.sh` 票跑 `w1s_steps.py --save <名>`，每个约 5 分钟，Python 峰值 2.8–3.4 GB（这个工具本来就是这个量级）。旧快照先备份到 `copy/game-oracle/bak-z9/`。每个存档 316 条记录，自检全过（逐条回放一致，与 loaded.state 完全相同，heapmap_cmp 相等）。逐条与备份比较：头部（去掉 `regs` 后）和数据完全相同，157 条 pre 记录都带 `regs`，且其中 ecx、esp 与原字段一致。

**结果。** 在隔离副本里对五个存档分别带初值和不带初值运行 `w1s_steps.js`：只有 `007b07f2/007a6990#5` 的结果不同，带初值为 0，不带初值是原来的 3 字节。其他步骤在所有存档上结果不变（222：155 ok、2 stopped）。`game-steps-multi.test.js` 删除 KNOWN 项 `ZRES` 及其常量。

**反向对照**（隔离副本）：
- 对 `007a6990` 的各步把初值 ebx 的最高字节取反：多存档测试只在 2007-205 报错，`007b07f2/007a6990#5` 的 +0x37 不同。
- `--no-regs`：该步又差 +0x35..+0x37 三个字节。

**测试**（HEAD 670adb2 加本路文件的隔离副本，各自经 `heavy.sh` 单独运行，峰值 RSS）：game-steps-multi 6/6（2.88 GB），game-load-whole 1/1（1.13 GB），game-state 3/3（0.95 GB），game-w1d 43/43（3.47 GB），game-db 148/148（1.98 GB），game-dbe4 12/12（0.98 GB），game-dbf 109/109（1.41 GB），game-dbg 15/15（1.58 GB），game-dbh 116/116（2.87 GB），game-dbi 14/14（3.08 GB），game-dbk 38/38（2.19 GB），game-dbj2 27/27（1.42 GB），game-dbj3 17/17（1.01 GB），game-dbj4 69/69（1.61 GB），game-dbl 13/13（1.10 GB），game-dbm1 8/8（1.08 GB），game-dbm2 34/34（1.08 GB），game-dbx1 1/1（0.72 GB）。

**协调者复核补记（53）。** 隔离副本用 HEAD 加本路的两个工具文件，多存档测试里只取本路的改动。复核时快照已经是本路重新生成的版本。结果：多存档 6/6；全量 10,777 项中只有页面节奏计时测试失败 1 项，单独重跑通过。我植入的错误：种寄存器时去掉 ebx，只种 esi、edi、ebp，2007-205 报出新差异。要记下的一点：重新生成快照时 Python 峰值 2.8–3.4 GB，超过了 CLAUDE.md 规定的 2 GB 上限。下次重新生成之前，先看能否分段或降低内存，否则要先请用户同意放宽这个上限。

## 54. W1-Z10：比赛日设置 b6 与 D2 步骤

**范围。** 块 b6，根 `0061c430`：处理一个日期区间里的比赛。2007-205 的 D2 步 `0043cb6e/0061c970#1` 原先停在这里（第 49 节）。块表列了 23 个函数，其中 `00402840`、`00618640` 已经在 b7 里移植，本路移植其余 21 个，含根本身。

**新文件：**

- `src/game/game-matchday-b6.js`（全局名 `CMGameMatchdayB6`）和 `src/test/game-matchday-b6.test.js`；
- `game-load.js` 在 b5 那一行后面加一行注册。原来的 `dayFixtures`（`0061c430`，遇到要处理的比赛就抛 "fixtures to handle"）删掉，PORTS 里它那一项也删掉，改为一行注释指向新文件。没有比赛时走的路径和原来相同。
- 5 个浏览器脚本列表（game-dbe4、dbf、dbh、dbi、w1d 的测试）在 `'game/game-matchday-b5'` 后面加了 `'game/game-matchday-b6'`。
- 用例 `copy/game-oracle/w1z5/b6.trace`（`w1z5_trace.py --name b6 --max 60`，函数表写在测试文件开头）。

**根 `0061c430`**（thiscall，参数是起止日期和目标列表 into）：

- 用 `007d9b40` 取区间里的比赛；into 为 0 时就用取到的列表，并写回参数槽。
- 对每场比赛 f：
  - into 是另一个列表时加进去（vf +4）；
  - 把自身 +0x10 的日期提到 f 的日期；
  - 调 `00435a80`，再对两方（+0x10、+0x18）各调一次 `006dd2d0`，this 是静态的比赛日管理器 00d518f8；
  - 对静态列表 00d518f4 里的每位经理（字节 +0xa2 为 0、+0xa0 不是 -2）检查两方：
    - 某方的 `0074f5b0(1)` 就是这位经理，记代码 1；
    - `006077e0` 成立，记代码 2；
    - 该方的 `0074ecf0(0)` 成立，记代码 3。
    - 有代码就用 `00617c30` 记下，并置标志字节 E-0x4d。代码 1、2 还要调 `0061bff0`（未移植）。
  - f 的赛事如果还不在 +0x38 的列表里（用函子 00bf4878 / `006179c0` 查），就加进去；`00618c30` 成立的经理用代码 4 记下。
- 取到的列表不是 into 时销毁。
- 标志已置、两个日期的时段字节算出的码都不为 0 时，再处理下一段：
  - +0x18 = +0x10 加 0x69（`00995cc0`）；
  - `to` 的副本加一个时段（`00995d40`）；
  - 如果新区间成立，递归调用 `0061c430`。

**其余移植：**

- `006dd2d0`（一方在一场比赛里的阵容）：
  - b5 的 `006dc7b0` 把球员放进栈上的容器（E-0x1c，vftable 00c02da0）；
  - 然后按 8 个位置组从容器里取人（`006dc750`），取出的位置由 `0068ec20` 清空；
  - 每人的字节 +8 写入组代码，或上标志（按 +0x20 查 006dd7c0 / 006dd7d8 两张跳转表），第 7 位取 `006dc570` 的结果；
  - 剩下的人第 7 位置 1。
- `006dc570`、`0074ecf0`、`00753030`、`0074f5b0`、`00754430`。
- `006dc750`、`0068ec20`。
- `00435a80`、`006077e0`、`007b1d10`、`007725d0`、`00975c20`。
- `00618c30`、`007c3e50`、`0074fa80`、`00617c30`、`006d0480`。
- `00995cc0`、`00995d40`。

**照原版的细节：**

- 写低字节、读整字（第 40 节的 a* 类）：
  - `006dd2d0` 把“今天的比赛”标志和 `006dc570` 的结果写在参数 s 槽的低字节，n1 计数在参数 f 的槽里；
  - `006dc750` 把下标放在参数 b 槽的低字节；`006077e0` 放在参数 f 槽里，`00618c30` 放在参数 p 槽里；
  - `0074fa80` 的下标在压入的 this 槽（E-4）里。
  - 这些都依赖调用者压栈，调用者用 `at` / `vat`。
- `0061c430` 的代码字节写在 E-0x48 的低字节，整个双字传给 `00617c30`。
- `00753030` 先压入的 1 留作 `0074f5b0` 的参数。
- `00618c30` 在 vf +0x90 / +0x84 之前先压入一个 0，作为 `007c3e50` 的第二个参数。
- 有 SEH 帧的函数：`0061c430`、`006dd2d0`、`006077e0`、`007725d0`、`00618c30`、`00995d40`。
- `0061c430` 的 into 用 JS 值。原版只在 into 为 0 时写这个槽，`0061c970` 的端口用 `R.call` 调它，不压栈。

**未走到的路径**（按反汇编移植，没有比较过）：

- `0061c430`：经理检查在存档里都不成立（`0074f5b0` 不是这位经理，`006077e0` 和 `0074ecf0` 都返回假），唯一一次 `00617c30` 是 `00618c30` 之后的代码 4。代码 1–3 的记录、其后的 `0061bff0`（未移植）、赛事 vf +0x58 和 `007703c0` 都没有走到。递归调用里没有比赛。
- `006dd2d0`：
  - f 为 0 时的 `007d71c0`；
  - +0x24 为 1 时 `0078c690` / `004027d0` 的分支；
  - 容器里没有合适的人时新建记录（`0072e9c0`）；
  - 结尾 vf +0x140 为真时的 `006a65b0` / `0041bcb0`。
- `0074f5b0`：第一方 +0x4c 为 0 时遍历 +0x6c 列表（`007225e0`）、`00770460`。
- `0074ecf0`：`00401a60`、`00770460`。
- `007c3e50`：`0074fa80` 找不到时的空位查找、`0074ec60`、`007c1fb0`、`007c3b50`。
- `00618c30`：vf +0xbc 循环和最后三项检查；`006077e0`：经理 +0x80 列表非空时（`0042a7c0`、`00616890`）。
- `00617c30`：列表 +0x50 非空时的二分查找（比较函数 `00616a40` 未移植）；`006d0480` 的后移；`0068ec20` 的扩容。
- 括号里的函数都没有移植，走到时抛 Unported。

**结果**（2007-205）：

- 块内每次追踪到的调用都是 0 差异：
  - 根 2/2（外层一次，递归一次）；
  - `006dd2d0` 20/20，`006077e0` 10/10，`00618c30`、`00617c30`、`00995cc0`、`00995d40` 各 1/1；
  - `006dc750`、`0068ec20`、`0074f5b0`、`00753030` 各取前 60 次，0 差异。
- **D2 步 `0043cb6e/0061c970#1` 整步 0 差异。** 多存档测试 KNOWN 里的这一行已删除，换成一行注释。

**测试**（各自经 heavy.sh 运行）：

- 隔离副本（HEAD 加本路文件，不含 W1-Z9 对运行器的改动）：
  - `game-matchday-b6.test.js` 2/2（2.76 GB）；
  - `game-matchday.test.js` 5/5（1.74 GB）；
  - `game-load-whole.test.js` 1/1（1.12 GB）；
  - `game-steps-multi.test.js` 6/6（2.89 GB）。
- 工作区（含 W1-Z9 尚未提交的运行器改动）：
  - `game-matchday.test.js` 5/5（1.40 GB）；
  - `game-matchday-b5.test.js` 3/3（2.73 GB）；
  - `game-matchday-b7.test.js` 3/3（1.51 GB）；
  - `game-load-whole.test.js` 1/1（1.12 GB）；
  - `game-steps-multi.test.js` 6/6（2.85 GB）。
- 浏览器加载（`CM_BROWSER=1`）：game-dbe4 12/12、game-dbf 109/109、game-dbh 116/116、game-dbi 14/14、game-w1d 43/43。

**反向对照：** 在 scratchpad 的副本里，把 `00617c30` 写入的代码加 1。b6 测试报出 `00617c30` 1/1、根 1/2 的差异，D2 步报出 2 处差异（记录的 +9 字节）。

**这一路完成后：** b1–b7 已全部完成。2007-205 的 D2 步不再有停点。


**协调者复核补记（54）。** 隔离副本用 HEAD（已含 W1-Z9）加本路的文件。结果：b6、b5、b7 的测试 8/8，多存档 6/6（已知差异表在五个存档上全部清空），全量 10,779 项 0 失败。我植入了三处错误，只抓到一处：
- 006dd2d0 的“当天”标志取反：没有被抓到。这个标志随后在 main 分支里被 006dc570 的返回值覆盖，而在这份数据上 006dc570 总是很早就返回 0。
- 006dc570 的第一个提前返回改成返回 1：没有被抓到，这份数据的调用里那个字段从不为非 0。
- 标记循环把 0x80 改成 0x40：b6 的测试报错。

b6 的测试只能覆盖 2007-205 这一份存档数据走到的路径；其余分支按反汇编移植，没有比对。W2 推进日期时会走到更多分支，到时候用 W2 的步骤比对补上。

## 55. W1-V：W1 验收（整次读档覆盖五个存档）

**目标。** 41、42 节的整次读档检查（`0043bb30` 从入口到读完，全部用我们的移植）只在存档 222 上跑过。本路让它覆盖另外四个存档（2003-240、2004-005、2007-205、2023-017），并汇总 W1 的验收数字。

**不需要另做快照。** 整次检查的起点是分步快照的第 0 条（驱动第一次调用读档时），终点是最后一条（读完的游戏）；`game-load-whole.js` 本来就有 `--save`。W1-Z9 为五个存档重新生成的分步快照（`copy/game-oracle/steps/<存档>/`）形状相同：每个 316 条记录、157 条 pre、其中 39 条由 `0043bb30` 自己发起、两次调用。所以本路没有运行 Python 生成器，也就没有 Python 内存超过 2 GB 的问题（53 节记的 2.8–3.4 GB 是 `w1s_steps.py` 生成快照时的量，本路没有重跑）。

**结果（先在 HEAD `88249af` 加 W1-Z10 当时未提交的 `game-matchday-b6.js` 等改动上跑；W1-Z10 提交为 `bd5ecf4` 后，在 HEAD `d3ba753` 加本路的测试文件上重跑整次读档测试，结果相同，5/5，峰值 RSS 2.42 GB；2007-205 的比赛日步骤要用到 b6）。** 五个存档都是 0 差异，不拼接：39/39 步认出，每步 pre、post 都相同，终点 0，两次调用 al = 1、0。`game-load-body.js` 和共享端口都没有改。

| 存档 | 差异 | 步骤 | 耗时 | 进程 RSS |
|---|---|---|---|---|
| 2003-221（222） | 0 | 39/39 | 15.0 s | 1.07 GB |
| 2003-240 | 0 | 39/39 | 16.2 s | 1.28 GB |
| 2004-005 | 0 | 39/39 | 16.2 s | 1.25 GB |
| 2007-205 | 0 | 39/39 | 16.3 s | 1.28 GB |
| 2023-017 | 0 | 39/39 | 16.9 s | 2.49 GB |

只报告、不计数的两项与 222 相同：`008ef950`、`00994f90` 两步的 ecx 不同（41 节：前者是静态函数，后者是 cdecl，都不读 ecx）。

**测试（`src/test/game-load-whole.test.js`）。** 改成对 `w1s_steps.js` 的 `saves()` 列出的每个存档各一项（与多存档测试同一个列表），标题用游戏日期（`save-dates.txt`），不出现存档名；没有快照的存档不列出，一个都没有时整项跳过。每个存档在自己的子进程里跑，`--src` 指向测试所在的 src（反向对照用副本时，副本里的端口生效）。结果 JSON 仍写在 `copy/game-oracle/w1n/whole-<存档>.json`。

**反向对照（scratchpad 里的 src 副本，`copy`、`tools` 链接回仓库）。** 在 `game-rules-files.js` 的 `007bff20`（赛事文件记录读取，222 走不到，见 42 节“not on 222”）返回前把记录 +4 的 u16 低位取反。整次读档测试：2003-221 照旧 0 差异、通过；2003-240 报 44 处，2004-005 报 44 处，2007-205 报 524 处，2023-017 报 412 处，四项都失败。未改动的工作区五项都通过。

**W1 验收数字（`tools/game-oracle/w1-acceptance.tsv`，只有日期、地址和计数）。** 分步运行（`w1s_steps.js --save`，每个存档一张 heavy.sh 票）每个存档 157 步，155 步 0 差异；另外 2 步在五个存档上都一样停下，都不是缺移植：

- `007b098b/0f000b30#2`：`007b0730` 经导入表的间接调用（`call [0x00ab51dc]`，CRT 函数），记录工具把导入存根地址当成了一步的被调函数。整步 J2 load 和整次读档里这次调用由 `007b0730` 的移植完成，整次检查覆盖了它。
- `0043cb80/00996260#2`：局域网广播，原版在 Unicorn 里也不运行（41 节，`gamevm.py` 的 SKIP）；替身登记在 `game-load-body.js`，不在 regAll 里，所以单独一步时停下。整次读档里由替身运行，pre、post 都相同。

**未做。**

- 2007-205 的结果依赖 W1-Z10 的 b6（`bd5ecf4`）；没有 b6 时，比赛日那一步停在 `0061c430` 的未移植函数（49 节），这一项不会通过。
- 整次检查覆盖了五个存档实际走的路径；`game-load-body.js` 里抛 Unported 的路径（某步失败的报错、网络客户端、注册表键）五个存档都没有走到。

**测试（工作区，各自经 `heavy.sh` 单独运行；峰值 RSS 为 `/usr/bin/time -l` 的值）。**

| 文件 | 结果 | 峰值 RSS |
|---|---|---|
| `game-load-whole.test.js`（五个存档） | 5 / 5 | 2.62 GB |
| 同上，植入 `007bff20` 的副本 | 1 过 4 败（只有 2003-221 通过） | 2.54 GB |
| `game-steps-multi.test.js` | 6 / 6 | 2.87 GB |
| `game-db.test.js` | 148 / 148 | 1.99 GB |
| `game-dbj2.test.js` | 27 / 27 | 1.37 GB |
| `game-dbj4.test.js` | 69 / 69 | 1.61 GB |

没有改共享端口，所以没有另跑其他腿测试。

**协调者复核补记（W1-V，12-18）：** 在隔离副本（HEAD 加本路的测试文件和验收表）里重跑整次读档测试，5/5 通过，峰值 2.66 GB。另植入一处只有其他存档走到的错误：`game-db-managers.js` 第 782 行计数加 1 改为加 2。结果 2003-221 照常通过，另外四个存档都报错。本路只改测试和验收表，没有改移植代码，所以没有另跑全量测试；同一基线的全量测试刚在 W2-MAP 复核里跑过（10,761 项通过，只有节奏测试受负载影响失败，单独重跑通过）。
