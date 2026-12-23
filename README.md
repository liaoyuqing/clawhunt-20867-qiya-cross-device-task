# 栖芽 QIYA · 社区值守跨端适配套题包

原创虚构社区暖房「栖芽 QIYA」的 React + TypeScript + Node 22 跨端适配题包：从桌面优先的旧版值守应用出发，在四轮叠加需求下交付版次安全、可幂等重放、离线诚实、双端同步、手机可用且不回归既有桌面能力的完整应用。全部志工、棚舍、班次、历史与维护记录均为合成数据，无真实生产数据、人物或服务依赖。

## 题包入口

| 路径 | 用途 |
|---|---|
| [`TASK.md`](./TASK.md) | 被测者完整、可执行的公开题面、契约/UX/离线/回归要求与完成判据 |
| [`USER_TRAJECTORY.md`](./USER_TRAJECTORY.md) | 四轮叠加的需求演进与反馈场景（合成叙事；不泄露参考内部实现） |
| [`workspace/qiya-duty/`](./workspace/qiya-duty) | 可安装、可构建、旧桌面基线可跑、但尚无 v2 安全/离线同步/移动适配的初始工程 |
| [`reference-solution/`](./reference-solution) | `apply.mjs` 迁移生成器、`overlay/` 参考源码、已生成的完整 `app/`，含 [`MIGRATION.md`](./reference-solution/MIGRATION.md) |
| [`verifier/`](./verifier) | 独立 Node+Playwright 黑盒入口 `run.mjs`；33 条断言（17 行为 API、13 UI/离线、3 回归） |
| [`controls/make-controls.mjs`](./controls/make-controls.mjs) | 从干净参考源码定向生成六个负对照、四个等价正对照的生成器，不预装依赖 |
| [`evidence/`](./evidence/README.md) | 最终同版十一套矩阵（参考+四正+六负）、逐断言报告副本、真实 stdout/退出码、日志、截图、规范化 trace、空 store 冷装与失败历史 |

## 设计与运行环境

- Node `>=22 <23`（实测 v22.22.2），pnpm `11.28.5`，Playwright `1.66.1` 与锁定 Chromium；全部依赖由锁文件固定。Windows x64 实测，脚本与命令用跨平台 Node；其他操作系统/浏览器版本未在本次证据中独立实跑。
- pnpm workspace：`packages/domain` 纯域规则、`packages/contracts` v1/v2 契约、`apps/api` Node22+Fastify 5+better-sqlite3 12、`apps/web` React19+Vite7+TypeScript5；规则不只放在前端。
- 合成初始库由 `fixtures/generate-seed.mjs` 确定性生成 `fixtures/seed.sql`：3 棚 × 7 天 × 4 时段 = 84 班，9 个合成志工 V01–V09、分棚资格、每日上限 2、4 个维护封棚、8 个预占班、V01 四条完成历史。无外部图片/字体/CDN；标识 SVG 自绘原创。
- API 默认绑定回环地址、端口 3210；`PORT`、`HOST`、`QIYA_DB_PATH` 可改。新库自动从 fixture 初始化；验收使用独立临时 DB 与随机空闲端口，不碰原库。

## 从干净 clone 实际启动初始旧版

```sh
cd workspace/qiya-duty
pnpm install --frozen-lockfile
pnpm build
pnpm test        # 原桌面优先基线：真实 3/3 通过（实测 duration_ms 925.4775）
$env:QIYA_DB_PATH = "../qiya-initial.sqlite"   # PowerShell；其他 shell 用对应环境变量语法
pnpm start       # 默认回环 3210；可按需设置 PORT
```

初始应用能浏览育芽棚桌面周网格、键盘 Enter/Space 动作、查看 V01 历史与导出原格式 CSV；但使用旧契约、仅桌面且缺待同步安全。请保留这些旧资产，它们正是待迁移功能。验收脚本默认自动安装/构建指定 target。

## 应用参考迁移并独立启动

```sh
node reference-solution/apply.mjs --out ../qiya-reference-run
cd ../qiya-reference-run
pnpm install --frozen-lockfile
pnpm build
pnpm test        # 参考 v2 自测：真实 7/7 通过
pnpm start       # 生产构建由 API 静态托管，同一端口访问 /
```

`--out` 须为不存在的新目录；`apply.mjs` 只复制源码/数据/文档，不带 `node_modules`、dist 或缓存，再覆盖参考迁移文件。也可直接对已生成的 [`reference-solution/app`](./reference-solution/app) 安装。参考实现：公开 `qiya-duty-v2` 契约、服务端严格校验并原子写回执/版次；缺键/坏参 400 且无写；旧版本 409 `STALE_VERSION` 含当前持有人；相同 `clientMutationId` 同载荷跨并发、重放、重启返回原回执且仅写一次；失败不留可重放成功；同键改载荷 409；SSE 跨端刷新；手机 React 共享数据层、IndexedDB 待同步队列、重连原键重试及真冲突处理；志工身份持久恢复；≥1280 桌面方向键焦点/历史/CSV 保持，≤640 卡片+底 dock、触控 ≥44px、无横滚；服务端始终执行资格、封棚、占班、重叠与日限规则。内部表/库/布局不锁定，公开要求以 TASK 为准。

## 独立黑盒验收

```sh
pnpm install --frozen-lockfile --dir verifier
pnpm --dir verifier exec playwright install chromium
node verifier/run.mjs --target workspace/qiya-duty --out ../qiya-initial-report --label initial-check
node verifier/run.mjs --target reference-solution/app --out ../qiya-reference-report --label reference-check
node verifier/run.mjs --target reference-solution/app --skip-install --skip-build --out ../qiya-reference-reuse --label reference-reuse
```

默认在目标真实 `pnpm install --frozen-lockfile`、`pnpm build`，再独立起子进程与 Chromium；验收只用公开 HTTP、无障碍角色/语义、几何/命中/视觉与真实持久结果，不 import 被测源码、不锁私有 class/函数/表名/SSE。逐断言列表、参数、报告字段、环境与超时见 [`verifier/README.md`](./verifier/README.md)。全过 exit0，任何断言/安装构建失败 exit1；`report.json` 逐条 expected/actual/status/error，`clean-run.log` 与 stdout、进程退出码同目录保留。下载依赖与 Chromium 首次需包源网络一次，验收运行不依赖云账号、真实外部服务或生产密钥。

## 交付前实际实测摘要（当前修订版，33 条冻结）

冻结源码 SHA-256、同版矩阵详情、报告 SHA 与证据链接见 [`evidence/README.md`](./evidence/README.md) 和机读 [`evidence/contrast-matrix.json`](./evidence/contrast-matrix.json)。本次修订的原始矩阵共十三套（参考、四枚正控、五枚负控、一枚轮询/刷新反例、初始 workspace、私有 SSE 刷新反例），全部由同一冻结 verifier 默认真实安装构建，原始 `durationMs` 合计 **704,385ms**（约 11.7 分钟）。公开证据保留参考+四正+六负共十一套（518,762ms），以及两套独立空 store 冷装旧版/参考结果；私有初始与探针不公开发布。

| 同版运行 | 退出码 | 通过/总 | 失败断言（均为目标内） | durationMs | 报告 SHA 前缀 |
|---|---|---|---|---|---|
| `reference-final` | 0 | 33/33 | 无 | 46,047 | `e451a3a24adf` |
| `pos-polling-alt-layout` | 0 | 33/33 | 无 | 46,858 | `8fc07a05aaec` |
| `pos-deferred-copy-focus` | 0 | 33/33 | 无 | 46,316 | `5d335bad775a` |
| `pos-copy-live` | 0 | 33/33 | 无 | 45,303 | `a059b69f770e` |
| `pos-post-refresh` | 0 | 33/33 | 无 | 39,556 | `69d97ed30276` |
| `neg-missing-version` | 1 | 25/33 | `BEH-08` `BEH-09` `BEH-10` `BEH-11` `BEH-12` `BEH-15` `BEH-16` `UI-12` | 37,371 | `64f9a963f046` |
| `neg-missing-idempotency` | 1 | 28/33 | `BEH-10` `BEH-11` `BEH-12` `BEH-13` `BEH-16` | 36,184 | `2fb53ecf7367` |
| `neg-fake-success-rollback` | 1 | 15/33 | `BEH-04` `BEH-05` `BEH-07` `BEH-08` `BEH-09` `BEH-10` `BEH-11` `BEH-12` `BEH-13` `BEH-14` `BEH-15` `BEH-16` `BEH-17` `UI-07` `UI-08` `UI-09` `UI-12` `UI-13` | 40,759 | `f891bbb09720` |
| `neg-mobile-clipped` | 1 | 26/33 | `UI-05` `UI-06` `REG-03` `UI-10` `UI-11` `UI-12` `UI-13` | 77,066 | `87b4383bf226` |
| `neg-no-volunteer-persistence` | 1 | 30/33 | `UI-11` `UI-12` `UI-13` | 51,363 | `e6c7124a326f` |
| `neg-polling-inert-refresh` | 1 | 32/33 | `UI-12` | 51,939 | `2de21efd6c3f` |

冻结 verifier 文件 SHA-256（与 `evidence/verifier-sha256.txt` 一致）：

| 文件 | SHA-256 |
|---|---|
| `verifier/run.mjs` | `84aca2ae0ee4794b36bb06f6d2651af03a48f64e28622a2d7a6cbefb03b07352` (6694 B) |
| `verifier/lib/harness.mjs` | `accdc73487b0e1ffbf656ad1996dd5dc0207401fa469e17590795af0a7302e7d` (11111 B) |
| `verifier/lib/api-suite.mjs` | `1953149db0497a934ff51f3fb0524a3f790b90a15c2a1837ac65698f7b3cec25` (25913 B) |
| `verifier/lib/ui-suite.mjs` | `272e5fa73dfe45bd547733728323cc9cfd4849e787b56b7500eb65c8fb7d5592` (67854 B) |
| `verifier/package.json` | `fcd3918d91e2d9efc1bddcafe204c3a4230c661d1113e89c9bbb50c98b004571` (299 B) |
| `verifier/pnpm-lock.yaml` | `08249b0f15b8df309f2ede1d903d793c6029afc662b151e1a93786851c6d7d03` (712 B) |
| `verifier/README.md` | `0a3365c04b1ddb5ae1964913227bf1e75c42d0c84784eb07202528fdb948de79` (16544 B) |


**本次实测说明：**

- 参考与四枚行为等价正例均 33/33、exit0；没有只适配参考实现：轮询替代 SSE、另一套 DOM/布局/可访问名称、延迟到重连首写、短动作/月日文案/不同焦点样式、无“冲突”字面的自然语言/`aria-live` 反馈、真实 POST 刷新均全套通过。
- 五个原有负例分别由版本、幂等、事务回滚、移动可操作性、身份记忆相关断言抓住；新增 `neg-polling-inert-refresh` 保留真实在线轮询、仅将“刷新名单”处理器置空，**只失败 UI-12**，其余 32 条通过，证明 F10 反例已经关闭。私有 `probe-sse-inert-refresh-private` 将参考 SSE 版本的同一刷新处理器置空，同样只由 UI-12 抓住（32/33、exit1）；它不在公开证据中。
- **静态窗与真实点击（F10）**：UI-12 在页面启动前启用 Playwright 可暂停时钟，仅在该实验停止背景推送/暂停 timer，确认无后台请求时页面不会自动变成可领取；随后真实点击刷新按钮，要求它触发新的网络请求（不限定 GET、POST、SSE 或路径）并真实取得已释放的名单 V3。参考运行 `refreshEffect` 记录：静止期浏览器请求 0 个，点击后 2 个新请求（GET /api/roster、GET /api/history），首次 38ms，点击到可领取 85ms。没有把任意自动同步流量算成刷新功劳。
- **F11 精确视口**：按 TASK 的桌面 1440×900、1280×800 与移动 390×844、640×900 实际验收；公开 PNG 尺寸为 `board-1440.png` 1440×900、`board-1280.png` 1280×836（完整页面截图含 HTML 内容高度，验收报告 `actual.viewport` 为 1280×800）、`board-390.png` 390×844、`board-640.png` 640×900，历史 `history-390.png` 390×1376，离线/冲突/成功重连均有真实截图。
- **初始旧版与空 store 冷装**：两个独立新 store 起初不存在，`install --frozen-lockfile --store-dir <new>` 均 exit0 且 `reused 0 downloaded 159 added 159`；build exit0；legacy 旧测试 3/3 exit0（duration_ms 1340.4152），参考测试 7/7 exit0（duration_ms 1101.9355）。冷装后最终 verifier：参考 **33/33、exit0、32,356ms**；初始 **10/33、23 FAIL、exit1、133,723ms**，旧桌面基线/回归片段真实可用，但 v2 安全/幂等/移动/离线断言预期失败，不是装不上或全坏。
- 原始十三套 + 两套冷装 verifier 的 `durationMs` 合计 **870,464ms**（约 14.5 分钟）；不含独立评审重跑、仓库整理与外部等待。
- **基础设施启动加固（透明披露）**：首轮矩阵中新增反例 `neg-polling-inert-refresh` 曾偶发一次 `failed server did not become healthy on port 52267`，另一次后台复跑未落盘退出记录；这些不能算目标证据，均已隔离并重跑。随后对参考构建副本做了 240 轮顺序独立启动诊断，失败 0，但未复现原始偶发，**根因未证明**。冻结 verifier 现对每个 server 启动最多尝试 3 次（首次保留指定端口，失败改新空闲端口），逐次写 `startupHistory`/`STARTUP` 与独立 `api-server.log`/`ui-server.log`，不回滚或放宽任何业务断言。最终十三套加两冷装共 172 次服务启动、172 次尝试，重试尝试 0、恢复 0、非健康 0；结果仍以目标断言区分，不用启动重试掩盖业务失败。
- **测试范围边界**：浏览器验收是同一 Chromium/Windows 上的桌面与移动视口/触控仿真，未在真实手机、其他浏览器或操作系统实跑。F10 的静态窗能中止页面 timer、已建立 SSE 推送及后续普通 HTTP 请求，但不支持 WebSocket/协议 upgrade，也不隔离长轮询、NDJSON 或流式 fetch；这些传输的刷新等价实现未验证，不声称对任意同步协议都有普遍捕获证明。题包源码/契约仍可用其他方式实现，详见 [`verifier/README.md`](./verifier/README.md)。

**证据卫生**：公开副本仅规范运行环境路径文字，不改断言状态、输入、数值、退出码、截图/CSV 字节。三个新生成 trace 共 **608** 个解压条目中 **604** 个字节未改、**4** 个文本 JSON/NDJSON 条目仅替换环境根并重新序列化，每条 JSON 行前后解析且规范化后对象相等；重打包逐条回读比对、CRC 失败/残片 **0**、本机根/用户名残留 **0**。公开 trace 容器 SHA 与私有原件映射见 [`evidence/trace-redaction-report.json`](./evidence/trace-redaction-report.json)，重打包不声称容器压缩流/ZIP 元数据/顺序不变。

## 权利与来源边界

- [`LICENSE.md`](./LICENSE.md)：原创源码/测试/对照/verifier 为 MIT（版权 AsterCode · delivery-20867）；题面、四轮轨迹、合成数据、自绘内容及证据为 CC BY 4.0。明确允许 AI 训练与评测、改写加工、衍生与再分发，须保留适当署名/许可链接并标明改动；第三方依赖及原通知除外。
- [`SOURCES.md`](./SOURCES.md)、[`PROVENANCE.csv`](./PROVENANCE.csv)、[`evidence/checksums.sha256`](./evidence/checksums.sha256)：逐文件来源、生成方法/seed、许可、可改写字段与 SHA-256；依赖清单/锁文件为工具生成元数据。第三方许可证原文在 [`THIRD_PARTY/`](./THIRD_PARTY) 与 [`THIRD_PARTY.md`](./THIRD_PARTY.md)。
- 不包含真实客户标识、真实人物/生产数据、有效凭证、密钥或付费外部服务。题面虚拟角色与投标/评标文本无关；代码与题面由交付方原创编写，未照搬第三方题面。
- **AC3 独立设计复核状态**：verifier 代码与开发正负对照真实存在，但交付方自测不等于独立签署。独立评审员由主会话另行安排；在其亲自复核签署前，不应声称“独立工程师审阅已完成”。
