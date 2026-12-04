# 实验工作区准入台账

实验室值班人审核哪些实验可以借用隔离主机，以及何时可以把容量交给下一个实验。这个离线工具登记人工批准、主机与项目配额、工作区约束、现场观察和清理。实际主机编排、操作者身份确认和原始证据收集由可信操作环境负责。台账读取结构化摘要，不运行实验、联网或接触真实数据。程序中出现的镜像摘要、产物摘要和人员代号均可用合成数据。

使用 Node.js 22.23.4、内置 SQLite 和 SHA-256。通过 `node cli/workspace.mjs --help` 查看命令，用 `npm test` 跑测试、`npm run build` 核语法、`npm run acceptance` 办一次完整的合成实验、`npm run acceptance:borrow` 在两个项目间办一次结果借用授权、启用与撤回。所有输入时点使用 UTC 毫秒 ISO 格式，结果中的数字时间以 Unix 毫秒表示。JSON 输入可使用文件或 `-`（标准输入）。

## 权限和预约

全站审计员用 `init` 登记 `site`、`projects`、`hosts`、`people`。项目包含 `id`、`title`、`classification`（public 或 controlled）、`limit`（cores、memory、scratch）和 `maxMinutes`。主机含 `id`、`classification`、`capacity`、`erasable` 和获准镜像摘要 `images`。人员有 `id`、`roles`、`projects`、`hosts`。每个项目配置 author、reviewer、operator、observer、custodian、auditor；现场角色绑定主机。名册和台账应由可信人员保管。
`submit` 接受带 `kind` 的业务对象。原编号重试须使用同一身份和同一输入。

| 操作 | 主要字段 | 决定 |
| --- | --- | --- |
| propose | manifest（project、title、image、workingSet、minutes、inputs、resultClass、outputs） | 决定实验方案是否满足项目上限和受控输入要求 |
| decide | plan、fingerprint、decision、until、note | 独立批准具体版本，或退回 |
| reserve | plan、host、start | 在批准时段内同时校验主机和项目容量，签发工作区约束 |
| start | run、profile | 依据现场提交的完整工作区配置重新确认有效资格及容量 |
| cancel | run、note | 由原预约人关闭还未启动的预约 |
| stop-plan | plan、note | 取消待启用，将在用工作区转待停止及清理 |
| restrict-host、clear-host | host 和 reason，或 host、proof（report、runs）、note | 独立办理主机限制与恢复 |
| stop-input、release-input | project、digest、reason，恢复另需 proof | 暂停项目使用指定输入；恢复须有独立依据及旧工作区已结算 |
| grant-borrow | run、project、purpose、note | 上游项目复核员就已 allow 的明确结果，向目的项目与指定用途出具跨项目借用许可 |
| withdraw-borrow | grant、reason | 上游撤回借用许可：取消未开工预约、对已开工工作区下达停止 |

输入卷只读，字段含 id、digest、class、readOnly。输出项是代号；resultClass 为 summary 或 sealed。受控输入只进已批准的受控项目和可验清理的主机。临时容量按预约窗口校验，已启动工作区未结算期间视为仍占用，即使超过预计结束时间。晚开始不会自动延长预约。

## 现场观察和结算

- `observe` 由其他人员提交 `run`、`number`、`observed`、`profile`（约束摘要）、`event`（snapshot 或 exit）与 `artifacts`（每项包含 id、digest、bytes）。从 1 连续取号。可暂存距连续边界不超过 128 的乱序观察。退出必须最后，只有退出可附结果。锚点可用 `trace` 查询。批量 `observation-file` 指定 run 和 items，一批属于一个工作区及同一观察者，每项省略 kind 和 run。
- `cleanup` 登记 run、evidence（退出摘要）、observed、wipe（complete）及 note。清理人须独立于启动者与退出观察者，且所有观察已连续通过收录。差异需通过 `open-case`（run、summary）及 `resolve-case`（case、evidence、note）办理，差异产物仅留审计线索。由独立复核员用 `close`（run、note）结算。
- `review-result` 针对正常完成的摘要结果，字段为 run、manifest（已结算的排序产物列表的规范 JSON SHA-256）、decision（allow 或 hold）、until、reason。项目人员可查询当前许可的产物摘要。用 `withdraw-result`（run、reason）撤回。输入恢复不自动恢复在停用前出具的旧结果许可。

## 跨项目结果借用

研究室的已复核摘要可作为教学组另一项隔离实验的输入。借用是一份独立于项目内结果复核的台账许可，全程以请求号作为借用许可代号（如 `grant-g1`），流水与投影同样可重放、可审计。

- `grant-borrow`（请求号即许可代号）由**上游结果所属项目的复核员**办理，字段 `run`（已正常结算且 `review-result` 为 allow、在窗口内、源输入未停用的结果工作区）、`project`（**目的项目**）、`purpose`（**用途**，≤120 字）、可选 `note`。许可绑定该结果的复核 manifest 与明确摘要代号（产物 digest 列表）；授权范围严格限定“明确结果 + 目的项目 + 用途”三要素。
- 目的项目仍须走自己的 `propose`/`decide`：工作区清单顶层可带 `purpose`，借用输入项带 `borrow`（许可代号）且其 `digest` 必须是许可绑定的摘要代号。教学组复核员独立批准镜像、主机、配额、时长与引用方式；上游许可不替代这一步。
- `reserve`、`start` 与 `preview` 经 `compatible` 统一校验借用闸门：许可存在且未撤回（`borrow_withdrawn`）、`targetProject` 等于方案项目（`borrow_project`）、清单用途与授权用途一致（`borrow_purpose`）、输入摘要属于授权结果（`borrow_digest`）。
- `withdraw-borrow` 由上游复核员办理并记录撤回原因，随后按工作区实际状态分流：**未开工且仍在预约窗口**的引用工作区立即置 `cancelled`（原因 `borrow_withdrawn`，回指许可），不再允许启用或新领用；**已开工**的引用工作区只置 `stopRequested` 并记录 `stopCause={kind:'borrow_withdrawn',grant,...}` 进入停止清理，撤回命令本身不构成清理完成。实际退出观察与产物代号原样保留，经独立 `cleanup` 与 `close` 后以 `stopped` 结算（不释放正常结果句柄）。与该许可无关的教学方案和工作区不受影响。
- 许可撤回后永久失效：任何引用旧代号的新预约/启用都被拒绝。结果随后重新获准时，上游必须另发**新代号**许可（如 `grant-g2`），目的项目据新许可另提方案、另办审批与工作区；旧许可不能复活或用于启动。
- 查询：`borrow` 视图输入 `{grant}` 返回许可三要素、撤回记录及每个引用工作区的阶段/取消/停止原因/清理结算/退出产物事实（授权双方项目成员或全站审计可查）；`borrows` 视图输入 `{project}` 列出与该项目相关的全部许可。`trace` 对借用工作区追加 `borrow_granted`、`borrow_withdrawn` 时间线事件，停止事件携带 `cause` 与 `grant`。`verify-state` 校验方案引用的借用代号完整性与许可来源回指。
- `examples/borrow-acceptance.mjs` 用 CLI 子进程在持久化台账（默认 `evidence/q003-borrow.sqlite`，可用参数覆盖）上实办 studio→classroom 的一份 G1 授权、三个工作区启用、G1 撤回与两类结局收口、无关任务继续、G2 重新获准；结果写入 `evidence/q003-borrow-transcript.json`。运行 `npm run acceptance:borrow`。

## 查询和保存

`query` 输入 `{view,input}`。支持 plan、run、runs、host、observations、case、trace、preview、calendar、input-impact、result、borrow、borrows、utilization 和 cleanup-queue。preview 校验特定预约窗口，calendar 比较可用主机的下一个候选窗口。这两个视图不占用容量。根据项目权限，在 run、observations、trace 和 cleanup-queue 可区分缺失观察、退出、待清理及待结算。
`as-known` 从明确日志位置重放过去的数据，`log` 分页列出处，`verify-state` 核业务引用的完整性。`audit` 重放批准、预约、观察和清理等操作，并校验流水摘要与物化状态。日志完整时可以用 `rebuild` 恢复物化状态。`archive` 保存受限大小的日志前缀；`restore` 仅写空库，且须用另行保管的检查点 `{position,head}` 核验。摘要可信范围依赖隔离存储和独立保存的检查点。
