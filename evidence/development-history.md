# 开发失败、修正与重跑记录

此文件保留真实负反馈和修正史。A–E 是早期轮次真实失败与维护记录；F0 是上一修订 r2；**F 为当前 r3**（F10/F11、启动重试加固、最终十三套原始矩阵与两套冷装）。旧 31/33 条报告、旧哈希及任何假绿/编译失败均不能冒充当前证据。底稿规则见 [redaction.md](./redaction.md)。

## A. 早期 verifier 自测与修正（旧版本，仅历史）

1. **历史排序假设错误**：最早 BEH-01 假设 V01 历史固定以 `H-V01-1` 开头，实际旧 API/CSV 为日期倒序。改核对精确四条集合与公开/CSV 顺序。
2. **`verif-ref-b`：31项27过4败 exit1，36,209ms**（[报告副本](./history/verif-ref-b/report.json)）。UI-04 错把未选班时必须出现“请选择班次”按钮；实际实现显示等价底部提示，改验收提示可见/不越界。REG-03 前一场景把手机所选日留 D4，改回周视图后显式点周一再检查。UI-11/12 为离线隔离问题见下。
3. **`verif-ref-c`：29/31、2败 exit1，37,776ms**（[报告副本](./history/verif-ref-c/report.json)）。Playwright `context.setOffline` 在 Service Worker reload/重开页下不稳定：页面似离线但服务端收到竞态写入，rival 已占返回409。改用 verifier 自有 `LocalProxy`，手机经可真实销毁/恢复 sockets 的回环代理到同一后端，桌面/Node 直连制造真并发冲突；不锁 SSE/IndexedDB 库/SW 实现。重开页不假设志工持久化到 URL，由公开选择器显式选回 V05 再查待同步（后续又改为必须自动恢复，见 C 节）。
4. **`verif-ref-d`、旧 `verif-ref-final`**：31/31 exit0（23,041ms、35,387ms）；都早于后续多轮修正，不作最终证据。

## B. 对照构建失败与归因隔离

1. 早期对照生成器有变量遗漏，不能把编不过当逻辑反例。保留一次真实构建失败：[`control-attempts-v1/neg-missing-version-build-failure/report.json`](./history/control-attempts-v1/neg-missing-version-build-failure/report.json)，SETUP/ENV失败 exit1，日志 `error TS2304: Cannot find name 'newVersion'`；total=1 仅是 setup 失败，不是31断言反例。修好变量重新生成才有有效缺版本对照。该历史报告仅把本机堆栈换为 `<REPO>`，TS2304 保留。
2. 首轮完整对照发现缺版本混合了多个触发，随后拆分“仅缺版本守卫（保留幂等表）”与“仅缺幂等（保留版次守卫）”，用同一干净参考源生成五套控制并重跑。
3. 旧 `final-evidence-v1` 的正确轮询正例曾 28/31 exit1（[失败报告](./history/final-evidence-v1-positive-false-fail/report.json)，33,394ms）：UI-10 在“待同步”UI出现后立即检查网络捕获，异步 fetch 晚到被误杀、UI-11/12级联。旧修正曾只等最多5s异步 request；最终进一步允许合理实现**延后到联网重连才首次发送原离线载荷**，只要重放确实使用同一幂等键/预期版本、末尾恰一次且 UI 诚实，不强制断网期间必须已发出请求。因此最终两枚正例都33/33。

## C. 最终 33 条轮：独立审查发现与修正

1. **参考 `pnpm test` 不随 v2 契约更新**：旧 3 项测试仍以 v1 只发 `volunteerId`，参考 API 强制 `expectedVersion`/`clientMutationId` 后 1过2败 exit1。参考 overlay 的测试重写为 7 项：健康/名单/历史/壳、版本化领取释放与409、幂等重放/改载荷/不同志工同键、资格/封棚/占用/重叠/日限、两人并发恰一胜、V01 CSV 精确格式/倒序、志工记忆持久化。真实 install/build/test 7/7 exit0；初始 workspace 旧 3 项仍3/3 exit0。
2. **身份自动恢复缺口**：原参考只更新 URL `?volunteer=`，刷新/关闭根 URL 重开回到 V01，导致离线待同步队列看起来丢失；旧 verifier 在重开后手动选 V05 掩盖了缺陷。修复参考 `volunteerMemory.ts`：显式 URL 优先，其次 localStorage 记住的合法 V01–V09，再默认 V01；读写失败降级。UI-11 改为 reload 后及关闭新页打开根 URL 后自动恢复 V05 白榆并仍见待同步；新增 `neg-no-volunteer-persistence` 去掉记忆但保留 URL 更新，同 URL reload 仍过而根重开败，由 UI-11/12/13 精确抓住、其余30条通过。
3. **API 边界补强（17 条）**：BEH-02 对缺字段、0/负/小数/字符串/null/布尔版次、非法志工、过短键逐一必须400 VALIDATION且同键合法重试可用；规则性失败（未授权、封棚、已占、日限、重叠、非持有人）必须严格码、库无副作用且失败不写成可重放成功，合法改目标同键仍可用；不存在班次两次404，新增 BEH-17 专门核对失败不吞键/不留下成功回执。服务端仍强制规则/并发/幂等/重启持久。
4. **减少实现锁定（UI/REG 16 条）**：领取/释放/重试接受短文案及等价可访问名称；日期接受 ISO 或月日/星期可定位；待同步接受等价诚实状态；可访问名称接受 aria-label 或可见文本，不再强制公开文本必须藏在 aria-label；棚切换用真正 Tab/Enter/Space 键盘操作验证，不锁按钮布局。UI-09 焦点可见接受 outline 或等价 box-shadow/边界/颜色差异，记录实际 indicator。
5. **真实刷新与冲突后成功重连**：UI-12 在 409 后暂时阻断背景名单 GET，使“点击刷新 -> 真 GET -> 名单变 V08 释放后 v3 -> 可领取”在可观察期限内成立，再按实现走“刷新清冲突并重选”或“保留提示并显式重选”任一有效路径；两枚正例采用不同有效交互均过。UI-13 新增无争用离线成功重连：同键只写一次、真实回执 V05 白榆 v2、桌面同步、可释放、刷新/重开不重放已完成写、诚实成功截图 `offline-success-reconnected.png`。参考 `refreshList` 仅刷新不擅自清除冲突提示，用户仍可显式重选。
6. **防止 verifier 自己出错**：新增 UI 断言经历变量遮蔽 TDZ 导致 `verif-ref-e` 32/33，改局部名 `claimAction`；`trial-final-g` 的参考、轮询、延迟正例在最终版本上分别 33/33 exit0。正例 alt 卡片/可见文本、deferred 联网才首POST、短动作文案、月日日期、box-shadow 焦点此前暴露的过严断言逐项真实修正后整套重跑通过，未删除正确性要求。

## D. 上一轮（历史）执行、反向归因与清洁复验

1. 上一轮冻结源码（已被本次修订取代）当时固定哈希，其八套矩阵同样默认真实安装构建：参考、两种等价正例 33/33 exit0；五种负例分别 exit1 且失败落在目标断言。那一轮的结果只作历史，不能作为本次修订证据。
2. 缺版本/缺幂等/伪成功/裁切为定向源码变异，均由同一生成器从干净参考现场构建，未把“编译失败”冒充负对照。两个正例分别去掉SSE改220ms轮询+不同DOM/布局、延迟联网首写+短动作文案+月日+box-shadow；均33/33，证明 verifier 不依赖 SSE、固定类名/文案、aria-label 细节或特定焦点样式。
3. 空 store 冷装用两个此前不存在的新 `--store-dir`、排除旧 `node_modules/dist` 的副本重新 install/build/test；真实日志显示 `reused 0 downloaded 159 added 159`。之后最终 verifier 对冷装参考 33/33 exit0，对冷装初始 10/33 exit1；初始旧桌面基线本身3/3。`cold-logs/` 与 `environment/` 保存真实结果/退出码，详见 README。
4. Trace 规范化的漏扫、修复与596/592/4计数见 [`redaction.md`](./redaction.md) 及机器报告；旧 e55 快照已被新历史取代，不能以旧对象或旧31条报告代替此终态。

## E. 限制与未签部分

- 原始最终实测在 win32 x64、Node 22.22.2、pnpm 11.28.5、Playwright Chromium 1.66.1；脚本用跨平台 Node，其他操作系统/浏览器版本未独立实跑。默认矩阵真实调用安装构建，空 store 冷装单独做了真 `reused 0` 验证。
- 最终 verifier 是独立源代码，只从公开 HTTP、无障碍角色/语义、几何/命中/视觉与持久结果判断，不 import 被测源码；但 **AC3 独立工程师设计复核签署仍待主会话安排的独立评审员**，交付实现方的自测/正负对照不是独立签署。


## F0. 上一修订 r2 的语义宽容修复与重跑（历史记录）

1. **真实阻断（不是假设）**：上一公开树上的正确实现被 verifier UI-12 判 32/33，唯一失败原因是冲突反馈写成“名单已变化……当前实际持有人为 V08 云实（版本 2）。名单已刷新，请重新选择合法班次。”并配“刷新名单/重新选择”按钮，却未出现“冲突”字面或 `role=alert`；断言读的是整个 alert 文本。审查同时指出可操作刷新不应被绑定到 GET、提示不应由任意背景文本碰巧含 V08 满足。此前的正控也未能覆盖这些等价实现，故本次不把该失败淡化成“测试微调”。
2. **语义+操作绑定而非放宽要求**：`inspectConflict` 在浏览器中找可见语义反馈候选（告警/状态/日志/对话或 aria-live 非 off），要求反馈自身（≤900 字）同时含真实持有人姓名或 ID 边界、当前版本（版本/版次/version/ver/第2版等）并绑定可见“刷新/重新选择”类操作；可从有限祖先或 aria-controls/owns/describedby 引用找到至多约900字且至多6按钮的反馈区，取最短候选。仅有背景班次卡偶然出现 V08 不算；无争用重连的 UI-13 必须不存在绑定操作的语义冲突反馈。真实持有关系仍来自 API，不从文案推断成功。
3. **刷新真实因果、传输中立**：`LocalProxy` 记录所有到达浏览器的请求（时间、方向、method/path）。UI-12 先切代理离线，确认原警告仍可见且页面不自动变成最新；再由 Node 直连让另一端释放 V08、版本成 v3；确认移动仍显示 V08/无可领取。恢复代理前对可见刷新按钮的真实点击由 verifier 捕获放行门控，点击处理器得到执行时打开代理；600ms 内必须观察到至少一个实际到达浏览器的请求，方法/路径不限（GET、POST、补丁、轮询或事件均可）。随后真实名单成 v3、可领取，再真实点击重新选择或建立第二个真冲突验证重选；最终再领取他班验证写入。没有锁定同步通道、DOM 或内部 API 名。
4. **两枚新等价正控**：
   - `pos-copy-live`：只把冲突/通知/错误的文案改成自然语言并去掉 `role=alert`/`status`，用 `aria-live`/`aria-atomic`；数据流、乐观并发、幂等回执、离线队列和布局不变。
   - `pos-post-refresh`：新增真实 `POST /api/refresh-state` 返回最新 roster 与 history；显式刷新与 SSE 唤醒调用该 POST，不再用 GET。它初版生成器把 `readHistory` 的 `{volunteerId,entries}` envelope 当数组传入前端，真实浏览器出现 `_.map is not a function`、桌面空白/点击等待超时。verifier 补充 pageerror/console error 诊断与 UI13 失败截图/状态摘要后定位；修为 `.entries`，新生成副本默认 33/33 exit0。另修了 verifier 自己的 `ownButtons` 映射后又把元组传给可见性判断的缺陷。两者均为真实失败→修复→重跑，没有把失败构建/空白页算通过。
5. **最终同版矩阵（原始十一套，默认 install+build）**：参考 33/33 exit0、43,617ms；轮询 33/33、49,290ms；延迟首写/短文案 33/33、48,020ms；语义文案/aria-live 33/33、50,471ms；POST 刷新 33/33、41,483ms；缺版本 25/33 exit1、46,456ms，失败 BEH-08/09/10/11/12/15/16、UI-12；缺幂等 28/33 exit1、51,809ms，失败 BEH-10/11/12/13/16；伪成功 15/33 exit1、50,508ms，18 项失败（BEH-04/05/07..17、UI-07/08/09/12/13）；裁切 26/33 exit1、79,961ms，失败 UI-05/06/REG-03/UI-10/11/12/13；不恢复身份 30/33 exit1、52,971ms，失败 UI-11/12/13；非冷初始 10/33 exit1、149,906ms。合计 664,492ms。公开证据保存除私有非冷初始外的十套，合计 514,586ms。
6. **两套独立空 store 冷装**：两个新 store 起初均不存在，真实 `install --frozen-lockfile --store-dir <new>` 都 exit0、`reused 0 downloaded 159 added 159`；build exit0。参考 `pnpm test` 7/7 exit0（duration_ms 969.1183），最终 verifier 33/33 exit0、32,384ms；初始 legacy `pnpm test` 3/3 exit0（duration_ms 949.8319），verifier 10/33 exit1、133,008ms。冷装后 verifier 合计 165,392ms，公开环境目录保存完整安装/构建/测试日志与报告。
7. **最终冻结与证据**：可执行 verifier 源码（run、harness、api、ui、package、lock）在最终矩阵前已固定；运行后仅修订 verifier/README 说明（不重改可执行代码），最终哈希见证据 README。新三个 trace 只做环境根字符串规范化：615 个解压条目中 611 个字节未改、4 个文本条目变更（cold-ref stacks 1行/4串/4处；initial trace.trace 1186行/5串/10处、stacks 1行/4串/4处；reference stacks 1行/4串/4处），CRC/残留0，逐条回读与前后 JSON 语义等值。详细值/哈希/历史限制见 [`redaction.md`](./redaction.md) 与 [`trace-redaction-report.json`](./trace-redaction-report.json)。
8. **最终整合与仓库卫生**：私有证据整合脚本实际退出 0，核对公开十套退出码、33 条逐项计数、报告 SHA-256 与原始十套一致，复制/规范文本副本和三个已重打包 trace；独立文档链接检查 22 个 Markdown、257 个本地链接，仅 6 个来自原样第三方 rollup 许可通知的外部模板名（不在包内，未改上游通知）。仓库不含 `node_modules`、构建 `dist` 或测试临时目录；实际文本卫生扫描 404 个 UTF-8 可解码文本/配置/源码/日志文件无替代字符、无 Git 40 位十六进制串、无本机根或密钥前缀，53 个二进制截图/归档不计文本扫描。逐文件来源 455 行、校验表 456 行，含 PROVENANCE 自身、排除 checksums 自身，另补校验表自身。


## F. r3 当前修订：F10 因果刷新、F11 精确视口、启动加固与最终矩阵

r3 由主会话对 r2 的实现中立性审查继续推动。独立评审员对 r2 做单点变异：保留真实轮询（仍每 220ms）但把“刷新名单”处理器置为 no-op，冻结 r2 verifier 仍给 33/33 exit0；对 SSE 参考做同一变异才 32/33 exit1。这个假绿说明旧 UI-12 把点击重开网络后 600ms 内任意流量当成刷新效果，自动轮询会冒充人工刷新。此为 F10 阻断；同轮另一项 F11 是验收用了 1280×900/640×844，而 TASK 规定 1280×800/640×900。

1. **F10 设计**：不修改参考/题目业务以迎合测试，不锁 SSE/轮询/GET/POST/文案/role。verifier 自己的回环代理记录浏览请求、保留已建立的推送连接但暂停向其投递；仅在一次性 UI-12 实验启动前安装 Playwright 假时钟并 `pauseAt(now+600)`，让后台 timer/重试不能自动治愈；用 Node 直连把 V08 的预占释放为版本 3，等窗口后断言手机仍显示旧持有人 V08/版本 2、不可领取、且静止期无请求。再次标记语义冲突区及绑定操作，放行点击后新开的流；真实用户点击刷新，要求点击后出现新的公开网络请求且在期限内实际拿到释放名单；恢复时钟/推送并核后端、重选与后续 V05 领取。
2. **F10 新反例与首个结果**：生成器保留原四正五负，新增 `neg-polling-inert-refresh`：只去掉参考轮询变体的 `refreshList` 中 `void store.refresh()`，轮询间隔和其余实现不动；总为六负四正。首轮调试：参考 33/33 48,330ms，轮询正控 33/33 45,508ms，SSE 参考单点 no-op 反例 32/33 仅 UI-12 失败 54,150ms；新轮询 no-op 调试 32/33 仅 UI-12 失败 52,851ms。检查“刷新”不再靠自动同步流量。
3. **F11 真实尺寸**：UI-03 改为 1280×800、UI-06 为 640×900，断言宽高精确、整页与 body 无横溢、所有可见可点控件≥44×44且不被视口裁切；证据 PNG IHDR 实际为 board-1440.png 1440×900，board-1280.png 1280×836，board-390.png 390×844，board-640.png 640×900，history-390.png 390×1376，conflict-409.png 390×844，offline-pending.png 390×844，offline-success-reconnected.png 390×844。此前 r2 的 1280×900/640×844 证据不冒充满足 TASK。
4. **首轮 r3 矩阵的启动偶发与透明处理**：第一次完整矩阵中 `neg-polling-inert-refresh` 的最终运行尝试曾 exit1 31/33，UI-12（目标）之外还带 BEH-15 `failed server did not become healthy on port 52267: `，服务日志仅留 UI 监听；另一个手工调试则 32/33 仅 UI-12。首轮有一个后台重跑未落盘外层 stdout/exit 文件，不能当证据。保留原始 attempt 目录并在私有交付记录中说明，未把基础设施错误混进负控预期。
5. **未证明根因与加固**：对已构建参考副本用独立脚本直接 240 轮顺序起停、各用新端口/新 DB，诊断失败 0（最后样本约 1 秒）；没有复现原始偶发，因此不声称已找到根因。冻结 verifier 的 `RunningApp.start` 改为最多 3 次有界尝试，原调用端口失败后用新的空闲端口；每次 outcome/port/attempt/error 入 `startupHistory`，clean log 打 `STARTUP`，API/UI 写不同日志不再互相覆盖，最后 health 诊断附在错误里。API/UI suite 均把历史并入顶层报告，冷装同样有。业务断言不以重试放宽或重排；最终矩阵汇总 172 次调用/172 次尝试，重试 0、恢复 0、非健康 0。
6. **最终同版原始十三套矩阵（均默认 install/build）**：
- `reference-final` exit 0，33/33，46,047ms，全过。
- `pos-polling-alt-layout` exit 0，33/33，46,858ms，全过。
- `pos-deferred-copy-focus` exit 0，33/33，46,316ms，全过。
- `pos-copy-live` exit 0，33/33，45,303ms，全过。
- `pos-post-refresh` exit 0，33/33，39,556ms，全过。
- `neg-missing-version` exit 1，25/33，37,371ms，失败 `BEH-08` `BEH-09` `BEH-10` `BEH-11` `BEH-12` `BEH-15` `BEH-16` `UI-12`。
- `neg-missing-idempotency` exit 1，28/33，36,184ms，失败 `BEH-10` `BEH-11` `BEH-12` `BEH-13` `BEH-16`。
- `neg-fake-success-rollback` exit 1，15/33，40,759ms，失败 `BEH-04` `BEH-05` `BEH-07` `BEH-08` `BEH-09` `BEH-10` `BEH-11` `BEH-12` `BEH-13` `BEH-14` `BEH-15` `BEH-16` `BEH-17` `UI-07` `UI-08` `UI-09` `UI-12` `UI-13`。
- `neg-mobile-clipped` exit 1，26/33，77,066ms，失败 `UI-05` `UI-06` `REG-03` `UI-10` `UI-11` `UI-12` `UI-13`。
- `neg-no-volunteer-persistence` exit 1，30/33，51,363ms，失败 `UI-11` `UI-12` `UI-13`。
- `neg-polling-inert-refresh` exit 1，32/33，51,939ms，失败 `UI-12`。
- `initial-workspace` exit 1，10/33，142,312ms，失败 `BEH-01` `BEH-02` `BEH-07` `BEH-08` `BEH-09` `BEH-10` `BEH-11` `BEH-12` `BEH-13` `BEH-15` `BEH-16` `UI-02` `UI-04` `UI-05` `UI-06` `UI-07` `UI-08` `UI-09` `REG-03` `UI-10` `UI-11` `UI-12` `UI-13`。
- 私有 `probe-sse-inert-refresh-private` exit 1，32/33，43,311ms，失败 `UI-12`。

公开十一套 518,762ms，原始十三套 704,385ms；公开证据作业只复制选定案例，私有初始与探针原目录留 `runs/`。
7. **两套新空 store 冷装**：先移走旧目标，重新从 r3 干净源码复制不含 node_modules/dist 的参考与初始副本；每次新 store 起初不存在，真实 `install --frozen-lockfile --store-dir <new>` 均 exit0 且 `reused 0 downloaded 159 added 159`，build exit0。参考 `pnpm test` 7/7 exit0（尾 duration_ms 1101.9355）；随后冻结 verifier 33/33 exit0 32,356ms。初始旧测试 3/3 exit0（尾 duration_ms 1340.4152），verifier 10/33 exit1 133,723ms——通过的是旧桌面/规则/CSV片段，失败的是尚未适配的 v2 与移动、离线要求。两套冷装 verifier 合计 166,079ms。
8. **文档/许可/清单与独立复核**：SOURCES/README/verifier README/证据索引按 r3 实际冻结哈希、视口、六负四正、启动重试对等更新；PROVENANCE 与 checksums 在文档冻结后重生。F10 的静态窗只对已列明 HTTP/SSE 路径有实证，不支持 WS/upgrade，也不隔离长轮询/NDJSON/流式 fetch；不声明通用协议证明。主会话独立评审员另行复核本 r3 树，开发方不自签 AC3、不把本文当独立验收签署。
