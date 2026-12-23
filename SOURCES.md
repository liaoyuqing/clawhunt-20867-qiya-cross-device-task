# 来源、生成与授权记录（SOURCES）

**交付身份：** AsterCode · delivery-20867。本包为 ClawHunt #20867 / 客户代发 #11854 的原创交付；品牌「栖芽 QIYA」、棚名、志工姓名、资格、班表、维护记录、历史与四轮反馈口吻皆由交付作者从零设计并用合成数据构造。未复制任何真实客户内部资料、生产数据库、真实人名清单、受版权保护的题包、网页模板或他人测试套件。无真实凭据、密钥、隐私或个人信息；若名称与现实中的人或组织重名，纯属虚构。

## 1. 逐文件校验与许可清单

- `PROVENANCE.csv` 覆盖仓内除自身和 `evidence/checksums.sha256` 外的所有普通文件；路径为 POSIX `/`，SHA-256 是该文件实际字节的计算值，`bytes` 为实际字节数。例外原因：校验和清单要包含 CSV 本身，不能自引用；CSV 写自身哈希会形成不可满足的自引用。
- `evidence/checksums.sha256` 记录除自身以外全部文件（含 `PROVENANCE.csv`），格式为 64 位小写 SHA-256、两个空格、仓库相对路径。清单自身、交付工作根的原始草稿/审阅记录不列其中；工作根 `HANDOFF.md` 记录交付正文/资产/原始运行目录等字节哈希。
- 重复校验：仓库根用 GNU `sha256sum -c evidence/checksums.sha256`，或任意 SHA-256 工具逐行比对。若把本快照当作验收证据，请记录 Git 短提交并保留任何后续变更说明；改写会改变哈希。
- 列：`path,sha256,bytes,source,generation,license,modifiable,notes`。`modifiable=yes` 表示许可允许修改或衍生，不表示可以删除原始证据或冒称作者；派生的编辑请另存并标明更改，原证据保留或如实脱敏。

## 2. 原创代码、文档与许可（MIT / CC BY 4.0）

| 类别 | 路径 | 来源与生成方法 | 许可/可改 |
|---|---|---|---|
| 题面与叙事 | `TASK.md`、`USER_TRAJECTORY.md`、根 `README.md`、本文件、许可说明文档 | 从中标行为承诺与本题设计原创撰写；四轮轨迹是合成用户反馈，非真实访谈或自动采集日志 | CC BY 4.0；可改写并保留署名、标明变更 |
| 初始桌面工程 | `workspace/qiya-duty/` 源码、旧测试、构建配置、锁文件 | 交付期间从零编写的 React+TS+Vite v1.4 与 Fastify/SQLite API；旧版有意可运行但无 v2 安全/移动适配；未复制既有生产工程 | 源码 MIT；锁文件为 pnpm 生成元数据，依赖许可见第3节；AI训练评测允许 |
| 参考实现 | `reference-solution/overlay/`、`apply.mjs`、生成的 `app/`、`README.md`、`MIGRATION.md` | 原创迁移补丁；`app/` 是 `apply.mjs` 从初始工程加 overlay 的实际物化快照；动态回执时间只运行时生成 | MIT；可改写、衍生、训练；须保留通知 |
| 独立 verifier | `verifier/` 原创脚本、锁文件与说明（第三方依赖见第3节） | 从零编写；只用 Node 内置模块、Playwright 公开 API 与本包自己的 `LocalProxy`，不导入被测源码或外部测试模板 | 原创代码/说明 MIT；锁文件为生成元数据；可改写/再分发保留署名 |
| 对照生成器 | `controls/make-controls.mjs` | 原创脚本，运行时在仓库外全新目录生成六个定向残缺/规避反例与四个行为等价正例（轮询/不同布局、延迟首写/短文案/焦点样式、自然语言与 aria-live 反馈、POST 刷新）。生成物不提交；只提交其真实运行报告副本 | MIT；生成反例可用于评测/训练（有意错误，不是推荐答案） |
| 原创标志 | `assets/qiya-mark.svg` | 手写几何路径/渐变自绘 SVG（暖光圆、新芽、苗床弧线、光点），无外部图片或字体；仅品牌说明装饰 | CC BY 4.0；可改写/衍生（保留署名及变更，不暗示作者背书） |
| 实测证据 | `evidence/`（机读矩阵、报告/日志副本、截图/CSV/trace、历史记录） | 本次冻结 verifier 同版十一套公开矩阵（参考+四枚正对照+六枚负对照）及两套独立空 store 冷装复验的真实产物；原始私有矩阵另含非冷初始与 SSE 刷新探针共十三套，均逐次报告启动历史；三个公开 trace ZIP 在独立副本上仅对解码字符串里的环境根规范化后重打包（608 条目中 4 个文本条目变更、604 个解压字节未改、CRC/残留0，逐条回读与 JSON 语义检查通过）；文本日志同理只规范化环境路径；trace 新旧容器哈希与统计见 `evidence/trace-redaction-report.json`；证据整理不含独立评审签署 | CC BY 4.0；可引用/改写分析并保留署名、标明改动；原始记录不进仓库 |
| 工具生成索引/配置 | `THIRD_PARTY.md`、`.gitignore` 等 | 扫描已安装依赖的许可证字段、原通知列表；构建设计配置 | 原创整理部分 CC BY 4.0/MIT；第三方原通知除外 |

### 合成数据固定法与种子

- 脚本：`workspace/qiya-duty/fixtures/generate-seed.mjs`；参考工程的 `fixtures/generate-seed.mjs` 与 `fixtures/seed.sql` 随 `reference-solution/app` 同源生成（overlay 不重复放原始 fixture）。命令（对应工程根）：`node fixtures/generate-seed.mjs workspace` 或 `node fixtures/generate-seed.mjs reference`，写 `fixtures/seed.sql`。
- **Seed ID：`QIYA-SEED-2026-12-A`**。不是抽取真实数据的随机样本；无真随机时间/联网熵。固定枚举：日期 D1=2026-12-28至D7=2027-01-03；每棚每日四时段 P1 08–11、P2 11–14、P3 14–17、P4 17–20；棚 S1 育芽棚 / S2 观叶棚 / S3 越冬棚；班次 ID `S#-D#-P#`，首轮84班。
- 志工（虚构植物意象命名，非真人）：V01 林禾（S1,S2；历史4条）、V02 苏满（S1,S2,S3；历史2条）；V03 青栀（S2,S3）、V04 麦冬（S1）、V05 白榆（S1,S3）、V06 南星（S2）、V07 松萝（S3）、V08 云实（S1,S2）、V09 山奈（S2,S3）。所有志工默认每日上限2。
- 维护封闭4班：S3-D3-P3/P4（越冬棚夜班前例行检修）、S2-D5-P1（观叶棚补光灯维护）、S1-D7-P4（育芽棚育苗盘消毒）。预占8班 holder/version=2：S2-D2-P1→V03、S3-D1-P1→V05、S3-D4-P2→V02、S1-D3-P3→V04、S2-D5-P3→V03、S1-D4-P1→V04、S3-D6-P1→V05、S2-D6-P3→V03；其余开放班 version=1。无真实维护工单或真实占用。
- V01 四条、V02 两条已完成历史：日期、棚、时段、3小时、`completed`、带 `+08:00` 的完成时间是脚本固定行。它们只是题面时间设定；动态验收回执时间是运行时真实 UTC ISO，不预造。
- `fixtures/seed.sql` 是脚本确定性输出；variant `workspace` 初版129行（含注释/事务包装），`reference` 增持久幂等回执表并初始化空表。SQL 可由脚本在同版本逐字节重现；SQLite 运行时基于临时库副本建/改，不提交运行态 DB。

### 参考实现与验收代码来源边界

- `domain` 规则原创；初始桌面 v1.4 模块接口/数据形状是本题起点。参考迁移实现 v2、事务化条件更新、服务端持久回执、SSE、IndexedDB 队列、响应式布局；题目要求以 TASK 为准，不泄露参考内部结构给被测者。
- `verifier` 用公开 HTTP 与浏览器行为；不 import 参考/初始源码，不锁私有类名、表名、函数名或同步方案。断言的合成数据期望来自初始种子与 TASK 契约。Playwright 是第三方工具，并未直接复制其示例测试。
- 对照源码由生成器对参考副本施加指定缺陷/替换（详见 `verifier/README.md`），仅用于确认区分力；四枚正对照的轮询/不同 DOM/可访问名称来源、延迟首写/短动作文案/月日/焦点样式、无“冲突”字面的语义告警与 aria-live、真实 POST 刷新是等价改写且全套 33/33；五个原有反例各有目标失败断言；第六枚 neg-polling-inert-refresh 保留真实轮询仅置空刷新 handler，被唯一目标 UI-12 抓住，是有意错误实现，不是推荐答案。
- r3 的 verifier 从独立评审 F10/F11 反例继续修订：控制真实点击刷新与背景推送/时钟的因果、按 TASK 精确视口验收、新增轮询/置空刷新负例与保留四枚正例；具体口径见 verifier/README.md 与 evidence/development-history.md。首轮启动偶发不能当目标失败证据，根因未证明；冻结版仅增加最多 3 次有界启动尝试与 startupHistory/STARTUP/分开日志，业务断言不放宽，最终代理/冷装逐次记录公开。F10 对 WS/upgrade、长轮询、NDJSON/流式 fetch 无覆盖声明。
- 开发中使用 AI 编程代理协助编写与执行；所有获交付源码、实际测试输出、退出码、截图与 trace 均来自本工作会话真实操作，没有伪造签署、客户回复、评审或云端成交。历史失败与旧 verifier 报告在 `evidence/history/`，仅最终同一 verifier 矩阵作最终判据。

## 3. 第三方软件、许可证据与来源

- 依赖来源：npm registry 镜像 `https://registry.npmmirror.com/`（公开包），版本由 `workspace/qiya-duty/pnpm-lock.yaml`、`verifier/pnpm-lock.yaml` 与各自 `package.json` 锁定；pnpm 11.28.5 / Node 22.22.2 工具链本身不随仓库再分发。安装脚本白名单仅 `better-sqlite3`、`esbuild`（见 `pnpm-workspace.yaml` 的 `allowBuilds`）。
- 直接运行/构建包包括 React 19.1.1、react-dom 19.1.1、Vite 7.1.3、@vitejs/plugin-react 5.0.0、TypeScript 5.9.2、Fastify 5.6.0、zod 3.25.76、better-sqlite3 12.11.1 及锁定的传递依赖；verifier 固定 Playwright 1.66.1（本次 Windows 下载/使用 Chromium 1260 与 headless shell，二进制一般不提交，不在此重新分发）。完整版本以两个锁文件与清单为准。
- **161 个已安装第三方包、163 份原始通知文本**收集在 `THIRD_PARTY/<scope__name@version>/<原文件名>`；`THIRD_PARTY.md` 逐包列版本、package.json 许可证标识与原文相对链接。第三方文件保持原字节未改写，适用各自原许可证；不是 AsterCode 的 MIT/CC BY 作品，不能再许可为题目版权。
- `@esbuild/win32-x64@0.25.12` 与 `abstract-logging@2.0.1` 包元数据均为 MIT，但安装包未附 LICENSE 文件；清单如实标 `none bundled`，不编造原文。其余包保留其 LICENSE/README 等原通知。完整上游版权/作者/条件见对应文件；工具/插件仅构建/测试用途，不意味着其作者为本交付背书或参与贡献。
- 未包含客户名单、真实凭据、真实用户数据、生产密钥或收费外部 API。题面志愿者、棚舍、历史与四轮反馈均虚构/原创合成；实际回执、时间戳、测试证据是本次真实本机生成。公开证据副本按 `evidence/redaction.md` 脱敏，原始未脱敏日志不进仓库。

### AI 训练、评测、改写与再分发许可摘要（详见 LICENSE.md）

- AsterCode 原创源码、旧版/参考实现、verifier、对照生成器与测试材料：**MIT**，允许使用、复制、修改、合并、发布、分发、再许可与销售，保留版权和许可通知；按“现状”提供、无担保。
- 题面、四轮轨迹、合成数据、自绘标志、原创文档与证据整理：**CC BY 4.0**，明确允许为 AI 训练、评测、改写加工、衍生与再分发；须适当署名、提供许可链接并标明是否/如何修改，不附加法律限制条款。
- 第三方包与通知按各自原许可，不适用上述 MIT/CC BY 再许可。证据脱敏仅替换环境路径等非断言字段，规则见 `evidence/redaction.md`；取证/改写的证据保留原成品/verifier 源码哈希和变更说明。

## 4. 审计入口

`README.md`（运行）、`TASK.md`（公开要求）、`USER_TRAJECTORY.md`（四轮演进）、`LICENSE.md`（权利边界）、`THIRD_PARTY.md`（包许可证索引）、`PROVENANCE.csv`（逐文件）、`evidence/README.md`（最终同源矩阵与实测说明）、`evidence/redaction.md`（脱敏规则）、`evidence/contrast-matrix.json`（机读结果/哈希）。