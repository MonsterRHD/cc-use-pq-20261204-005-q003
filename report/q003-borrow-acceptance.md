# q003 结果借用验收记录：两个项目间的授权、启用与撤回

- 任务：研究室（`studio`）已复核摘要供教学组（`classroom`）作为隔离实验输入；在台账中办理一次可追溯的跨项目结果借用，并核清撤回时未开工与已开工工作区各自的结束方式。
- 办理日期（业务时点）：2026-12-04，业务时钟使用 `examples/data.mjs` 的 `at(tick)`，即 UTC `01:00` 起每 tick 一分钟；台账事件时间为 UTC 毫秒 ISO，查询结果中的时间为 Unix 毫秒。
- 持久化台账：`evidence/q003-borrow.sqlite`（CLI 子进程逐笔办理，35 个流水位置；`*.sqlite*` 按 `.gitignore` 不入库，但文件保留在工作区供核查）。
- 机器可读证据：`evidence/q003-borrow-transcript.json`（每步断言结果与查询快照）。
- 一键复现：`npm run acceptance:borrow`（清空并重建上述台账，内置全部断言；也可 `node examples/borrow-acceptance.mjs /自定义路径.sqlite`）。
- 终态核验：`verify-state` → `consistent`（runs 5、cases 0、borrows 2、issues 0）；`audit` → `verified`，through 35，head `8cffe76559e5195b6c7e56b66c374c509c7346ac7f77339da1d14a874245bcb9`。

## 1. 办理口径与台账机制

| 任务要求 | 台账机制 | 本次实证 |
| --- | --- | --- |
| 上游只对明确结果、目的项目、用途授权 | 新操作 `grant-borrow`：上游项目复核员办理；校验来源 run 已正常结算、`review-result=allow` 且在窗口内、源输入未停用；许可绑定复核 manifest 与明确摘要代号；三要素为 `run`/`project`/`purpose` | 位置 10 `grant-g1`：`studio/src-book`（结果复核 `src-review`，manifest `686ad079…fae41`，摘要代号 `cccc…cccc`）→ 目的项目 `classroom`，用途“教学组隔离实验引用研究室已复核摘要（q003）” |
| 目的项目独立核准如何在工作区使用 | 教学组仍走自己的 `propose`（清单带 `purpose`、借用输入带 `borrow` 代号）与独立 `decide`；上游许可不替代项目审批 | 位置 13 `teacher` 提 `class-p1-propose`；位置 14 `review` 独立批准（fingerprint `c16bea07…2f9e1`，窗口至 02:30） |
| 撤回停止新启用与尚未领用的输入授权 | 新操作 `withdraw-borrow`；`reserve/start/preview` 经 `compatible → requireBorrowAccess` 闸门，撤回后引用旧代号一律 `borrow_withdrawn`；撤回时取消窗口内未开工预约 | 位置 20 撤回 G1；01:24 旧凭据启动被拒 `start_unavailable`，旧方案新预约被拒 `borrow_withdrawn`；位置 28 旧许可补提方案后 01:34 预约仍被拒 |
| 已启动任务不能凭撤回命令算清理完成；保留实际使用事实；按规定停止清理后才结算 | 撤回对已开工 run 只置 `stopRequested` 与 `stopCause={kind:'borrow_withdrawn',grant}`；退出观察/产物原样留存；独立 `cleanup` + `close` 后 outcome 才为 `stopped`，且不释放正常结果句柄 | `class-live`：01:18 启用 → 01:22 停止请求 → 退出证据 `1aaa9fd2…5e077`（产物 `teaching-note` 摘要 `eeee…eeee`）→ 01:29 `keeper` 清理 → 01:30 `review` 结算 `stopped`，`closed.artifacts=[]`，观察与 trace 完整 |
| 与该结果无关的教学任务继续 | 无 `borrow` 引用的方案/工作区不经过借用闸门，撤回级联只扫描引用该许可的 run | `class-other`（输入卷 `course-pack`/`ffff…`，主机 `public`）01:21 启用，01:25 退出、01:26 清理、01:27 结算 `complete` |
| 重新获准后不能用已撤回的旧许可启动 | 撤回许可永久失效（状态机无复活路径）；重新获准必须另发新请求号许可，新方案引用新代号 | 位置 27 新发 `grant-g2`（active）；位置 29–35 凭 G2 的 `new-p1-propose`/`new-run-book` 全程办理并 `complete`；`borrows` 视图列出 G1 `withdrawn`、G2 `active` |

## 2. 实际流水时间线（台账位置与业务时点均来自真实运行）

| 位置 | UTC 时点 | 经办人 | 操作 | 结论 |
| --- | --- | --- | --- | --- |
| 1 | 01:00 | auditor | `init` 名册（site regional-lab；studio=controlled 研究室、classroom=public 教学组；小/大/公共主机与全部角色人员） | initialized |
| 2–3 | 01:01–01:02 | designer / review | 研究室方案 `src-plan`  propose + 独立 approve（至 02:40） | 方案指纹生效 |
| 4–5 | 01:03–01:05 | desk | `src-book` 预约 `small`（01:05–01:20）并 start | running |
| 6–8 | 01:07–01:09 | observer / keeper / review | 退出观察（产物 `summary`=`cccc…`）→ 独立清理（wipe complete）→ 结算 | `complete`，产物句柄入结算 |
| 9 | 01:10 | review | `review-result` allow，manifest=`hash(closed.artifacts)`，窗口至 02:10 | 结果可授权 |
| 10 | 01:12 | review（studio 复核员） | **`grant-borrow` 请求号 `grant-g1`** | active：studio/`src-book` → classroom，指定用途，绑定 `cccc…` |
| 11–12 | 01:13–01:14 | designer / review | 无关教学方案 `other-plan`（输入 `course-pack`）立项并批准 | approved |
| 13–14 | 01:15–01:16 | teacher / review | 教学借用方案 `class-p1-propose`（输入 `lab-summary`=`cccc…` 且 `borrow=grant-g1`，清单 `purpose` 与授权逐字一致）→ 教学组独立 approve（至 02:30） | 工作区用法获目的项目核准 |
| 15–16 | 01:17–01:18 | desk | `class-live` 预约 `small`（01:18–01:30）并按现场 profile 启动 | **已开工队列** |
| 17 | 01:19 | desk | `class-future` 预约 `large`（01:23–01:35），未启动 | **未开工队列** |
| 18–19 | 01:20–01:21 | desk | `class-other` 预约 `public`（01:21–01:31）并启动 | 无关任务运行 |
| 20 | 01:22 | review（上游） | **`withdraw-borrow` `grant-g1`**，原因“引用范围需重新核定” | `cancelled=["class-future"]`，`draining=["class-live"]` |
| — | 01:24 | desk | 对 `class-future` 提交 start | 拒绝 `start_unavailable`（预约已被撤回级联取消） |
| — | 01:24 | desk | 用 `class-p1-propose` 向 `large` 新预约 | 拒绝 `borrow_withdrawn`（旧许可不得新领用） |
| 21–23 | 01:25–01:27 | observer / keeper / review | 无关任务 `class-other` 退出（`worksheet`=`dddd…`）、清理、结算 | **complete**，不受撤回影响 |
| 24–26 | 01:28–01:30 | observer / keeper / review | `class-live` 补录 01:24 的退出（产物 `teaching-note`=`eeee…`，裁决无差异）、独立清理、结算 | **stopped**；使用事实保留，不释放结果句柄 |
| 27 | 01:32 | review | **重新获准，另发 `grant-g2`**（同一明确结果、同一目的项目与用途，新请求号） | active |
| 28 | 01:33 | teacher | 提 `old-p1-propose` 仍引用 `grant-g1` | 提案可登记；01:34 预约被拒 `borrow_withdrawn` |
| 29–30 | 01:35–01:36 | teacher / review | 新方案 `new-p1-propose` 引用 `grant-g2` → 独立 approve（至 02:35） | approved |
| 31–35 | 01:37–01:42 | desk / observer / keeper / review | `new-run-book` 预约 `small`（01:38 起）、启动、退出、清理、结算 | **complete**（新许可启动合法） |
| — | 01:43 | auditor / desk | `borrow`、`borrows`、`runs`、`trace`、`verify-state`、`audit` 查询核对 | consistent / verified |

被拒绝的三次尝试（两次 G1 新启用/新领用、一次旧凭据启动）按台账事务规则回滚，不产生流水位置；其拒绝代码由验收脚本断言并记录在本报告第 1 节。

## 3. 未开工与已开工各自怎样结束（验收核清）

教学组项目终态工作区计数（`query runs project=classroom`，01:43）：`{cancelled: 1, stopped: 1, complete: 2}`。

1. **未开工：`class-future`（主机 `large`，预约 01:23–01:35，`startedAt=null`，观察 0 条）**
   - 撤回命令在位置 20 级联将其置为 `cancelled = {at: 01:22, reason: "borrow_withdrawn", grant: "grant-g1", by: "review"}`。
   - `run` 视图 `status=cancelled` 并携带取消原因与许可回指；`borrow` 视图中 `phase=cancelled`、`exit=null`。
   - 01:24 试图启动被 `start_unavailable` 拒绝；取消后容量占用计算（`occupied`）对其返回空，配额即时释放。
   - 结束方式：**随上游撤回直接取消，没有任何实际使用事实需要保全**；旧许可下不得再以任何方式启用。
2. **已开工：`class-live`（主机 `small`，01:18 启动，资源 1 核/256 MiB/512 MiB）**
   - 撤回不删除、不强制完结：位置 20 仅置 `stopRequested=01:22` 与 `stopCause`；`run` 视图状态先为 `stop_requested`。
   - 实际使用事实保留在台账：序号 1 退出观察（业务时点 01:24、收录 01:28），证据摘要 `1aaa9fd25f49cfc203ffa6ab0298c2ecdcf36a64ba3ab5a07619c2b2ec55e077`，裁决 `reasons=[]`，附产物项 `{id:"teaching-note", digest:"eeee…eeee", bytes:96}`；`observations` 与 `trace` 均可锚定。
   - 按规定走完停止后流程：`keeper`（独立于启动者 `desk` 与退出观察者 `observer`）01:29 凭同一退出证据登记 `wipe=complete` 清理；`review`（独立复核员）01:30 `close`，因 `stopRequested !== null` 且无未决差异，结算 outcome=**`stopped`**，`closed.artifacts=[]`（不作为正常完成释放摘要句柄）。
   - `trace` 时间线按时间排序含 `borrow_granted`（01:12，带 G1 三要素）、`stop_requested`（带 `cause=borrow_withdrawn, grant=grant-g1`）、`borrow_withdrawn`（01:22，带原因）、`cleanup`、`closed=stopped`，形成完整因果链。
   - 结束方式：**撤回只下达停止；保留实际使用证据；经独立清理与复核后才以 stopped 结算**。
3. **无关任务：`class-other` 与重新获准后的 `new-run-book` 均 `complete`**，证明撤回的影响面精确收敛到引用该许可的工作区，教学组其他任务继续，新许可下的工作区可正常办理。

## 4. 值班员现在如何查到“原结果是否允许本组使用”

不再需要人工抄摘要代号：在台账中以借用许可代号查询即可得到授权三要素、当前状态与全部关联工作区结局。例如（以值班员 `desk` 身份，业务时点 01:43）：

```bash
node cli/workspace.mjs evidence/q003-borrow.sqlite query desk \
  2026-12-04T01:43:00.000Z - <<'JSON'
{"view":"borrow","input":{"grant":"grant-g1"}}
JSON
```

返回要点（实跑输出）：`grant.id=grant-g1`，`source=studio/src-book`，`target=classroom`，`purpose=…`，`status=withdrawn` 及撤回原因；`runs` 中 `class-future → cancelled/borrow_withdrawn`、`class-live → closed/stopped` 且 `exitArtifacts=["teaching-note:eeeeeeee"]`。`query borrows {project:"classroom"}` 可列出 G1/G2 两份许可及其状态。

## 5. 代码与测试变更

- 新增 `policy/borrow.mjs`：`grantBorrow`、`withdrawBorrow`、`requireBorrowAccess`、`borrowReport`、`borrowList` 与引用解析；状态表 `state.borrows`。
- `policy/manifest.mjs`：清单支持可选 `purpose`；输入项支持可选 `borrow` 许可代号（仍严格校验字段与 SHA-256）。
- `admission/runs.mjs`：`compatible`（reserve/start/preview 共用）接入借用闸门。
- `storage/operations.mjs`：注册 `grant-borrow`、`withdraw-borrow` 两个流水操作，初始状态含 `borrows: {}`（重放/归档/恢复天然兼容）。
- `report/queries.mjs`：新增 `borrow`、`borrows` 视图；`run` 展示补充 `cancelled`（原因/许可回指/经办人）与 `stopCause`。
- `report/trace.mjs`：借用授权/撤回事件入时间线，停止与取消事件携带借用因果。
- `report/invariants.mjs`：`verify-state` 增加借用许可来源回指、结果绑定与方案引用完整性校验，并输出 `borrows` 计数。
- 新增 `test/borrow.test.mjs`（2 个测试）：完整两项目生命周期与两类结局/重新获准；授权三要素与四类闸门拒绝、重复撤回、无 allow 结果不得授权。
- 新增 `examples/borrow-acceptance.mjs` 与 npm 脚本 `acceptance:borrow`；更新 `README.md`。

## 6. 验证结果

- `npm run build`（对全部 cli/policy/admission/observations/storage/report/examples/test 的 `.mjs` 做 `node --check`）：通过。
- `npm test`：**23/23 通过**（基线 21 个测试保持全绿，新增 2 个借用测试）。
- `npm run acceptance`（原有合成实验端到端）：通过，输出 `{"rejected":"host_capacity","pending":"pending","drained":2,"outcome":"held","free":"next-run","verified":12}`。
- `npm run acceptance:borrow`（本次 q003 验收）：通过，终态 `{"ok":true, … "ledger":{"verify":"consistent","audit":"verified","through":35}}`。
- 对落盘台账独立执行 `audit`（verified/through 35）与 `verify-state`（consistent，issues 0），并用 `log` 核对 35 个流水位置与操作类型，与本报告时间线一致。
