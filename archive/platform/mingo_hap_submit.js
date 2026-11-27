/* 仅页面内提交保护，不承诺刷新、多标签页、跨实例或直接HTTP防重。 */
(function (root) {
  'use strict';
  function createSubmitGuard(button, onState = () => {}) {
    let state = 'idle';
    const emit = (next, detail) => {
      state = next;
      if (button) { button.disabled = ['submitting','success','unknown'].includes(next);
        button.setAttribute?.('aria-busy', String(next === 'submitting')); }
      // 展示回调异常不能影响已派发请求的归类或解开按钮锁。
      try { onState(next, detail); } catch (_) {}
    };
    return Object.freeze({
      get state() { return state; },
      async submit(operation) {
        if (!['idle','failed'].includes(state)) return {ignored:true,state};
        emit('submitting'); // 必须在第一个await前置锁，所有click/submit/Enter共用这个实例。
        const appliedRecordIds = [];
        try {
          // 新建订单再保存多条明细时，前一接口成功后后续校验失败也不能解锁重建订单。
          const result = await operation({markApplied(recordId) {
            if (typeof recordId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(recordId)
              && appliedRecordIds.length < 50) appliedRecordIds.push(recordId);
          }});
          if (!result || result.success !== true) {
            const error = new Error('hap_write_result_unknown');
            error.code = result?.code || 'hap_write_result_unknown'; error.receipt = result?.receipt; throw error;
          }
          emit('success',result); return result;
        } catch (error) {
          const safeFailure = appliedRecordIds.length === 0 && typeof error?.code === 'string' && [
            'hap_write_argument_invalid','hap_write_business_failed','hap_write_not_authorized',
            'hap_write_field_not_authorized','hap_write_field_readonly','hap_write_field_unsupported',
            'hap_write_subtable_unsupported','hap_write_record_out_of_scope',
            'hap_subtable_scope_invalid','hap_subtable_scope_changed','hap_subtable_response_invalid',
            'hap_subtable_membership_budget_exceeded',
            'hap_relation_scope_invalid','hap_relation_scope_changed','hap_relation_response_invalid',
            'hap_relation_membership_budget_exceeded','hap_relation_replace_budget_exceeded',
            'hap_read_scope_invalid','hap_read_unconfigured'].includes(error.code);
          const code = safeFailure ? error.code : 'hap_write_result_unknown';
          // 多步创建保留非敏感步骤回执；不让部分成功退化成可盲目再提交的普通失败。
          const r = error?.receipt, validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
          const receipt = r && validId(r.parentRecordId) && validId(r.fieldId)
            && (r.recordId == null || validId(r.recordId)) && ['not_applied','unknown','not_started'].includes(r.linkStatus)
            ? {parentRecordId:r.parentRecordId,fieldId:r.fieldId,recordId:r.recordId,linkStatus:r.linkStatus} : undefined;
          emit(safeFailure ? 'failed' : 'unknown', {code, ...(receipt ? {receipt} : {}),
            appliedRecordIds,
            message:appliedRecordIds.length > 0 ? '已有记录保存成功，后续步骤未确认，请核实，不要重新提交。' : receipt?.recordId ? '明细已创建，父记录关联尚未确认，请核实，不要重新提交。'
              : safeFailure ? '提交未完成，请修正后再提交。' : '可能已提交成功，请先核实记录，不要重复提交。'});
          return {success:false,code,...(receipt ? {receipt} : {}), ...(appliedRecordIds.length ? {appliedRecordIds} : {})};
        }
      },
      reset() {
        if (['submitting','unknown'].includes(state)) return false;
        emit('idle'); return true; // 新建另一份表单或已确认成功后，业务页面显式调用。
      }
    });
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = {createSubmitGuard};
  else root.MingoHapSubmit = Object.freeze({createSubmitGuard});
})(globalThis);
