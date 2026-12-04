import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { at, finish, image, roster } from './data.mjs';
import { hash } from '../policy/values.mjs';

// q003 验收：在两个项目（studio 研究室 / classroom 教学组）之间，
// 经真实 CLI 与持久化 SQLite 台账办理一份结果借用的授权、启用与撤回，
// 核清未开工与已开工工作区各自的结束方式，并验证重新获准后旧许可不可用。
// 用法：node examples/borrow-acceptance.mjs [DB路径]
const here = dirname(fileURLToPath(import.meta.url));
const evidenceDir = join(here, '..', 'evidence');
const db = process.argv[2] ?? join(evidenceDir, 'q003-borrow.sqlite');
const transcriptPath = join(evidenceDir, 'q003-borrow-transcript.json');
const command = fileURLToPath(new URL('../cli/workspace.mjs', import.meta.url));

const PURPOSE = '教学组隔离实验引用研究室已复核摘要（q003）';
const SUMMARY_DIGEST = 'c'.repeat(64); // 研究室已复核摘要代号（examples/data.mjs 的 artifact.digest）
const CLASS_RESOURCES = { cores: 1, memory: 256, scratch: 512 };

mkdirSync(dirname(db), { recursive: true });
for (const suffix of ['', '-wal', '-shm']) rmSync(db + suffix, { force: true });

function invoke(commandName, actor, args, data, exit = 0) {
  const result = spawnSync(process.execPath,
    ['--disable-warning=ExperimentalWarning', command, db, commandName, actor, ...args], {
      encoding: 'utf8', input: data === undefined ? undefined : JSON.stringify(data),
    });
  assert.equal(result.status, exit, result.stderr);
  const output = exit
    ? result.stderr.trim().split('\n').find((line) => line.startsWith('{'))
    : result.stdout;
  return JSON.parse(output);
}

const submit = (request, actor, tick, data) =>
  invoke('submit', actor, [at(tick), request, '-'], data).result;
const reject = (request, actor, tick, data, code) => {
  const answer = invoke('submit', actor, [at(tick), request, '-'], data, 1);
  assert.equal(answer.code, code, `请求 ${request} 应被拒为 ${code}，实际 ${answer.code}: ${answer.message}`);
  return answer;
};
const query = (view, input, tick, actor = 'auditor') =>
  invoke('query', actor, [at(tick), '-'], { view, input });
const verifyState = () => invoke('verify-state', 'auditor', []);
const audit = () => invoke('audit', 'auditor', []);

function borrowManifest(grant, over = {}) {
  return {
    project: 'classroom',
    title: '教学组隔离实验：引用研究室已复核摘要',
    image,
    workingSet: { ...CLASS_RESOURCES },
    minutes: 12,
    inputs: [{
      id: 'lab-summary', digest: SUMMARY_DIGEST, class: 'public', readOnly: true,
      ...(grant ? { borrow: grant } : {}),
    }],
    purpose: PURPOSE,
    resultClass: 'summary',
    outputs: ['teaching-note'],
    ...over,
  };
}
function otherManifest() {
  return {
    project: 'classroom', title: '与借用无关的常规教学任务', image,
    workingSet: { ...CLASS_RESOURCES }, minutes: 10,
    inputs: [{ id: 'course-pack', digest: 'f'.repeat(64), class: 'public', readOnly: true }],
    resultClass: 'summary', outputs: ['worksheet'],
  };
}

const transcript = { db, at: new Date().toISOString(), checks: {}, snapshots: {} };
function check(name, value) { transcript.checks[name] = value; }

// 0. 全站审计员登记名册（含 studio 研究室与 classroom 教学组及各自职责人员）。
invoke('init', 'auditor', [at(0), 'init', '-'], roster());

// 1. 上游研究室完成实验、独立清理结算，并把正常摘要复核为 allow。
const srcPlan = submit('src-plan', 'designer', 1, {
  kind: 'propose',
  manifest: {
    project: 'studio', title: '研究室实验：两份信息组织方式比较', image,
    workingSet: { cores: 2, memory: 512, scratch: 1024 }, minutes: 15,
    inputs: [{ id: 'local', digest: 'b'.repeat(64), class: 'public', readOnly: true }],
    resultClass: 'summary', outputs: ['summary'],
  },
});
submit('src-approve', 'review', 2, {
  kind: 'decide', plan: srcPlan.id, fingerprint: srcPlan.fingerprint, decision: 'approve',
  until: at(100), note: '研究室复核限制与窗口',
});
const src = submit('src-book', 'desk', 3, { kind: 'reserve', plan: srcPlan.id, host: 'small', start: at(5) });
submit('src-start', 'desk', 5, { kind: 'start', run: src.id, profile: src.profile });
submit('src-exit', 'observer', 7, finish(src, 1, 7));
const srcTrace = query('trace', { run: src.id }, 8);
submit('src-clean', 'keeper', 8, {
  kind: 'cleanup', run: src.id, evidence: srcTrace.verifiedExit, observed: at(8),
  wipe: 'complete', note: '研究室工作区独立清理完成',
});
const srcClose = submit('src-close', 'review', 9, { kind: 'close', run: src.id, note: '研究室结果结算' });
assert.equal(srcClose.status, 'complete');
submit('src-review', 'review', 10, {
  kind: 'review-result', run: src.id, manifest: hash(srcClose.artifacts),
  decision: 'allow', until: at(70), reason: '摘要经复核，允许按约定用途借给教学组',
});
check('source_result_complete_allow', { run: src.id, manifest: hash(srcClose.artifacts), until: at(70) });

// 2. 上游出具借用授权 G1：明确结果 + 目的项目 classroom + 用途。
const g1 = submit('grant-g1', 'review', 12, {
  kind: 'grant-borrow', run: src.id, project: 'classroom', purpose: PURPOSE,
  note: 'q003 跨项目结果借用授权 G1',
});
assert.equal(g1.status, 'active');
assert.deepEqual(g1.handles, [SUMMARY_DIGEST]);
check('grant_g1_active', g1);

// 3. 与借用无关的教学任务立项并独立批准（不同输入卷）。
const otherPlan = submit('other-plan', 'designer', 13, { kind: 'propose', manifest: otherManifest() });
submit('other-approve', 'review', 14, {
  kind: 'decide', plan: otherPlan.id, fingerprint: otherPlan.fingerprint, decision: 'approve',
  until: at(90), note: '常规教学方案核准',
});

// 4. 目的项目独立核准“如何在工作区使用”：教师提方案，教学组复核员批准具体版本。
const p1 = submit('class-p1-propose', 'teacher', 15,
  { kind: 'propose', manifest: borrowManifest('grant-g1') });
submit('class-p1-approve', 'review', 16, {
  kind: 'decide', plan: p1.id, fingerprint: p1.fingerprint, decision: 'approve',
  until: at(90), note: '教学组独立核准隔离主机、镜像、配额与引用方式',
});

// 5. 一份授权下实际启用两个教学工作区 + 一个无关教学工作区。
const live = submit('class-live', 'desk', 17,
  { kind: 'reserve', plan: p1.id, host: 'small', start: at(18) });
submit('class-live-start', 'desk', 18, { kind: 'start', run: live.id, profile: live.profile });
const future = submit('class-future', 'desk', 19,
  { kind: 'reserve', plan: p1.id, host: 'large', start: at(23) });
const other = submit('class-other', 'desk', 20,
  { kind: 'reserve', plan: otherPlan.id, host: 'public', start: at(21) });
submit('class-other-start', 'desk', 21, { kind: 'start', run: other.id, profile: other.profile });
check('activations_before_withdrawal', {
  live: { id: live.id, host: 'small', start: at(18) },
  future: { id: future.id, host: 'large', start: at(23), started: false },
  other: { id: other.id, host: 'public', start: at(21) },
});

// 6. 上游撤回 G1：停止新启用与尚未领用/未开工的授权，已开工转停止清理。
const withdrawn = submit('withdraw-g1', 'review', 22, {
  kind: 'withdraw-borrow', grant: 'grant-g1', reason: '上游复核认为引用范围需重新核定，撤回本借用许可',
});
assert.equal(withdrawn.status, 'withdrawn');
assert.deepEqual(withdrawn.cancelled, ['class-future']);
assert.deepEqual(withdrawn.draining, ['class-live']);
check('withdraw_g1_cascade', withdrawn);
transcript.snapshots.borrow_g1_at_withdraw = query('borrow', { grant: 'grant-g1' }, 23);

// 7. 撤回后旧许可不能再启用或新领用。
reject('start-old-future', 'desk', 24, { kind: 'start', run: future.id, profile: future.profile }, 'start_unavailable');
reject('old-claim-book', 'desk', 24,
  { kind: 'reserve', plan: p1.id, host: 'large', start: at(40) }, 'borrow_withdrawn');
check('old_permit_blocked_after_withdraw', ['start class-future -> start_unavailable', 'new reserve under G1 -> borrow_withdrawn']);

// 8. 无关教学任务继续：退出、独立清理、复核结算为 complete。
submit('other-exit', 'observer', 25,
  finish(other, 1, 25, [{ id: 'worksheet', digest: 'd'.repeat(64), bytes: 80 }]));
const otherTrace = query('trace', { run: other.id }, 26);
submit('other-clean', 'keeper', 26, {
  kind: 'cleanup', run: other.id, evidence: otherTrace.verifiedExit, observed: at(26),
  wipe: 'complete', note: '无关教学任务清理完成',
});
const otherClose = submit('other-close', 'review', 27, { kind: 'close', run: other.id, note: '无关教学任务正常结算' });
assert.equal(otherClose.status, 'complete');
check('unrelated_task_continues', { run: other.id, outcome: otherClose.status });

// 9. 已开工的借用工作区保留实际使用事实：退出证据与产物代号留存，
//    经独立清理与复核后按 stopped 结算（撤回命令本身不算清理完成）。
submit('live-exit', 'observer', 28,
  finish(live, 1, 24, [{ id: 'teaching-note', digest: 'e'.repeat(64), bytes: 96 }]));
const liveTrace = query('trace', { run: live.id }, 29);
submit('live-clean', 'keeper', 29, {
  kind: 'cleanup', run: live.id, evidence: liveTrace.verifiedExit, observed: at(29),
  wipe: 'complete', note: '按停止规定完成擦除与清理',
});
const liveClose = submit('live-close', 'review', 30, { kind: 'close', run: live.id, note: '停止后清理已核，结算为 stopped' });
assert.equal(liveClose.status, 'stopped');
assert.deepEqual(liveClose.artifacts, []);
check('started_borrowed_run_settled_stopped', { run: live.id, outcome: liveClose.status, artifacts: liveClose.artifacts });

// 10. 核清两个队列的最终结局与可追溯锚点。
transcript.snapshots.borrow_g1_final = query('borrow', { grant: 'grant-g1' }, 31);
transcript.snapshots.run_live = query('run', { run: live.id }, 31);
transcript.snapshots.run_future = query('run', { run: future.id }, 31);
transcript.snapshots.classroom_runs = query('runs', { project: 'classroom' }, 31, 'class-audit');
transcript.snapshots.live_observations = query('observations', { run: live.id }, 31);
transcript.snapshots.live_trace = query('trace', { run: live.id }, 31);
assert.equal(transcript.snapshots.run_future.status, 'cancelled');
assert.equal(transcript.snapshots.run_future.cancelled.reason, 'borrow_withdrawn');
assert.equal(transcript.snapshots.run_live.status, 'stopped');
assert.equal(transcript.snapshots.classroom_runs.counts.stopped, 1);
assert.equal(transcript.snapshots.classroom_runs.counts.cancelled, 1);
assert.equal(transcript.snapshots.classroom_runs.counts.complete, 1);
const traceKinds = transcript.snapshots.live_trace.timeline.map((event) => event.kind);
assert.ok(traceKinds.includes('borrow_granted') && traceKinds.includes('borrow_withdrawn'));

const stateCheck = verifyState();
assert.equal(stateCheck.status, 'consistent', JSON.stringify(stateCheck.issues));
const auditBefore = audit();
assert.equal(auditBefore.status, 'verified');
check('state_and_audit_after_winddown', { verify: stateCheck.status, audit: auditBefore.status, through: auditBefore.through });

// 11. 结果随后重新获准：上游另发新许可 G2；旧 G1 即使补提方案也不能领用。
const g2 = submit('grant-g2', 'review', 32, {
  kind: 'grant-borrow', run: src.id, project: 'classroom', purpose: PURPOSE,
  note: '重新获准后另行出具的借用许可 G2',
});
assert.equal(g2.status, 'active');
check('grant_g2_reissued', g2);
const oldPlan = submit('old-p1-propose', 'teacher', 33,
  { kind: 'propose', manifest: borrowManifest('grant-g1', { title: '试图沿用已撤回 G1 的方案' }) });
reject('old-reserve-after-reggrant', 'desk', 34,
  { kind: 'reserve', plan: oldPlan.id, host: 'large', start: at(40) }, 'borrow_withdrawn');

// 12. 凭新许可 G2 走新方案、新独立审批、新工作区，正常启用并结算。
const newPlan = submit('new-p1-propose', 'teacher', 35,
  { kind: 'propose', manifest: borrowManifest('grant-g2', { title: '重新获准后的教学隔离实验' }) });
submit('new-p1-approve', 'review', 36, {
  kind: 'decide', plan: newPlan.id, fingerprint: newPlan.fingerprint, decision: 'approve',
  until: at(95), note: '按新借用许可独立核准工作区用法',
});
const regrant = submit('new-run-book', 'desk', 37,
  { kind: 'reserve', plan: newPlan.id, host: 'small', start: at(38) });
submit('new-run-start', 'desk', 38, { kind: 'start', run: regrant.id, profile: regrant.profile });
submit('new-run-exit', 'observer', 40,
  finish(regrant, 1, 40, [{ id: 'teaching-note', digest: 'e'.repeat(64), bytes: 96 }]));
const newTrace = query('trace', { run: regrant.id }, 41);
submit('new-run-clean', 'keeper', 41, {
  kind: 'cleanup', run: regrant.id, evidence: newTrace.verifiedExit, observed: at(41),
  wipe: 'complete', note: '新许可工作区清理完成',
});
const regrantClose = submit('new-run-close', 'review', 42,
  { kind: 'close', run: regrant.id, note: '凭新许可办理的工作区正常结算' });
assert.equal(regrantClose.status, 'complete');
check('regrant_run_completes', { grant: 'grant-g2', run: regrant.id, outcome: regrantClose.status });

// 13. 最终台账核对与流水审计。
transcript.snapshots.borrows_classroom = query('borrows', { project: 'classroom' }, 43, 'desk');
transcript.snapshots.borrow_g2_final = query('borrow', { grant: 'grant-g2' }, 43);
transcript.snapshots.classroom_runs_final = query('runs', { project: 'classroom' }, 43, 'class-audit');
assert.deepEqual(transcript.snapshots.borrows_classroom.grants.map((grant) => grant.id),
  ['grant-g1', 'grant-g2']);
assert.equal(transcript.snapshots.borrows_classroom.grants[0].status, 'withdrawn');
assert.equal(transcript.snapshots.borrows_classroom.grants[1].status, 'active');
assert.equal(transcript.snapshots.borrow_g2_final.runs[0].closed.outcome, 'complete');
const finalState = verifyState();
const finalAudit = audit();
assert.equal(finalState.status, 'consistent', JSON.stringify(finalState.issues));
assert.equal(finalAudit.status, 'verified');
check('final_state_and_audit', { verify: finalState.status, audit: finalAudit.status, through: finalAudit.through, borrows: finalState.borrows });

writeFileSync(transcriptPath, JSON.stringify(transcript, null, 2) + '\n', { mode: 0o644 });
console.log(JSON.stringify({
  ok: true,
  db,
  transcript: transcriptPath,
  summary: {
    source: { run: src.id, result: 'allow' },
    grants: { g1: 'withdrawn', g2: 'active' },
    notStartedEnding: { run: future.id, ending: 'cancelled', reason: 'borrow_withdrawn' },
    startedEnding: { run: live.id, ending: 'stopped', factsRetained: true },
    unrelated: { run: other.id, ending: 'complete' },
    regrant: { grant: 'grant-g2', run: regrant.id, ending: 'complete' },
    oldPermitAttempts: ['start class-future -> start_unavailable', 'reserve G1 -> borrow_withdrawn'],
    ledger: { verify: finalState.status, audit: finalAudit.status, through: finalAudit.through },
  },
}, null, 2));
