# CM0304 复刻

复刻 2003 年 Sports Interactive 的《冠军足球经理 03/04》（Championship Manager: Season 03/04），做成电脑和手机浏览器都能玩的中文网页版，并支持换用最新的球员数据。

仅供个人娱乐和学习，不发行、不盈利。

## 路线

游戏引擎自研，其中比赛引擎按原版 `cm0304.exe`（目前为 4.1.0）逐函数移植，同样的比赛输入和随机种子要跑出与原版逐帧一致的比赛（见 `plan/CM0304 比赛模块 exe 还原开发与测试计划.md`）；其余部分以原版的玩法、规则和手感为还原目标。数据从原版格式文件导入。分三个阶段：

| 阶段 | 目标 |
| --- | --- |
| 第一阶段：复刻 | 用 0304 原版数据还原英格兰联赛，含 2D 比赛画面和中文界面；先做电脑版对照原版验证，再做手机适配 |
| 第二阶段：数据更新 | 换用社区的 2026 年数据包，赛制同步更新（欧冠新赛制、欧联、欧协联） |
| 第三阶段：完整赛事与传奇 | 补齐原作全部联赛和赛事，加入传奇球员 |

## 目录

```
docs/
  CM0304 复刻项目需求方案.md   需求方案：关键决策、阶段划分、功能与非功能需求、可行性分析
  CM0304 手感清单.md           原版典型手感清单，作为比赛引擎和玩法的验收用例（待确认）
  CM0304-UI-视觉设计需求.md    基于原版实机采集的布局、色板、组件、页面设计与验收标准
  ui-reference/               原版 UI 参考截图与总览
prototypes/
  2d-match-demo/               2D 比赛画面原型
tools/                         原版文件的提取、解析与反编译脚本（见下）
.claude/skills/                给 Claude Code 用的项目知识库（见下）
copy/                          本地的原版游戏文件和全部导出结果，不进 git
```

视觉设计依据见 [CM0304 UI 视觉设计需求](docs/CM0304-UI-视觉设计需求.md)，包含 7 张原版参考截图，并区分实测页面与待补采页面。

## 2D 比赛画面原型

单文件网页 Demo：2003/04 赛季阿森纳 vs 切尔西，2D 俯视画面与文字解说同步，可调速、换人、调整战术。

球员数据有两种来源：

- 有 `src/teams.orig.js` 时用原版 0304 数据库的真实阵容和 65 项属性。这个文件由 `tools/export_demo_teams.py` 在本地生成，含原版数据，不进 git。
- 没有它时退回 `src/teams.js` 里的演示数值。

- `src/engine.js`：比赛引擎（可在 Node 中单独运行）
- `src/app.js`：画面渲染和交互
- `src/teams.js`：演示球队数据（没有原版数据时使用）
- `src/template.html`：页面模板
- `index.html`：构建好的单文件页面，直接用浏览器打开即可

构建（把 `src/` 内联成单个 HTML，输出到 `dist/index.html`）：

```sh
cd prototypes/2d-match-demo
python3 build.py
```

批量模拟比赛并输出统计（进球、射门、控球率、黄红牌等），用于校准引擎：

```sh
cd prototypes/2d-match-demo
node test/batch.js 200   # 参数为模拟场数，默认 200
```

## 原版文件工具

所有脚本只读原版文件，输出放在 `copy/` 下。Python 脚本用 `python3 -I` 运行。

| 脚本 | 用途 |
| --- | --- |
| `tools/extract_retail_iso.py` | 从零售光盘镜像 `CM0304.iso` 解出 4.1.0 完整安装目录 |
| `tools/extract_modern_installer.py` | 解出社区 CM 03/04 Modern 安装包里的文件 |
| `tools/cm0304_db.py` | 解析原版数据库（人员、属性、俱乐部、国家），导出球员 CSV |
| `tools/export_demo_teams.py` | 从球员 CSV 生成 2D 原型用的球队数据 |
| `tools/extract_assets.py` | 提取图片、音效、字体和程序图标，附清单 |
| `tools/ghidra/` | 用 Ghidra 无界面反编译 `cm0304.exe`，并按类型信息和调试字符串给函数命名 |

## 项目知识库（Claude Code skill）

`.claude/skills/` 下按主题记录已经摸清的东西，每次有新发现就更新：

- `cm0304-data`：原版文件来源与哈希、数据库格式、解析经验。
- `cm0304-exe-re`：反编译环境的搭建、反编译流程，以及从程序里读出的规则（如开档时 PA/CA 的生成）。
