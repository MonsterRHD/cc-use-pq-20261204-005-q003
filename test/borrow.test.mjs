import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artifact, at, image, resources } from '../examples/data.mjs';
import { hash } from '../policy/values.mjs';
import { consistency } from '../report/invariants.mjs';
import { setup } from './setup.mjs';

const PURPOSE = '教学组隔离实验引用研究室已复核摘要（q003）';
const SUMMARY_DIGEST = artifact.digest; // 'c'*64：研究室已复核摘要代号
// 教学组项目配额为 4 核 / 4096 MiB / 8192 MiB；同窗口可能有三个教学工作区，
// 故借用工作区采用 1 核小档，保证撤回前的重叠预约仍在项目与主机容量内。
const CLASS_RESOURCES = { cores: 1, memory: 256, scratch: 512 };

function borrowManifest(grant, over = {}) {
  return {
    project: 'classroom',
    title: '教学组隔离实验：引用研究室摘要',
    image,
    workingSet: { ...CLASS_RESOURCES },
    minutes: 12,
    inputs: [{
      id: 'lab-summary', digest: SUMMARY_DIGEST, class: 'public', readOnly: true,
      borrow: grant,
    }],
    purpose: PURPOSE,
    resultClass: 'summary',
    outputs: ['teaching-note'],
    ...over,
  };
}

// 研究室侧完成一个正常结算并经独立复核 allow 的摘要结果。
function publishSource(f) {
  f.plan('src-plan', 1);
  const src = f.book('src-ticket', 3, 'src-plan', 'small', 5);
  f.start(src, 5);
  f.exit(src, 1, 7);
  f.clear(src, 8);
  const closed = f.close(src, 9);
  assert.equal(closed.status, 'complete');
  f.run('src-review', 'review', 10, {
    kind: 'review-result', run: src.id, manifest: hash(closed.artifacts),
    decision: 'allow', until: at(70), reason: '复核摘要可供约定用途引用',
  });
  return { src, closed };
}

function auditConsistent(f) {
  const point = f.ledger.audit('auditor');
  const report = consistency(f.ledger.read(), 'auditor', point);
  assert.equal(report.status, 'consistent', JSON.stringify(report.issues));
  assert.equal(point.status, 'verified');
  return report;
}

test('result borrowing across two projects: grant, activate, withdraw, settle both cohorts, re-grant anew', (t) => {
  const f = setup();
  t.after(() => f.ledger.close());
  const { src } = publishSource(f);

  // 上游（研究室复核员）只就明确结果、目的项目与用途出具借用许可 G1。
  const g1 = f.run('grant-g1', 'review', 12, {
    kind: 'grant-borrow', run: src.id, project: 'classroom', purpose: PURPOSE, note: 'q003 第一次授权',
  });
  assert.equal(g1.id, 'grant-g1');
  assert.equal(g1.status, 'active');
  assert.deepEqual(g1.handles, [SUMMARY_DIGEST]);

  // 与借用无关的教学任务先行立项（不同输入卷）。
  f.plan('other-plan', 13, {
    project: 'classroom', title: '无关的常规教学任务', minutes: 10, workingSet: { ...CLASS_RESOURCES },
    inputs: [{ id: 'course-pack', digest: 'f'.repeat(64), class: 'public', readOnly: true }],
    outputs: ['worksheet'],
  });

  // 目的项目（教学组教师）独立提出工作区方案，再由本项目复核员独立批准用法。
  const p1 = f.run('class-p1-propose', 'teacher', 15, { kind: 'propose', manifest: borrowManifest('grant-g1') });
  f.run('class-p1-approve', 'review', 16, {
    kind: 'decide', plan: p1.id, fingerprint: p1.fingerprint, decision: 'approve',
    until: at(90), note: '教学组独立核准隔离工作区用法',
  });
  // 同一许可下两个工作区：一个已开工，一个尚待开工。
  const live = f.book('class-live', 17, p1.id, 'small', 18);
  f.start(live, 18);
  const future = f.book('class-future', 19, p1.id, 'large', 23);

  // 与该结果无关的教学任务在撤回前后都正常启用。
  const other = f.book('class-other', 20, 'other-plan', 'public', 21);
  f.start(other, 21);

  // 上游撤回 G1：未开工预约取消，已开工任务转停止清理。
  const withdrawn = f.run('withdraw-g1', 'review', 22, {
    kind: 'withdraw-borrow', grant: 'grant-g1', reason: '引用范围需重新核定，撤回借用',
  });
  assert.equal(withdrawn.status, 'withdrawn');
  assert.deepEqual(withdrawn.cancelled, ['class-future']);
  assert.deepEqual(withdrawn.draining, ['class-live']);

  const view = f.read('borrow', { grant: 'grant-g1' }, 23, 'auditor');
  assert.equal(view.grant.status, 'withdrawn');
  assert.equal(view.grant.withdrawal.actor, 'review');
  const byId = Object.fromEntries(view.runs.map((row) => [row.id, row]));
  assert.equal(byId['class-future'].phase, 'cancelled');
  assert.equal(byId['class-future'].cancelled.reason, 'borrow_withdrawn');
  assert.equal(byId['class-future'].cancelled.grant, 'grant-g1');
  assert.equal(byId['class-live'].phase, 'stop_requested');
  assert.equal(byId['class-live'].stopCause.kind, 'borrow_withdrawn');

  // 撤回后旧许可不能再启用：已取消的未开工凭据无法 start；新领用预约被闸门拒绝。
  assert.throws(() => f.start(future, 24), { code: 'start_unavailable' });
  assert.throws(() => f.book('old-claim', 24, p1.id, 'large', 40), { code: 'borrow_withdrawn' });

  // 与该结果无关的教学任务不受影响，照常退出、清理、结算为 complete。
  f.exit(other, 1, 25, 25, [{ id: 'worksheet', digest: 'd'.repeat(64), bytes: 80 }]);
  f.clear(other, 26);
  const otherClose = f.close(other, 27);
  assert.equal(otherClose.status, 'complete');

  // 已开工的借用工作区保留实际使用事实：退出观察附带产物代号，再独立清理、复核结算。
  f.exit(live, 1, 24, 28, [{ id: 'teaching-note', digest: 'e'.repeat(64), bytes: 96 }]);
  f.clear(live, 29);
  const liveClose = f.close(live, 30);
  assert.equal(liveClose.status, 'stopped');
  assert.deepEqual(liveClose.artifacts, []);

  const runView = f.read('run', { run: live.id }, 30, 'auditor');
  assert.equal(runView.status, 'stopped');
  const observations = f.read('observations', { run: live.id }, 30, 'auditor');
  assert.equal(observations.items[0].event, 'exit');
  assert.equal(observations.items[0].artifacts, 1);
  const trace = f.read('trace', { run: live.id }, 30, 'auditor');
  const kinds = trace.timeline.map((event) => event.kind);
  assert.ok(kinds.includes('borrow_granted'));
  assert.ok(kinds.includes('borrow_withdrawn'));
  const borrowEvent = trace.timeline.find((event) => event.kind === 'borrow_withdrawn');
  assert.equal(borrowEvent.grant, 'grant-g1');
  const liveView = f.read('borrow', { grant: 'grant-g1' }, 31, 'auditor').runs
    .find((row) => row.id === 'class-live');
  assert.equal(liveView.phase, 'closed');
  assert.equal(liveView.closed.outcome, 'stopped');
  assert.equal(liveView.exit.artifacts[0].digest, 'e'.repeat(64));

  // 教学组项目视角的工作区结局计数：stopped / cancelled / complete 各归其位。
  const classroomRuns = f.read('runs', { project: 'classroom' }, 31, 'class-audit');
  assert.equal(classroomRuns.counts.stopped, 1);
  assert.equal(classroomRuns.counts.cancelled, 1);
  assert.equal(classroomRuns.counts.complete, 1);

  auditConsistent(f);

  // 结果随后重新获准：上游必须另发新的借用许可 G2，旧 G1 不得复活。
  const g2 = f.run('grant-g2', 'review', 32, {
    kind: 'grant-borrow', run: src.id, project: 'classroom', purpose: PURPOSE, note: '重新获准后另发许可',
  });
  assert.equal(g2.id, 'grant-g2');
  assert.equal(g2.status, 'active');

  // 即便为旧许可补提方案，预约（新领用）仍被拒绝。
  const oldPlan = f.run('old-p1-propose', 'teacher', 33,
    { kind: 'propose', manifest: borrowManifest('grant-g1') });
  assert.equal(oldPlan.status, 'proposed');
  assert.throws(() => f.book('old-reserve', 34, oldPlan.id, 'large', 40), { code: 'borrow_withdrawn' });

  // 新许可对应新方案、新独立审批与新工作区，全程可办并正常结算。
  const newPlan = f.run('new-p1-propose', 'teacher', 35,
    { kind: 'propose', manifest: borrowManifest('grant-g2', { title: '重新获准后的教学实验' }) });
  f.run('new-p1-approve', 'review', 36, {
    kind: 'decide', plan: newPlan.id, fingerprint: newPlan.fingerprint, decision: 'approve',
    until: at(95), note: '按新借用许可独立核准',
  });
  const regrant = f.book('new-run', 37, newPlan.id, 'small', 38);
  f.start(regrant, 38);
  f.exit(regrant, 1, 40, 40, [{ id: 'teaching-note', digest: 'e'.repeat(64), bytes: 96 }]);
  f.clear(regrant, 41);
  const regrantClose = f.close(regrant, 42);
  assert.equal(regrantClose.status, 'complete');

  const list = f.read('borrows', { project: 'classroom' }, 43, 'desk');
  assert.deepEqual(list.grants.map((grant) => grant.id), ['grant-g1', 'grant-g2']);
  assert.equal(list.grants[0].status, 'withdrawn');
  assert.equal(list.grants[1].status, 'active');
  const g2View = f.read('borrow', { grant: 'grant-g2' }, 43, 'auditor');
  assert.deepEqual(g2View.runs.map((row) => row.id), ['new-run']);
  assert.equal(g2View.runs[0].closed.outcome, 'complete');

  const finalReport = auditConsistent(f);
  assert.equal(finalReport.borrows, 2);
});

test('borrow authorization is scoped to result, purpose project and use, and gates every claim', (t) => {
  const f = setup();
  t.after(() => f.ledger.close());
  const { src } = publishSource(f);

  // 只有上游项目的复核人员能授权；教学组教师无上游复核职责。
  assert.throws(() => f.run('grant-teacher', 'teacher', 12, {
    kind: 'grant-borrow', run: src.id, project: 'classroom', purpose: PURPOSE,
  }), { code: 'scope' });
  assert.throws(() => f.run('grant-bad-run', 'review', 12, {
    kind: 'grant-borrow', run: 'missing-run', project: 'classroom', purpose: PURPOSE,
  }), { code: 'run_missing' });
  assert.throws(() => f.run('grant-bad-project', 'review', 12, {
    kind: 'grant-borrow', run: src.id, project: 'nowhere', purpose: PURPOSE,
  }), { code: 'project_missing' });

  // 两份上游授权：一份用途不同，一份是本场景的 G1（同一时点登记，互不冲突）。
  f.run('grant-other-purpose', 'review', 12, {
    kind: 'grant-borrow', run: src.id, project: 'classroom', purpose: '完全不同的教学用途',
  });
  const g1 = f.run('grant-g1', 'review', 12, {
    kind: 'grant-borrow', run: src.id, project: 'classroom', purpose: PURPOSE,
  });

  // 授权用途是独立要素：用途不一致的工作区不能领用。
  const wrongPurpose = f.run('p-purpose', 'teacher', 13, {
    kind: 'propose', manifest: borrowManifest('grant-other-purpose'),
  });
  f.run('p-purpose-decide', 'review', 14, {
    kind: 'decide', plan: wrongPurpose.id, fingerprint: wrongPurpose.fingerprint,
    decision: 'approve', until: at(90), note: '核准',
  });
  assert.throws(() => f.book('r-purpose', 15, wrongPurpose.id, 'small', 18), { code: 'borrow_purpose' });

  // 输入摘要必须是许可授权的那一份明确结果。
  const wrongDigest = f.run('p-digest', 'teacher', 16, {
    kind: 'propose',
    manifest: borrowManifest('grant-g1', {
      inputs: [{ id: 'lab-summary', digest: '9'.repeat(64), class: 'public', readOnly: true, borrow: 'grant-g1' }],
    }),
  });
  assert.throws(() => f.book('r-digest', 17, wrongDigest.id, 'small', 18), { code: 'borrow_digest' });

  // 目的项目必须与授权一致：研究室方案不能引用发给教学组的许可。
  const crossProject = f.run('p-cross', 'designer', 18, {
    kind: 'propose',
    manifest: {
      project: 'studio', title: '研究室自用方案引用外发许可', image, workingSet: { ...resources },
      minutes: 12,
      inputs: [{ id: 'lab-summary', digest: SUMMARY_DIGEST, class: 'public', readOnly: true, borrow: 'grant-g1' }],
      purpose: PURPOSE, resultClass: 'summary', outputs: ['summary'],
    },
  });
  assert.throws(() => f.book('r-cross', 19, crossProject.id, 'small', 20), { code: 'borrow_project' });

  // 撤回后该许可的一切新领用都被拒绝，且不能重复撤回。
  f.run('withdraw-g1', 'review', 20, { kind: 'withdraw-borrow', grant: 'grant-g1', reason: '撤回' });
  const p1 = f.run('p1', 'teacher', 21, { kind: 'propose', manifest: borrowManifest('grant-g1') });
  assert.throws(() => f.book('r-withdrawn', 22, p1.id, 'large', 24), { code: 'borrow_withdrawn' });
  assert.throws(() => f.run('withdraw-again', 'review', 23, {
    kind: 'withdraw-borrow', grant: 'grant-g1', reason: '再次撤回',
  }), { code: 'borrow_withdrawn' });

  // 未发布允许结果的已结算工作区不能作为借用来源。
  f.plan('plain-plan', 24);
  const plain = f.book('plain-ticket', 26, 'plain-plan', 'small', 27);
  f.start(plain, 27);
  f.exit(plain, 1, 28);
  f.clear(plain, 29);
  f.close(plain, 30);
  assert.throws(() => f.run('grant-plain', 'review', 31, {
    kind: 'grant-borrow', run: plain.id, project: 'classroom', purpose: PURPOSE,
  }), { code: 'borrow_source' });

  assert.equal(g1.id, 'grant-g1');
  auditConsistent(f);
});
