import { genesis } from '../storage/archive.mjs';
import { deviations, lastFrame } from '../observations/frames.mjs';
import { auditor } from '../policy/roster.mjs';
import { hash, own } from '../policy/values.mjs';

function fault(errors, run, field, detail) {
  errors.push({ id: run.id, field, detail });
}

function verifyRun(state, run, errors) {
  const plan = own(state.plans, run.plan);
  if (!plan || plan.fingerprint !== hash(plan.manifest) || plan.manifest.project !== run.project) {
    fault(errors, run, 'plan', '工作区方案引用或摘要不同');
  }
  if (!own(state.roster.hosts, run.host) || hash(run.profile) !== run.proof) {
    fault(errors, run, 'profile', '工作区约束摘要或主机引用不同');
  }
  for (let current = 1; current <= run.accepted; current++) {
    const observation = own(run.observations, current);
    if (!observation || observation.verdict === null) fault(errors, run, 'observation', '已裁决前缀缺记录 ' + current);
  }
  const exit = lastFrame(run);
  if (run.cleanup && (exit?.event !== 'exit' || exit.evidence !== run.cleanup.exit || run.highest !== run.accepted)) {
    fault(errors, run, 'cleanup', '清理引用的退出观察不连续或不同');
  }
  if (run.case && own(state.cases, run.case)?.run !== run.id) {
    fault(errors, run, 'case', '差异事项没有回指对应关系');
  }
  if (run.closed && (!run.cleanup || run.closed.exit !== run.cleanup.exit)) {
    fault(errors, run, 'closure', '结算缺少对应清理');
  }
  if (run.closed?.outcome === 'complete' && (deviations(run).length || run.stopRequested !== null)) {
    fault(errors, run, 'outcome', '异常或停止中的结果不可正常释放');
  }
  if (own(state.results, run.id) && run.closed?.outcome !== 'complete') {
    fault(errors, run, 'result', '公开复核记录无正常完成依据');
  }
}

function verifyBorrows(state, errors) {
  for (const grant of Object.values(state.borrows ?? {})) {
    const source = own(state.runs, grant.sourceRun);
    if (!source || source.project !== grant.sourceProject) {
      errors.push({ id: grant.id, field: 'borrow', detail: '借用来源工作区不存在或项目不符' });
    }
    if (!own(state.roster.projects, grant.targetProject)) {
      errors.push({ id: grant.id, field: 'borrow', detail: '借用目的项目不存在' });
    }
    const result = own(state.results, grant.sourceRun);
    if (!result || result.decision !== 'allow' || result.manifest !== grant.result.manifest) {
      errors.push({ id: grant.id, field: 'borrow', detail: '借用授权未绑定当前允许的结果复核记录' });
    }
    if (grant.withdrawal && grant.status !== 'withdrawn') {
      errors.push({ id: grant.id, field: 'borrow', detail: '已登记撤回但许可状态未收口' });
    }
  }
  for (const plan of Object.values(state.plans)) {
    for (const input of plan.manifest.inputs) {
      // 仅核对借用代号的引用完整性；用途/项目/摘要的范围符合性由办理闸门在
      // 预约与启用时裁决，被拒方案作为业务记录保留，不属于台账损坏。
      if (input.borrow && !own(state.borrows, input.borrow)) {
        errors.push({ id: plan.id, field: 'borrow', detail: '方案引用未知借用许可 ' + input.borrow });
      }
    }
  }
}

export function consistency(state, actor, anchor) {
  auditor(state, actor);
  const issues = [];
  for (const run of Object.values(state.runs)) verifyRun(state, run, issues);
  for (const caseItem of Object.values(state.cases)) {
    if (own(state.runs, caseItem.run)?.case !== caseItem.id) {
      issues.push({ id: caseItem.id, field: 'run', detail: '事项对应的工作区不存在' });
    }
  }
  verifyBorrows(state, issues);
  return {
    at: state.now, head: anchor?.head ?? genesis, status: issues.length ? 'inconsistent' : 'consistent',
    runs: Object.keys(state.runs).length, cases: Object.keys(state.cases).length,
    borrows: Object.keys(state.borrows ?? {}).length, issues,
  };
}
