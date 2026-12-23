# QIYA 独立黑盒 verifier

这是为《栖芽 QIYA》跨端值守题包单独编写的验收器。它**不导入被测源码、不读取内部表/函数/私有类名，也不依赖参考实现特有的 SSE/轮询、IndexedDB 库或布局结构**；以 Node 22 + Playwright 启动被测工程真实构建后的服务，只从公开 HTTP、浏览器无障碍角色/可访问名称、可见语义反馈及绑定操作、几何命中、真实持久效果和用户可见状态判断。

## 安装与运行

在已安装 Node 22.x 与 pnpm 11.x 的干净环境，从**仓库根**执行：

```sh
pnpm install --frozen-lockfile --dir verifier
pnpm --dir verifier exec playwright install chromium
node verifier/run.mjs --target /absolute/or/relative/target-app --out /some/report-dir --label my-run
```

`--target` 指向含 `package.json` 的可构建副本（初始 `workspace/qiya-duty/` 或 `reference-solution/app/` 均可）。默认先在 target 内执行 `pnpm install --frozen-lockfile` 和 `pnpm build`，再独立起 API 进程与 Chromium；`--out` 建议指向仓库外的新目录。`playwright` 固定 1.66.1（锁文件），浏览器 revision 随该版本工具链解析；本次原始证据的浏览器/Node 版本见报告 `environment`。下载浏览器与 npm 依赖需要网络一次；验收运行不需要云账号、密钥或真实外部服务。

选项：`--skip-install`（跳过依赖安装）、`--skip-build`（跳过构建）、`--skip-api` / `--skip-ui`（只跑其中一类）、`--keep-temp`（保留临时 DB/目录供调试）、`--out`、`--label`。默认报告写到 `verifier/reports/<UTC timestamp>-<label>/`。脚本会按参数决定退出码：全部断言通过 0，否则 1；安装/构建失败会记录 `SETUP/ENV` 失败并使退出码非零。

## 行为、隔离与真断网

- `run.mjs` 用全新 mkdtemp 临时目录和独立 SQLite 文件，分配回环空闲端口，启动 `node apps/api/dist/server.js`（环境 `PORT`、`HOST=127.0.0.1`、`QIYA_DB_PATH`、`NODE_ENV=test`），结束后关闭进程并清理（`--keep-temp` 例外）。API 与 UI 用不同 DB 副本，每次并发比赛使用全新 DB；不回写 target，除非安装/构建本身生成其产物。服务健康启动属于基础设施而非产品断言：每次调用最多尝试 3 次（首次保留调用方端口，重试改选新的回环空闲端口），每次尝试、端口、耗时与最后 health 诊断写入 `report.json.startupHistory`、`clean-run.log` 的 `STARTUP` 行和独立 server 日志；产品检查本身不因启动重试放宽或重排。
- API 断言用 Node 原生 `fetch` 对公开 `http://127.0.0.1:<临时端口>/api/...`。独立 UI 使用 Playwright Chromium：桌面 1440×900、1280×800；移动 390×844、640×900、isMobile/hasTouch；历史/CSV 用下载事件；无障碍定位优先 `getByRole`，读取待同步状态同时接受 `aria-label` 或可见文本，不要求某个属性/DOM 类；几何用实际 DOMRect、scrollWidth、`elementFromPoint`。
- 离线真实性：verifier 自己启动临时回环正向代理 `LocalProxy`，手机浏览器经该代理访问同一个被测后端；`setOnline(false)` 关闭代理监听连接并销毁现有 sockets，桌面/Node 直连后端不被断。这样既真正切断移动页/Service Worker 所见的网络，又能同时在“离线期间”由另一端抢班制造真实冲突。它不修改 target 网络实现，也不要求 Service Worker 或某特定 IndexedDB 库；离线时不强制发 POST（可延后到联网再发），但界面必须诚实显示待同步/未确认、数据库不变，刷新/重开/重连后仍能沿用同一 `clientMutationId` 和 `expectedVersion` 重放。代理记录到达浏览器的请求（method/path/time），用于判断可观察的网络因果，不限定必须 GET、轮询、SSE 或某一路径。对“刷新名单”还做受控单刺激：在页面脚本启动前安装 Playwright 可暂停时钟（正常交互全程运行，仅该实验暂停页面 timer），并让代理停止向已建立推送流投递、保留连接，从而在不读取源码、不修改 target 的前提下排除后台轮询/重试/推送自动治愈；手工点击仍直接触发目标自己的 handler。代理不需要推断请求由哪个函数发起：静止窗内必须没有任何浏览器请求且真实数据已变而缓存不变，随后一次真实点击必须新增到达代理的真实请求并让页面反映服务器新状态。已实跑接收的刷新路径包括普通 GET、POST 和新开的 HTTP SSE 流（以及正常导航）；周期轮询正控由页面 timer 驱动，参考与 POST 正控的既有 SSE 连接被暂停投递。

**F10 修复的覆盖边界（不得外推为任意实时协议的通用证明）：** 因果静止目前只冻结 Playwright 可控制的页面 timers（覆盖 setInterval/setTimeout/rAF 驱动的轮询或重试）并暂停已建立的 `text/event-stream` HTTP 推送投递；新开的 SSE 流在点击激励后可正常投递。代理没有 HTTP upgrade/WebSocket 转发实现，也不识别或暂停 long-poll、NDJSON、streaming fetch 等其他长连接推送；这些通道未做独立正控实跑。若被测实现仅靠这些未覆盖通道同步或显式刷新，本验收器可能误判（通常 UI-07/08/12 暴露）；应在扩展代理与正控后另行验证，不能引用本次全绿作为该等协议已通过。允许的、已实测的不同正确实现是四个公开正控加参考：SSE 参考、220ms fetch 轮询替代布局、延后首写/短文案/焦点样式变体、自然语言/aria-live 反馈变体、POST 取快照变体。

## 逐断言目录（33 条）

### API / 行为与安全（17）
| ID | 检查 |
|---|---|
| BEH-01 | health 与 roster 公布 `qiya-duty-v2`，完整合成数据（3棚/7天/4时段/9志工/84班/4封/8占、资格示例、V01 四条历史集合）正确 |
| BEH-02 | 缺字段、坏类型、非法幂等键等 9 组都为 400 `VALIDATION` 且数据库无写；失败请求不消耗幂等键，之后同键合法重试可成功 |
| BEH-03 | v2 claim 仍执行资格、封棚、别人已占规则，返回确切错误码且无副作用；失败键重试仍非成功 |
| BEH-04 | 每日上限：同日两班成功，第三班被拒确切码且无写 |
| BEH-05 | 同日同时段跨棚重叠被拒确切码且无写 |
| BEH-06 | 非持有人释放被拒确切码且无写 |
| BEH-07 | 合法 v2 claim：版次 +1、回执真实持有人/键/时间 |
| BEH-08 | stale claim：409 `STALE_VERSION`，回传当前版本/持有人，库不变 |
| BEH-09 | stale release：409 `STALE_VERSION`，持有人/版本不变 |
| BEH-10 | 同键同载荷成功后重放 5 次，每次 200 且回执深度一致，只写一次 |
| BEH-11 | 停服务并重启后同键重放仍原回执，先前已提交状态持久 |
| BEH-12 | 同键改载荷 409 `IDEMPOTENCY_PAYLOAD_MISMATCH`，原回执/原状态不被覆盖；原载荷重放仍旧回执 |
| BEH-13 | 同版本/同键 6 个并发同 payload 请求，均 200 同一回执、仅一次写 |
| BEH-14 | 不同志工可同用相同 `clientMutationId`，各自独立成功 |
| BEH-15 | 10 轮不同志工同版本并发，每轮恰一个 200、另一个 409 `STALE_VERSION`，最终持有人/版本对应胜者 |
| BEH-16 | 合法 release 清空持有人并版次 +1；重启持久；非持有人不能再释放 |
| BEH-17 | 不存在班次为 404；无资格规则失败两次都不消耗键，同键用于另一合法班次可成功；失败从未写成可重放的成功回执 |

### 浏览器、跨端、离线与回归（16）
| ID | 检查 |
|---|---|
| UI-01 | 1440×900 桌面周网格、志工选择、棚 tab、V04 预占可见，无页面横溢；证据 `board-1440.png` |
| UI-02 | 三个棚切换控件可用：键盘聚焦后 Enter/Space 真实切换，可访问 pressed 状态与实际班次列表一致；证据 |
| UI-03 | 1280×800 保持桌面周网格，可用且无横向滚动；`board-1280.png` |
| UI-04 | 390×844 真正移动布局：非桌面网格、7 天控件（ISO 或月日可读形式）、12 张当日三棚卡、底部引导/操作区 |
| UI-05 | 390 所有可见可操作控件 ≥44×44、不越出视口、无横滚；选中后动作命中区可点击；`board-390.png` |
| UI-06 | 640×900 也采用无横溢/无裁切的触控尺寸卡片，恢复 390 后继续后续 |
| UI-07 | 手机 V05 连续 5 次领取 + 5 次释放，从每个真实 2xx 回执到桌面另一端呈现对应持有人/可领取 ≤1000 ms |
| UI-08 | 桌面 V04 领取/释放，移动端免刷新 ≤1000 ms 看到真实新状态 |
| UI-09 | 桌面键盘焦点四向移动、每方向焦点可见（outline 或 box-shadow 或与基线样式有可观察差异），Enter 领取 / Space 释放，焦点保持 |
| REG-01 | 桌面历史表：V01 四条已完成，日期/棚/时段/3小时/完成状态均在 |
| REG-02 | 下载 CSV 名称、UTF-8 BOM、精确表头、倒序四行与原始 CSV 内容/时区、行结束一致；保存 `history-export-V01.csv` |
| REG-03 | 移动端能进入历史视图，表格内容可见、导出控件触控合规、无横滚；`history-390.png` |
| UI-10 | 真断网领取：选择一种诚实反馈（卡片可访问名或可见语义提示）仅显示待同步/待确认/未确认/等待同步，同时可见文字与提示均无已确认/已成功领取；服务端仍空；若实现主动发了请求，载荷必须合法且之后重试保持同键同载荷，也允许延后到联网才发首次请求；`offline-pending.png` |
| UI-11 | 离线 reload，以及关闭后在同上下文重开根 URL：自动恢复为 V05 白榆（不要求手工重选或特定 URL 方案），待同步仍在，数据库未写 |
| UI-12 | 离线期间另一端 V08 真抢班；恢复网络后移动沿用原 `clientMutationId`/预期版本（首先或由此前离线请求）并收真 409。可见语义反馈不锁“冲突”字面或角色：必须是告警/状态/对话等语义区，或在告警、状态、日志、对话或 aria-live 提示的有限祖先反馈区内，警告自身同时含真实持有人（V08 云实或 V08）与当前版本（2 或第 2 版），且在至多四级内绑定可见的刷新名单及重新选择操作；仅背景卡片偶然出现 V08 不算。随后进入受控因果实验：暂停页面时钟并停止既有推送流投递，Node 侧直连真实 API 让 V08 释放到无主 v3；700ms 后缓存仍须显示 V08/v2、不得变成可领取，静止窗内到达代理的浏览器请求数必须为 0。再对真实可见刷新按钮执行一次触碰：只有这次点击后才能新增到达代理的真实请求（1000ms 内；GET、POST、新推送流、导航等等价传输均可），且页面最终必须从真实 API 呈现可领取 v3。无 handler 轮询即使能后台自愈，也因静止窗仍在票/随后无归属请求而失败。实验 finally 恢复 timer 与推送；再实际点击重新选择清反馈（若刷新已清则建立第二个真冲突验证重选）；随后 V05 选他班成功。trace 存 `offline-reconnect.trace.zip` |
| UI-13 | 无争用离线领取恢复联网：同一键重放恰一次写、回执真实，两端显示 V05 白榆 v2、可释放；刷新与关闭重开根 URL 自动恢复且不再重放已完成写；无争用时不存在绑定操作的语义冲突反馈（不锁角色/“冲突”文案）；`offline-success-reconnected.png` |

（三组共 17+16=33 条；运行顺序把 REG-01..03 放在 UI-09 之后、UI-10..13 之前。）

## 产物与读法

`--out` 下主要文件：
- `report.json`：机读报告，含 `schemaVersion`、`label`、`target`（脱敏为 `<TARGET>`）、起止时间/耗时、`environment`、`setup` 真实 install/build 日志与退出码、`startupHistory`（每个 API/UI/并发轮次启动的 attempt/port/outcome/error）、`summary`（total/passed/failed/exitCode）与逐条 `assertions`（id/category/title/expected/actual/status/error/durationMs）。路径/用户名经替换脱敏；`report.json` 不保存密钥。
- `clean-run.log`：运行头、环境、SETUP 退出码、`STARTUP calls/attempts/failedOrRetryAttempts`、SUMMARY；每断言实时 PASS/FAIL 打印在进程 stdout，保存的原始 stdout 便于追查（最终证据目录含 `stdout.log` 与 `process-exit.txt`）。
- `logs/install.log`、`logs/build.log`、`logs/api-server.log`、`logs/ui-server.log`：真实子进程输出/退出或信号；API 与 UI 分开保存，失败时保留最后 health/attempt 诊断，不再互相覆盖。
- `evidence/ui/`：真实截图 `board-1440.png`、`board-1280.png`、`board-390.png`、`board-640.png`、`offline-pending.png`、`offline-success-reconnected.png`、`conflict-409.png`、`history-390.png`、`history-export-V01.csv` 和 Playwright trace `offline-reconnect.trace.zip`。trace 可用 `pnpm --dir verifier exec playwright show-trace <path>` 打开。公开副本的 trace 仅对 JSON 字符串里的本机根路径做规范化重打包，详见 `evidence/redaction.md`。

非零退出来源于任一断言或 setup 失败，不用“写一个全绿假日志”代替执行。成功/失败和实际证据保留于仓内 `evidence/`（精选参考解/正反参照）与交付工作根私有 runs；开发中曾失败后修好的测试保留在 `evidence/README.md` 与 `evidence/development-history.md`，不覆盖成假通过。

## 防误杀/防漏抓对照

`controls/make-controls.mjs --reference <干净参考源码目录> --out <全新目录>` 复制出十个独立可安装源码目录（不复制依赖/构建缓存/dist），再施加定向缺陷/等价改写（六个负对照、五个正对照）：
1. `neg-missing-version`：删除 `expectedVersion` 比较并改无条件 UPDATE；保留幂等表。由 BEH-08/09/10/11/12/15/16、UI-12 抓。
2. `neg-missing-idempotency`：删除键查询/回执插入，保留版本守卫。由 BEH-10/11/12/13/16 抓。
3. `neg-fake-success-rollback`：写后 `ROLLBACK` 却返回/广播伪造成功回执。由 BEH-04..05、BEH-07..17 及 UI-07/08/09/12/13 抓。
4. `neg-mobile-clipped`：窄屏靠 `overflow:hidden` 掩盖出屏卡片/按钮，几何仍越界。由 UI-05/06、REG-03、UI-10/11/12/13 抓。
5. `neg-no-volunteer-persistence`：不记住当前志工，只更新 URL；同 URL reload 正常但根 URL 重开不恢复。由 UI-11/12/13 抓。
6. `neg-polling-inert-refresh`：在真实 220ms 轮询变体上仅去掉刷新按钮 handler（后台仍可自动治愈）；F10 反例形状。由 UI-12 的因果静止窗/归属请求精确抓，其余 32 条仍通过，证明不能靠轮询碰巧变绿。
7. `pos-polling-alt-layout`：删除客户端 SSE，改为 220ms 轮询，重写移动 DOM/类名/卡片布局（卡片无 aria-label，以可见文字提供名称），行为仍满足契约，全套通过。
8. `pos-deferred-copy-focus`：离线时只探测可达性不发写请求、改为联网后再发；短动作文案（领取/释放/重试）、月份日期名称、box-shadow 焦点；行为仍满足契约，全套通过。
9. `pos-copy-live`：仅把冲突/通知/错误反馈改为自然语言提示，并去掉 `role=alert`/`status`，改用 `aria-live` 与 `aria-atomic`；数据和传输不变，全套通过。
10. `pos-post-refresh`：显式刷新不用 GET，改为真实 POST `/api/refresh-state` 取最新名单与历史并写回状态；SSE 唤醒仍调用该刷新路径，全套通过。

生成器自身不带依赖、不自动运行测试；每个对照均以**完整默认 verifier**（真实 install/build）独立运行。当前修订的原始结果/哈希见 `evidence/README.md`，快捷索引 `evidence/contrast-matrix.json`；其中六个负对照全被对应断言抓，四个公开正对照及参考全部通过（正控真实 handler 由静止窗后的必要请求/可见恢复验证），初始旧版按预期失败。早期对照脚本原生缺陷曾造成构建失败（如首版正变体漏解构变量、首版 missing-version 漏 `newVersion`），以及独立评审反例显示的 verifier 文案/角色/GET 假设误杀，均保留失败记录/开发说明后修正重跑（含 `pos-copy-live`、`pos-post-refresh` 两枚新正控）；独立评审 F10 又发现旧版“重开网络即计任意 600ms 流量”会把轮询自动治愈误记为刷新功劳，现由上述 timer/推送静止和零后台请求对照修正，并加入 `neg-polling-inert-refresh` 证明漏抓已关闭，不能把失败构建或旧版假绿当成有效证据。
