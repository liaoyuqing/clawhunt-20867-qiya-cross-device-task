# QIYA 栖芽题包许可与署名

**版权所有者 / 署名单位：** AsterCode · delivery-20867（虚构 QIYA 题包的原作者）。本仓库不是真实社区、公益机构或生产系统的发布物。

本仓库采用分许可方式；SPDX 标识同时写入逐文件 `PROVENANCE.csv`。第三方依赖不在本节的授权范围内，其原许可证原文随附于 `THIRD_PARTY/`。

## 1. 软件、评测与对照：MIT

适用对象：`workspace/qiya-duty/` 的原创初始工程源码、测试与配置；`reference-solution/` 的原创迁移源码、overlay、`apply.mjs`、参考工程 `app/`；`verifier/` 的独立验收代码；`controls/make-controls.mjs`。SPDX：`MIT`。

许可权利包括为任何目的使用、复制、修改、合并、发布、发行、再许可和销售副本，包括用于人工智能训练、微调、评测和合成数据生成；条件为保留版权声明和许可声明。软件按“原样”提供，无担保。

```text
MIT License

Copyright (c) 2026 AsterCode · delivery-20867 (QIYA original task package)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 2. 题面、合成数据、文档与证据：CC BY 4.0

适用对象：`TASK.md`、`USER_TRAJECTORY.md`、原创说明文档与许可/来源文档；`fixtures/generate-seed.mjs` 的合成数据表与 `fixtures/seed.sql`（品牌“栖芽 QIYA”、棚名、志工姓名、资格、班表、维护封棚、预占、历史）；界面文案与自绘图形/CSS 表现；`evidence/` 中由本包产生的验收报告、日志、截图、CSV 与浏览器 trace。SPDX：`CC-BY-4.0`（文档及生成证据）；纯合成数据表可选择适用 `CC-BY-4.0`。

法律文本：<https://creativecommons.org/licenses/by/4.0/legalcode>（简式摘要：<https://creativecommons.org/licenses/by/4.0/>）。

**明确允许**：复制、再分发、修改、改写、加工、翻译、汇编、制作衍生作品，用于商业或非商业用途，用于人工智能训练、微调、评测、红队测试和合成数据；允许在保留以下署名并标明变更的前提下再许可衍生作品。

**署名建议：** `基于 AsterCode · delivery-20867 的《栖芽 QIYA》原创合成题包，CC BY 4.0；如已修改请标明变更。` 保留本许可链接及作者署名即可；不得暗示原作者为你的衍生版本、真实客户或生产数据背书。

**变更说明：** 修改、删减或将本包并入其他作品时，应注明已变更并保留署名。CC BY 4.0 不授予商标权；本包不含真实 QIYA 商标、客户标志、真人照片、真实生产数据、有效凭证或隐私信息。

## 3. 第三方与边界

- npm 依赖及 Playwright/Chromium 浏览器二进制不属于上述原创许可；见 `THIRD_PARTY.md`、`THIRD_PARTY/` 及锁文件。安装依赖不等于将它们重新许可为 MIT/CC BY。
- `verifier/` 的源码原创且为 MIT；它调用单独下载的 Playwright/Chromium，其许可与分发条件由各自项目规定。
- `reference-solution/overlay/` 与 `reference-solution/app/` 包含同一参考实现的补丁层与完整物化副本；重复文件用于免安装审阅，不改变许可。
- `THIRD_PARTY/` 的原许可证文字保持不变，仅随发行再分发；要修改第三方代码须遵循其原许可证。

交付作者不冒用任何真实公司、客户、评审员或外部工程师的署名。独立评审完成前，`REVIEW.md` 明确标示为待签署，不能把本许可或原始日志当作人工认证。