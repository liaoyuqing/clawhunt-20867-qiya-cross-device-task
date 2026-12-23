# 参考迁移说明（v1.4 → v2）

`apply.mjs` 把 `workspace/qiya-duty/` 复制到全新的 `--out`（默认 `reference-solution/app/`），跳过安装与构建产物，再覆盖 `reference-solution/overlay/` 中所有修改/新增文件。`app/` 是按该流程真实生成的完整可构建参考工程，方便只读审阅；`overlay/` 是便于看清差异的补丁层。默认拒绝覆盖已存在输出，且禁止输出到 workspace/overlay 内部。

**真实生成命令（交付时在仓库根运行）：**

```sh
node reference-solution/apply.mjs --out reference-solution/app
cd reference-solution/app
pnpm install --frozen-lockfile && pnpm build && pnpm start
```

已有“干净输出”时可省略 `--out`。重新应用必须给一个新的、不存在的目录，不把 `app/` 当源再次应用。依赖和浏览器缓存不提交，见 `.gitignore`。

## 迁移点与理由

### 1. 契约版本化而非偷偷改变旧载荷

`overlay/packages/contracts/src/index.ts` 将公开契约升级为 `qiya-duty-v2` / `CONTRACT_VERSION=2`。claim/release 请求为 strict `{volunteerId, expectedVersion, clientMutationId}`；保留既有规则错误码并加入 `STALE_VERSION`、`IDEMPOTENCY_PAYLOAD_MISMATCH`。回执 schema 含动作、班次、请求志工、真实 `holderId`、提交后版本与带时区时间。本参考刻意 strict：缺字段、坏类型、非法键均 400 `VALIDATION`；不把未知字段静默丢弃后误以为并发条件已生效。规则失败不写成功回执，同键后可用于合法请求。

### 2. SQLite 持久幂等、版本条件与事务

`apps/api/src/db.ts` 打开数据库时建 `mutation_receipts`（主键 `volunteer_id, mutation_id`），旧数据库也可升级；保留种子其余表。`read.ts` 的 health/roster 都公布 v2 契约。`server.ts` 每次写都在 `BEGIN IMMEDIATE` 事务内：
1. 先查该志工的键。已存在时比较对 `[action, shiftId, volunteerId, expectedVersion]` 计算的载荷哈希：不同则 409 `IDEMPOTENCY_PAYLOAD_MISMATCH`；相同则原样返回已存回执（即便数据库版本已经前进/服务重启），不再执行第二次写。
2. 新键才检查班次存在、`shift.version === expectedVersion`（否则 409 `STALE_VERSION` 并回传当前班次）和 domain 规则；更新用 `WHERE id=? AND version=?` 条件，校验影响行数，再插入回执，最后 `COMMIT`。任何异常/Taken 等回滚，不会出现“先报成功再回滚”。
3. 只有提交后才广播 roster-changed。SSE 是提示刷新，不是真值来源；GET roster/history 是公开接口。

这选择了 SQLite 事务 + 条件更新 + 唯一回执作为真相，而不是只靠浏览器乐观更新或进程内存 Map；因此服务重启、并发同键、并发不同志工仍可证明。`rawMutationId` 只作为输入经契约校验，不拼入 SQL。

### 3. React 共享数据层与离线队列

`apps/web/src/useRoster.ts` 抽出选择志工、名单/历史拉取、真实回执写入本地缓存、SSE 订阅（收到后刷新）、乐观更新撤回等共享逻辑；桌面网格与移动面板都从同一 store 读。`offlineQueue.ts` 用 IndexedDB（库 `qiya-duty` / store `pending-mutations`）持久待同步项。`sendMutation` 网络失败不当成功；领取/释放先产生持久待同步，收到真实回执才更新已提交名单。每 1.5 秒以及在线事件触发 flush，沿用原 key/expectedVersion，不会偷偷换键。

`STALE_VERSION` 时移出待同步项、应用冲突响应中的当前版本/持有人/姓名、刷新并呈现可操作冲突提示；刷新会真实请求名单，未解决冲突提示保留到用户显式重新选择。`sw.js` 仅缓存静态 shell，不缓存 API/写请求；POST 不经过缓存，因此离线操作不会由 SW 重放。`volunteerMemory.ts` 将当前志工保存在 localStorage，URL 显式参数优先；无参数 reload 或从根 URL 重开能恢复原志工，损坏/不可用存储安全降级。已适配的 `tests/legacy.test.mjs` 在本参考为 7/7 通过，含身份恢复回归。

### 4. 响应式布局与桌面回归

- `styles.css` 保留桌面样式并新增 ≤900px 的移动层：日期条、班次卡、固定底部动作提示/按钮、≥44px 目标、焦点可见，390/640 不横向溢出。桌面 ≥1280 保留周网格。
- `MobileBoard.tsx` 是移动呈现；`WeekGrid.tsx` 保留四向焦点移动，按当前棚 id 生成焦点坐标；`App.tsx` 增加三棚切换状态并把同一棚的班次传入桌面网格，兼容历史视图/导出。
- `csv.ts`、`labels.ts` 的旧导出格式/状态语义复用，不改 CSV 文件名、BOM、列头、顺序或时区格式。`HistoryPanel.tsx` 保留桌面表格与导出，移动亦可达。
- 颜色/字体全部来自本仓 CSS，无外部图片、字体、CDN、遥测或真实服务。

## 非唯一实现声明

参考用了 SSE + `.mobile-board` 类名 + `mutation_receipts` 表；这些都不是验收要求本身。`controls/make-controls.mjs` 生成四个等价正对照，以及六个有意残缺的负对照（其中 `neg-polling-inert-refresh` 保留真实 220ms 轮询、只把刷新按钮处理函数置空，用来验证 F10 不再由轮询自动治愈冒充刷新）。四个等价正对照：`pos-polling-alt-layout` 去掉客户端 EventSource、改 220ms 在线轮询并换成另一套 DOM/类名/无 aria-label 卡片；`pos-deferred-copy-focus` 离线先探可达性、把写请求延后到联网，动作使用更短文案、月日日期、box-shadow 焦点；`pos-copy-live` 去掉“冲突”字面并用 aria-live 反馈替代 role alert/status；`pos-post-refresh` 把显式刷新及同步唤醒改为真实 POST `/api/refresh-state` 取快照而非 GET。四枚正对照与参考在同一最终 verifier 下实测均 33/33 exit0（六个负对照各自被目标断言抓住；具体数值见 `evidence/README.md`）。正确实现可以使用已实测的 HTTP 轮询或 HTTP SSE、不同表名/布局/状态库，只要外部行为可观察地满足 `TASK.md`。验收器不是任意实时协议的通用证明：F10 因果静止只冻结页面 timers 并暂停既有 `text/event-stream` 投递，代理不支持 WebSocket upgrade，long-poll、NDJSON/streaming fetch 等其他推送未做正控；详见 `verifier/README.md` 的覆盖边界。

## 未包含范围

无生产部署、真实账号/密码体系、真实数据、短信/邮件、真实硬件或跨时区；不冒用外部服务。本题包验收环境为 Node 22 + pnpm 11，原始证据在 Windows 生成；跨平台等价环境应满足同一公开契约。