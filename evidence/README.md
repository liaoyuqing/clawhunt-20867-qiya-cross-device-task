# 实测证据索引（r3 修订，同版 33 条冻结）

本目录是冻结 verifier、参考实现与对照的**真实执行产物副本**，不是手填结果表。每个 case 由公开入口独立启动 API/Chromium，使用临时 SQLite、随机空闲回环端口、自己的日志与输出目录；原始私有记录保存在交付工作根 `runs/`，不进公开仓库。公开副本只规范环境路径与重打包 trace，规则见 [redaction.md](./redaction.md) 与 [trace-redaction-report.json](./trace-redaction-report.json)。机读总索引：[contrast-matrix.json](./contrast-matrix.json)。

## 1. 冻结 verifier 源码

运行后未再改可执行代码；下列哈希与 [verifier-sha256.txt](./verifier-sha256.txt) 一致。r3 修复 F10/F11 并加入有界启动重试记录；33 条断言为 API 17 + UI/离线 13 + 回归 3。

| 文件 | 字节数 | SHA-256 |
|---|---|---|
| `verifier/run.mjs` | 6694 | `84aca2ae0ee4794b36bb06f6d2651af03a48f64e28622a2d7a6cbefb03b07352` |
| `verifier/lib/harness.mjs` | 11111 | `accdc73487b0e1ffbf656ad1996dd5dc0207401fa469e17590795af0a7302e7d` |
| `verifier/lib/api-suite.mjs` | 25913 | `1953149db0497a934ff51f3fb0524a3f790b90a15c2a1837ac65698f7b3cec25` |
| `verifier/lib/ui-suite.mjs` | 67854 | `272e5fa73dfe45bd547733728323cc9cfd4849e787b56b7500eb65c8fb7d5592` |
| `verifier/package.json` | 299 | `fcd3918d91e2d9efc1bddcafe204c3a4230c661d1113e89c9bbb50c98b004571` |
| `verifier/pnpm-lock.yaml` | 712 | `08249b0f15b8df309f2ede1d903d793c6029afc662b151e1a93786851c6d7d03` |
| `verifier/README.md` | 16544 | `0a3365c04b1ddb5ae1964913227bf1e75c42d0c84784eb07202528fdb948de79` |

## 2. 同版矩阵（默认 install + build）

每条断言逐项 status/expected/actual/error/durationMs 在下列报告内；`stdout.log` 是真实子进程 stdout（UTF-8 规范化保存），`process-exit.txt` 是外层实际退出码，`clean-run.log` 是运行摘要并含 `STARTUP` 统计。公开证据保存参考+四枚正对照+六枚负对照共十一套；原始矩阵另有私有 `initial-workspace` 与 `probe-sse-inert-refresh-private`，输出不进本目录。

| 运行 | 用途/期望 | exit | 通过/总 | durationMs | 失败断言 | 证据 |
|---|---|---|---|---|---|---|
| `reference-final` | 参考实现（完整迁移） | 0 | 33/33 | 46,047 | 无 | [report](./final/reference-final/report.json)、[clean-run](./final/reference-final/clean-run.log)、[stdout](./final/reference-final/stdout.log)、[stderr](./final/reference-final/stderr.log)、[exit](./final/reference-final/process-exit.txt) |
| `pos-polling-alt-layout` | 等价正例：在线轮询、另一套 DOM/布局/可访问名称 | 0 | 33/33 | 46,858 | 无 | [report](./controls/pos-polling-alt-layout/report.json)、[clean-run](./controls/pos-polling-alt-layout/clean-run.log)、[stdout](./controls/pos-polling-alt-layout/stdout.log)、[stderr](./controls/pos-polling-alt-layout/stderr.log)、[exit](./controls/pos-polling-alt-layout/process-exit.txt) |
| `pos-deferred-copy-focus` | 等价正例：联网后首次发送、短动作/月日文案、不同焦点样式 | 0 | 33/33 | 46,316 | 无 | [report](./controls/pos-deferred-copy-focus/report.json)、[clean-run](./controls/pos-deferred-copy-focus/clean-run.log)、[stdout](./controls/pos-deferred-copy-focus/stdout.log)、[stderr](./controls/pos-deferred-copy-focus/stderr.log)、[exit](./controls/pos-deferred-copy-focus/process-exit.txt) |
| `pos-copy-live` | 等价正例：自然语言反馈 + aria-live，不含“冲突”字面 | 0 | 33/33 | 45,303 | 无 | [report](./controls/pos-copy-live/report.json)、[clean-run](./controls/pos-copy-live/clean-run.log)、[stdout](./controls/pos-copy-live/stdout.log)、[stderr](./controls/pos-copy-live/stderr.log)、[exit](./controls/pos-copy-live/process-exit.txt) |
| `pos-post-refresh` | 等价正例：按钮触发真实 POST 刷新端点 | 0 | 33/33 | 39,556 | 无 | [report](./controls/pos-post-refresh/report.json)、[clean-run](./controls/pos-post-refresh/clean-run.log)、[stdout](./controls/pos-post-refresh/stdout.log)、[stderr](./controls/pos-post-refresh/stderr.log)、[exit](./controls/pos-post-refresh/process-exit.txt) |
| `neg-missing-version` | 缺 expectedVersion 条件守卫 | 1 | 25/33 | 37,371 | `BEH-08` `BEH-09` `BEH-10` `BEH-11` `BEH-12` `BEH-15` `BEH-16` `UI-12` | [report](./controls/neg-missing-version/report.json)、[clean-run](./controls/neg-missing-version/clean-run.log)、[stdout](./controls/neg-missing-version/stdout.log)、[stderr](./controls/neg-missing-version/stderr.log)、[exit](./controls/neg-missing-version/process-exit.txt) |
| `neg-missing-idempotency` | 缺持久幂等回执/重放 | 1 | 28/33 | 36,184 | `BEH-10` `BEH-11` `BEH-12` `BEH-13` `BEH-16` | [report](./controls/neg-missing-idempotency/report.json)、[clean-run](./controls/neg-missing-idempotency/clean-run.log)、[stdout](./controls/neg-missing-idempotency/stdout.log)、[stderr](./controls/neg-missing-idempotency/stderr.log)、[exit](./controls/neg-missing-idempotency/process-exit.txt) |
| `neg-fake-success-rollback` | 伪成功且失败不回滚 | 1 | 15/33 | 40,759 | `BEH-04` `BEH-05` `BEH-07` `BEH-08` `BEH-09` `BEH-10` `BEH-11` `BEH-12` `BEH-13` `BEH-14` `BEH-15` `BEH-16` `BEH-17` `UI-07` `UI-08` `UI-09` `UI-12` `UI-13` | [report](./controls/neg-fake-success-rollback/report.json)、[clean-run](./controls/neg-fake-success-rollback/clean-run.log)、[stdout](./controls/neg-fake-success-rollback/stdout.log)、[stderr](./controls/neg-fake-success-rollback/stderr.log)、[exit](./controls/neg-fake-success-rollback/process-exit.txt) |
| `neg-mobile-clipped` | 窄屏 overflow 裁掉手机可操作内容 | 1 | 26/33 | 77,066 | `UI-05` `UI-06` `REG-03` `UI-10` `UI-11` `UI-12` `UI-13` | [report](./controls/neg-mobile-clipped/report.json)、[clean-run](./controls/neg-mobile-clipped/clean-run.log)、[stdout](./controls/neg-mobile-clipped/stdout.log)、[stderr](./controls/neg-mobile-clipped/stderr.log)、[exit](./controls/neg-mobile-clipped/process-exit.txt) |
| `neg-no-volunteer-persistence` | 不记住所选志工，重开回到默认身份 | 1 | 30/33 | 51,363 | `UI-11` `UI-12` `UI-13` | [report](./controls/neg-no-volunteer-persistence/report.json)、[clean-run](./controls/neg-no-volunteer-persistence/clean-run.log)、[stdout](./controls/neg-no-volunteer-persistence/stdout.log)、[stderr](./controls/neg-no-volunteer-persistence/stderr.log)、[exit](./controls/neg-no-volunteer-persistence/process-exit.txt) |
| `neg-polling-inert-refresh` | 真实在线轮询正常、仅刷新按钮 handler 置空 | 1 | 32/33 | 51,939 | `UI-12` | [report](./controls/neg-polling-inert-refresh/report.json)、[clean-run](./controls/neg-polling-inert-refresh/clean-run.log)、[stdout](./controls/neg-polling-inert-refresh/stdout.log)、[stderr](./controls/neg-polling-inert-refresh/stderr.log)、[exit](./controls/neg-polling-inert-refresh/process-exit.txt) |

公开十一套 `durationMs` 合计 **518,762ms**；原始十三套合计 **704,385ms**。私有十三套中额外两例：
- `initial-workspace`：exit 1，10/33，142,312ms，失败 BEH-01, BEH-02, BEH-07, BEH-08, BEH-09, BEH-10, BEH-11, BEH-12, BEH-13, BEH-15, BEH-16, UI-02, UI-04, UI-05, UI-06, UI-07, UI-08, UI-09, REG-03, UI-10, UI-11, UI-12, UI-13；原始记录目录 `runs/r3-evidence/initial-workspace`，不公开复制。
- `probe-sse-inert-refresh-private`：exit 1，32/33，43,311ms，失败 UI-12；原始记录目录 `runs/r3-evidence/probe-sse-inert-refresh-private`，不公开复制。

环境由每份报告 `environment` 真实记录：Node `v22.22.2`、pnpm `11.28.5`、Playwright `1.66.1`、win32 x64。各报告含 `startupHistory`，公开与冷装聚合 172 次启动调用/172 次尝试，重试尝试 0、恢复 0、非健康 0。

**四枚等价正对照**：

- `pos-polling-alt-layout` 去掉 EventSource、改在线 220ms 轮询与另一套 DOM/类名/可访问名称；其余业务保持正确，全套 33/33。
- `pos-deferred-copy-focus` 断网时不先发、联网重连才首次发送原 `clientMutationId`；短动作/月日日期文案和 outline/box-shadow 焦点样式不同，仍诚实待同步、同键恰写一次并全套通过。
- `pos-copy-live` 用“名单已变化/当前实际持有人/当前版本”自然语言和 `aria-live` 呈现反馈并绑定刷新/重选操作，不出现“冲突”字面、不使用 `role=alert`；只用公开语义区即可验收。
- `pos-post-refresh` 用真实 `POST /api/refresh-state` 取代 GET 刷新，由点击触发因果网络请求并实际取得释放后的名单；不锁方法/路径。

**六个负对照**：前五个为原有业务/交互残缺或裁切规避；新增 `neg-polling-inert-refresh` 保留真实在线轮询，仅移除刷新按钮 handler，目标失败**只有 UI-12**。私有 `probe-sse-inert-refresh` 则在参考 SSE 版本去掉同一 handler，同样只失败 UI-12；它证明该检查不依赖轮询实现，原始报告私有保留。

## 3. 初始旧版与空 store 冷装复验

两个此前不存在的新 store，目标副本均从干净源码复制并排除旧 `node_modules/dist`；脚本先删除 store 后检查其仍不存在，以 `pnpm install --frozen-lockfile --store-dir <new>` 真正空缓存安装。冷装日志在 [environment/cold-logs](./environment/cold-logs)，机读汇总在交付工作根的私有机读记录，结果如下：

- 参考副本：install exit0，最终进度 `reused 0, downloaded 159, added 159`；`pnpm build` exit0；`pnpm test` **7/7、fail 0、exit0**，尾 `duration_ms 1101.9355`。
- 初始副本：同一空 store 安装 exit0，`reused 0, downloaded 159, added 159`；build exit0；legacy `pnpm test` **3/3、fail 0、exit0**，尾 `duration_ms 1340.4152`。原桌面基线真实可运行。
- 随后用冻结 verifier 对冷装后参考副本（`--skip-install --skip-build`）：[report](./environment/cold-reference-empty-store/report.json) **33/33 PASS、exit0、32,356ms**；[证据目录](./environment/cold-reference-empty-store)。
- 对冷装后初始副本：[report](./environment/initial-legacy-baseline/report.json) **10/33 PASS、23 FAIL、exit1、133,723ms**，是预期负基线而非装不上/全坏。通过 `BEH-03,BEH-04,BEH-05,BEH-06,BEH-14,BEH-17,UI-01,UI-03,REG-01,REG-02`；失败其余断言。两套冷装 verifier 合计 166,079ms。

## 4. 当前公开 trace 规范化

生成时间 `2026-12-23T08:05:48.455650+00:00`；三个公开 trace ZIP 在独立重打包副本中仅替换解码文本里的环境根，未修改被测源码、断言状态、数值、截图或 CSV。原始私有压缩包未改。

| 公开条目 | 字节（原→规范） | 解压条目（未改/改文本） | 变更摘要 | SHA-256（原件→规范副本） |
|---|---|---|---|---|
| [environment/cold-reference-empty-store/evidence/ui/offline-reconnect.trace.zip](./environment/cold-reference-empty-store/evidence/ui/offline-reconnect.trace.zip) | 11,304,272 → 11,296,167 | 278（277/1） | `trace.stacks`：1 行，4 串/4 处 | `802e5b20e80b7c65fed35689b645b1dc6b5cc4805496ed2b0247e56e0eb6d1fe` → `cb0de82076023b552f85e288eb6a2b42b0e357cb4e75d2c72a87d084d5790038` |
| [environment/initial-legacy-baseline/evidence/ui/offline-reconnect.trace.zip](./environment/initial-legacy-baseline/evidence/ui/offline-reconnect.trace.zip) | 1,232,644 → 1,231,988 | 50（48/2） | `trace.trace`：1249 行，5 串/10 处；`trace.stacks`：1 行，4 串/4 处 | `42ea70aac916831069f1846ea7139471b662be00bdda03fafb4e396847ec9519` → `c29078de90dea8ab45333dac80efa33e02ae40ab1066520d7c6cc8f7087b55eb` |
| [final/reference-final/evidence/ui/offline-reconnect.trace.zip](./final/reference-final/evidence/ui/offline-reconnect.trace.zip) | 11,371,518 → 11,363,467 | 280（279/1） | `trace.stacks`：1 行，4 串/4 处 | `a43e6922dd84901e0a8e4b690aa4e136446a4347bfa47f98459992fcd01a57b4` → `6ede5601fc698b688302167e763df42c82557e4aa8710a1bbb76de9e3e05759b` |

汇总（[trace-redaction-report.json](./trace-redaction-report.json)）：解压条目 608，字节未改 604，文本变更 4；CRC 失败 0、残留本机根/凭据 0；逐条回读与 JSON/NDJSON 规范化前后语义检查、未改条目的原字节相等均通过。容器的压缩流/时间戳/ZIP 元数据/顺序不声称不变。

## 5. 当前修订：F10/F11 与启动观察

- **F10**：独立评审在 r2 发现“重开网络后计任意流量”会把轮询自动治愈误记为刷新。r3 在隔离代理上停止向已建立推送流投递并保存连接、在一次性实验中暂停页面 timer，确认没有后台请求时 UI 不会自动变成可领取；真实点击刷新后才允许新的网络流量并要求它发生且带来真实释放数据。参考运行记录静止期请求 0 个，点击后 2 个（GET /api/roster、GET /api/history），首次请求 38ms，点击到可领取 85ms。
- **F11**：TASK 要求的四个视口按实际尺寸验收：1440×900、1280×800、390×844、640×900；公开截图尺寸 `board-1440.png` 1440×900，`board-1280.png` 1280×836，`board-390.png` 390×844，`board-640.png` 640×900，`history-390.png` 390×1376，`conflict-409.png` 390×844，`offline-pending.png` 390×844，`offline-success-reconnected.png` 390×844。
- **启动偶发（未掩盖）**：r3 首轮矩阵的新反例曾偶发一次 `failed server did not become healthy on port 52267`，不能算目标失败证据，旧目录隔离；另一次后台复跑没落盘外层退出文件，同样不采用。独立 240 轮参考启动诊断失败 0，但未复现原始偶发，根因未证明。冻结 verifier 对每次服务启动最多尝试 3 次，逐次记录 startupHistory、STARTUP 行与独立 `logs/api-server.log`/`logs/ui-server.log`；业务断言不放宽，最终有效矩阵全部是重试后目标的真实结果，重试统计透明披露。
- **当前冻结版工具范围**：同一 Chromium/Windows 的桌面与移动视口/触控仿真；未实跑真机、其他浏览器或 OS。F10 静态窗不支持 WebSocket/upgrade，不隔离长轮询/NDJSON/流式 fetch；这些传输未经验证，不声称对任意同步协议有通用证明。4 个旧等价正例（轮询/延迟首写+文案/自然语言+aria-live/POST 刷新）及参考均 33/33；六负及两私有探针都被目标断言抓住。

## 6. 开发失败与修订

真实失败（早期 verifier/对照误杀、UI 选择器过严、离线隔离、类型编译失败、独立评审语义反馈反例、F10 刷新自动治愈假绿、F11 视口错误、启动偶发等）及如何只修测试/对照/基础设施后重跑见 [development-history.md](./development-history.md)。旧报告仅历史，不能用旧 31 条、旧 33 条或旧快照冒充本次证据。

## 7. 独立设计复核（AC3）边界

本目录证明开发方真实自测、对照区分力与复跑材料；**不构成独立工程师签署**。主会话另安排未参与实现的独立评审员审阅源码/判据并重跑，签署前 `REVIEW.md`（工作根私有）的 AC3 字段保持待签，本证据与交付正文不得声称已完成。
