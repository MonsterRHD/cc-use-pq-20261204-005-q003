import { inputBlock } from './inputs.mjs';
import { member, projectOf } from './roster.mjs';
import { code, compare, ensure, own, shape, text } from './values.mjs';

// 结果借用（跨项目）：上游研究室对“明确结果 + 目的项目 + 用途”出具借用许可，
// 目的项目再以自己的方案与独立审批决定工作区用法。撤回许可是独立的上游行为，
// 已撤回的许可代号永久失效，重新获准必须另发新许可。

export function borrowOf(state, raw) {
  const grant = own(state.borrows, code(raw, '借用许可代号'));
  ensure(grant, 'borrow_missing', '未找到该结果借用授权');
  return grant;
}

// 方案输入中声明的借用引用：input.borrow 指向借用许可代号。
export function borrowRefs(task) {
  return task.manifest.inputs
    .filter((input) => input.borrow)
    .map((input) => ({
      grant: input.borrow,
      digest: input.digest,
      inputId: input.id,
      purpose: task.manifest.purpose ?? null,
    }));
}

export function borrowLinksForRun(state, run) {
  const task = own(state.plans, run.plan);
  return task ? borrowRefs(task) : [];
}

// 预约、启用与预览共用的借用资格闸门：许可有效、目的项目一致、用途一致、
// 输入摘要确属被授权的明确结果。
export function requireBorrowAccess(state, task) {
  for (const ref of borrowRefs(task)) {
    const grant = borrowOf(state, ref.grant);
    ensure(!grant.withdrawal, 'borrow_withdrawn', '借用许可已由上游撤回，不得新启用或新领用');
    ensure(grant.targetProject === task.manifest.project, 'borrow_project', '借用授权的目的项目与本方案不符');
    ensure(grant.purpose === (task.manifest.purpose ?? null), 'borrow_purpose', '工作区用途不在上游授权用途内');
    ensure(grant.result.handles.some((handle) => handle.digest === ref.digest),
      'borrow_digest', '输入摘要不属于该许可授权的明确结果');
  }
}

function sourceReady(state, run, record, now) {
  ensure(run.closed?.outcome === 'complete', 'borrow_source', '借用只能针对已正常结算的摘要结果');
  ensure(record && record.decision === 'allow' && !record.withdrawal,
    'borrow_source', '上游结果未经独立复核允许，不能授权借用');
  ensure(now < record.until, 'borrow_source', '上游结果复核许可已过有效窗口');
  ensure(!inputBlock(state, run), 'borrow_source', '上游结果所用输入已停用，不能授权借用');
  const handles = (run.closed.artifacts ?? []).map((item) => ({
    id: item.id, digest: item.digest, bytes: item.bytes,
  }));
  ensure(handles.length > 0, 'borrow_source', '明确结果缺少可授权的摘要代号');
  return handles;
}

export function grantBorrow(state, id, actor, raw, now) {
  shape(raw, ['kind', 'run', 'project', 'purpose'], ['note']);
  const run = own(state.runs, code(raw.run, '上游结果工作区'));
  ensure(run, 'run_missing', '未知上游结果工作区');
  // 只有上游结果所属项目的复核人员能就该明确结果对外授权。
  member(state, actor, 'reviewer', run.project);
  const target = projectOf(state, raw.project);
  const purpose = text(raw.purpose, '授权用途', 120);
  const note = raw.note === undefined ? '' : text(raw.note, '授权备注', 300);
  const record = own(state.results, run.id);
  const handles = sourceReady(state, run, record, now);
  const grant = {
    id,
    sourceRun: run.id,
    sourceProject: run.project,
    targetProject: target.id,
    purpose,
    note,
    by: actor,
    at: now,
    status: 'active',
    withdrawal: null,
    result: {
      review: record.id,
      decisionBy: record.by,
      manifest: record.manifest,
      until: record.until,
      handles,
    },
  };
  state.borrows[id] = grant;
  return {
    id,
    status: 'active',
    sourceRun: run.id,
    sourceProject: run.project,
    project: target.id,
    purpose,
    handles: handles.map((handle) => handle.digest),
  };
}

export function withdrawBorrow(state, actor, raw, now) {
  shape(raw, ['kind', 'grant', 'reason']);
  const grant = borrowOf(state, raw.grant);
  // 撤回权属于上游授权方项目的复核人员。
  member(state, actor, 'reviewer', grant.sourceProject);
  ensure(!grant.withdrawal, 'borrow_withdrawn', '该借用许可已经撤回，不能重复撤回');
  const reason = text(raw.reason, '撤回原因');
  grant.withdrawal = { actor, at: now, reason };
  grant.status = 'withdrawn';

  const cancelled = [];
  const draining = [];
  for (const run of Object.values(state.runs)) {
    if (!borrowLinksForRun(state, run).some((ref) => ref.grant === grant.id)) continue;
    if (run.closed || run.cancelled) continue;
    if (run.started) {
      // 已启动任务：撤回命令不是清理完成；只下达停止，实际使用事实保留，
      // 待退出观察、独立清理与复核结算后才以 stopped 收口。
      run.stopRequested ??= now;
      run.stopCause ??= { kind: 'borrow_withdrawn', grant: grant.id, at: now, actor, reason };
      draining.push(run.id);
    } else if (run.end > now) {
      // 尚未开工且仍在预约窗口内的工作区：直接取消，不再允许启用或新领用。
      run.cancelled = { at: now, reason: 'borrow_withdrawn', grant: grant.id, by: actor };
      cancelled.push(run.id);
    }
  }
  return { id: grant.id, status: 'withdrawn', cancelled, draining };
}

function phaseOf(run, at) {
  if (run.closed) return 'closed';
  if (run.cancelled) return 'cancelled';
  if (!run.started) return run.end <= at ? 'expired' : 'reserved';
  if (run.cleanup) return 'awaiting_close';
  if (run.stopRequested !== null) return 'stop_requested';
  return run.end <= at ? 'overdue' : 'running';
}

function exitFact(run) {
  const last = own(run.observations, run.accepted);
  if (!last || last.event !== 'exit') return null;
  return { evidence: last.evidence, at: last.at, actor: last.actor, artifacts: last.artifacts };
}

function canReadGrant(state, actor, grant) {
  const who = own(state.roster.people, code(actor, '人员代号'));
  return Boolean(who && (
    who.projects.includes(grant.sourceProject) || who.projects.includes(grant.targetProject)
  ));
}

// 单份借用许可的台账视图：授权三要素、撤回状态，以及每个引用工作区的实际结局。
export function borrowReport(state, actor, raw, at) {
  shape(raw, ['grant']);
  const grant = borrowOf(state, raw.grant);
  ensure(canReadGrant(state, actor, grant), 'scope', '仅授权双方项目成员可查该借用台账');
  const runs = Object.values(state.runs)
    .filter((run) => borrowLinksForRun(state, run).some((ref) => ref.grant === grant.id))
    .map((run) => ({
      id: run.id,
      project: run.project,
      host: run.host,
      phase: phaseOf(run, at),
      startedAt: run.started?.at ?? null,
      stopRequested: run.stopRequested,
      stopCause: run.stopCause ?? null,
      cancelled: run.cancelled ? {
        at: run.cancelled.at, reason: run.cancelled.reason,
        grant: run.cancelled.grant ?? null, by: run.cancelled.by ?? null,
      } : null,
      cleanup: run.cleanup ? { at: run.cleanup.at, by: run.cleanup.by, exit: run.cleanup.exit } : null,
      closed: run.closed ? { at: run.closed.at, by: run.closed.by, outcome: run.closed.outcome } : null,
      acceptedObservations: run.accepted,
      exit: exitFact(run),
    }))
    .sort((a, b) => compare(a.id, b.id));
  return { grant, runs };
}

// 按项目列出与其相关（作为上游来源或目的项目）的全部借用许可。
export function borrowList(state, actor, raw) {
  shape(raw, ['project']);
  const project = projectOf(state, raw.project);
  const who = own(state.roster.people, code(actor, '人员代号'));
  ensure(who?.projects.includes(project.id), 'scope', '只能查询本人所属项目的借用许可');
  const grants = Object.values(state.borrows)
    .filter((grant) => grant.sourceProject === project.id || grant.targetProject === project.id)
    .map((grant) => ({
      id: grant.id,
      sourceRun: grant.sourceRun,
      sourceProject: grant.sourceProject,
      targetProject: grant.targetProject,
      purpose: grant.purpose,
      status: grant.status,
      at: grant.at,
      by: grant.by,
      withdrawal: grant.withdrawal,
    }))
    .sort((a, b) => compare(a.id, b.id));
  return { project: project.id, grants };
}
