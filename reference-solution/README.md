# 参考实现（reference-solution）

- `overlay/`：相对初始工程的完整修改/新增文件层。
- `apply.mjs`：将 overlay 应用到 workspace 的**新副本**，默认输出到本目录 `app/`；已有输出会被拒绝以免覆盖。
- `app/`：按 apply 真实生成的完整工程，源码可独立安装/构建/启动；不含 `node_modules`、构建产物或缓存。
- `MIGRATION.md`：按行为/模块解释改了什么与原因。若只想知道题目要求，读根 `TASK.md`，不需要参考内部细节。

## 使用（任何命令都在生成的工程目录内执行）

```sh
# 从仓库根；也可加 --out /absolute/fresh/path
node reference-solution/apply.mjs --out reference-solution/app

cd reference-solution/app
pnpm install --frozen-lockfile
pnpm build
pnpm start           # PORT 可指定端口；QIYA_DB_PATH 可指定临时 SQLite
```

验收普通启动用 `pnpm start`。`pnpm test` 随参考一起迁移为 7 项 Node 行为测试（公开 v2 契约与规则、幂等/改载荷、并发、CSV 保留、志工身份持久化），已实测 7/7 通过 exit0；初始 workspace 仍保留其 3/3 基线。独立 verifier 另以完整 33 条断言在新建临时库上验证（默认会自动 install/build）：

```sh
# 在仓库根；out 放在仓库外的临时/证据目录，别把报告安装产物写回源码树
node verifier/run.mjs --target reference-solution/app --out /tmp/qiya-reference-report
```

参考行为要点：claim/release v2 原子写、版本条件 409、持久幂等回执/改载荷拒绝；SSE 数据同步；手机 IndexedDB 离线待同步；390/640 真正响应式；当前志工在无显式参数时自动恢复；刷新后可重选；历史/键盘/CSV 保留。完整映射见 `MIGRATION.md`。许可见根 `LICENSE.md`。
