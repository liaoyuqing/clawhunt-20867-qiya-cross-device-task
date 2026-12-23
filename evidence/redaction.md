# 证据脱敏、Trace 规范化与可复核边界

本文件描述 r3 公开证据副本的卫生处理，不改变执行结果或断言字段。原始私有运行记录留在交付工作根 `runs/r3-evidence/`、`runs/r3-cold-evidence/` 与 `runs/r3-trace-stage/`，不随仓库分发；原始 trace 压缩包未编辑，公开件由私有副本重打包后逐条回读验证。

## 1. 文本日志与机读报告

公开证据的文本副本由整合脚本读取真实子进程 UTF-8 输出（去可选 BOM、先按 UTF-8 解码，不按系统 ANSI 解码），把工作根、临时路径、目标路径、主目录与 pnpm store 根统一换成 `<WORK>`、`<TMP>`、`<TARGET>`、`<HOME>`、`<PNPM_STORE>`、`<LOCAL_ROOT>` 等标签，再检查本机根、账号目录、工作目录残留；命中即中止整合。

| 文件 | 处理 | 不变/复核 |
|---|---|---|
| `report.json` | verifier 运行时在结构化字段用标签替代目标与临时根；公开副本逐字节复制；断言 expected/actual/status/error/durationMs 和数字不改。`contrast-matrix.json.reportSha256` 绑定公开报告哈希。 | 公开十一套报告 SHA-256、summary、exit 与原始逐字节一致。 |
| `process-exit.txt`、`clean-run.log`、`stdout.log`、`stderr.log` | 外层退出码为独立真实值；clean-run/stdout 是真实 verifier 摘要/逐条输出，只规范化路径；`stdout.log` UTF-8 去 BOM 保存。 | `clean-run.log` 含 `STARTUP calls/attempts/failedOrRetryAttempts`；报告另有 `startupHistory`。stderr 空文件按实际保留；不再用 PowerShell Tee-Object 覆盖。 |
| `logs/install.log`、`logs/build.log` | 目标真实 pnpm 子进程 stdout/stderr；安装日志中 store/工作路径标签化，`reused/downloaded/added`、版本、耗时、退出不动。 | 报告 `setup` 的退出码/耗时对应真实日志；原始日志不进公开。 |
| `logs/api-server.log`、`logs/ui-server.log` | r3 分开保存两个服务生命周期；真实输出只做路径规范化。 | 不再互相覆盖；失败保留最后 health 诊断于 startupHistory/报告。 |
| `environment/cold-logs/*`、冷装报告/退出码 | 冷装 install/build/test 原始 stdout/stderr 与退出码，同规则规范化路径。 | 新空 store 的真实 pnpm 进度/测试 duration_ms 保留；生成本地私有原件另存。 |
| `evidence/environment/cold-logs/...`、`logs/*` | 文件名不改，日志顺序、返回值、计数与对应报告不重写。 | 任何断言失败仍保留原始 error 文本与真实退出。 |

## 2. 公开 Trace ZIP 规范化（r3 实际执行结果）

三个公开 trace 由 verifier 对参考/初始运行真实产生，原件留私有。重打包脚本读取私有副本，不修改原始；对能 UTF-8 解码的条目做字符串级环境根替换（含 JSON 转义/URL 编码变体），仅命中条目重新序列化，未命中条目解压后按原字节写回。每个新 ZIP 再解压回读：条目数、未改字节、CRC、替换前后 JSON/NDJSON 语义检查、残留标签扫描。

生成时间：`2026-12-23T08:05:48.455650+00:00`。机读明细：[trace-redaction-report.json](./trace-redaction-report.json)。

| 公开条目 | 字节（原→规范） | 解压条目（总数/未改/改文本） | 变更摘要 | SHA-256（原件→规范副本） |
|---|---|---|---|---|
| [environment/cold-reference-empty-store/evidence/ui/offline-reconnect.trace.zip](./environment/cold-reference-empty-store/evidence/ui/offline-reconnect.trace.zip) | 11,304,272 → 11,296,167 | 278/277/1 | `trace.stacks`：1 行解析，4 串/4 处 | `802e5b20e80b7c65fed35689b645b1dc6b5cc4805496ed2b0247e56e0eb6d1fe` → `cb0de82076023b552f85e288eb6a2b42b0e357cb4e75d2c72a87d084d5790038` |
| [environment/initial-legacy-baseline/evidence/ui/offline-reconnect.trace.zip](./environment/initial-legacy-baseline/evidence/ui/offline-reconnect.trace.zip) | 1,232,644 → 1,231,988 | 50/48/2 | `trace.trace`：1249 行解析，5 串/10 处；`trace.stacks`：1 行解析，4 串/4 处 | `42ea70aac916831069f1846ea7139471b662be00bdda03fafb4e396847ec9519` → `c29078de90dea8ab45333dac80efa33e02ae40ab1066520d7c6cc8f7087b55eb` |
| [final/reference-final/evidence/ui/offline-reconnect.trace.zip](./final/reference-final/evidence/ui/offline-reconnect.trace.zip) | 11,371,518 → 11,363,467 | 280/279/1 | `trace.stacks`：1 行解析，4 串/4 处 | `a43e6922dd84901e0a8e4b690aa4e136446a4347bfa47f98459992fcd01a57b4` → `6ede5601fc698b688302167e763df42c82557e4aa8710a1bbb76de9e3e05759b` |

汇总：解压条目 **608**，未改字节 **604**，变更文本条目 **4**，CRC 失败 **0**、残留本机根/凭据 **0**；逐条回读与 JSON 行前后语义相等、未改条目原字节相等通过。这里仅保证解压内容规范；压缩流、ZIP 时间戳/元数据/顺序自然可能与原件不同，不声称容器字节级等价。

## 3. 扫描边界与保留项

- 公开仓库逐文件扫描本机根、用户名/工作目录字样、GitHub/ClawHunt token 前缀、常见密钥、private key、替代字符/乱码；本次最终逐文件实扫结果见证据工作根审计记录：文本可解码文件 **425** 个、二进制（PNG/ZIP 等）**53** 个，仓库普通文件 **478** 个；未发现本机根、用户名/工作目录、凭据或乱码。
- `evidence/checksums.sha256` 与 `PROVENANCE.csv` 是仓库自身清单：CSV 覆盖除自身和 checksums 外所有普通文件，checksums 覆盖含 CSV 外所有普通文件；详见 `SOURCES.md`。两种清单不计入“公开证据文本”断言；其哈希和路径本身是审计对象。
- 第三方许可证/通知按上游原文保留（含上游模板链接文字与版权信息），不把第三方材料重新许可为 MIT/CC BY；`THIRD_PARTY.md` 如实索引。
- 源码/运行说明中的通用回环协议地址仅作应用/工具示例，不是账号、隐藏密钥或生产服务；对外交付正文遵守 lint 规则，不用本机 Windows 绝对路径或全提交哈希作证据链接。
- 环境根标签是透明度措施，不是匿名研究或隐私合规认证：题包全部数据合成，证据是开发自测，不含真实客户/人物/凭据。

## 4. 编码与历史记录

- 早期 Windows PowerShell `Tee-Object` 曾产生 UTF-16/外层退出缺失，保存的 stdout 曾出现控制字符；r3 直接 `spawnSync(..., encoding:"utf8")` 捕获字节、整合脚本 UTF-8 解码并去 BOM，真实退出码另存 `process-exit.txt`，不再有乱码假失败/假通过。
- 首轮 r3 启动偶发与后台重跑缺退出文件未纳入最终结果；原目录隔离，透明记录在 `development-history.md`。最终 R3 公开/私有矩阵与冷装由冻结的加固版重跑；日志中的 startupHistory 是真实启动记录，不是断言数据。
- 脱敏不改断言状态/数字、退出码、截图/CSV 内容；重打包/重编码本身的修订均在工作根透明记录，旧仓库提交不覆盖，新的 r3 修订需独立复核后才可作为签署对象。
