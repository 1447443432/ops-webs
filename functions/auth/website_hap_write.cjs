'use strict';
// 可信后端写适配：只使用冻结scope，不能由网页提供表、方法、工作流或filter。
const ID = /^[A-Za-z0-9_-]{1,128}$/;
// MDAPI正式类型名称与历史数值/别名并存，有限映射避免合法电话/证件字段被误挡。
const TYPES = {LandlinePhone:'Telephone',Certificates:'Certificate','2':'Text','3':'PhoneNumber','4':'Telephone','5':'Email','6':'Number','7':'Certificate','8':'Currency',
  '9':'SingleSelect','10':'MultipleSelect','11':'Dropdown','14':'Attachment','15':'Date','16':'DateTime',
  '19':'Region','21':'DynamicLink','23':'Region','24':'Region','26':'Collaborator','27':'Department',
  '28':'Rating','29':'Relation','34':'SubTable','35':'CascadingSelect','36':'Checkbox','41':'RichText','46':'Time','48':'OrgRole'};
const SCALARS = new Set(['Text','PhoneNumber','Telephone','Email','Certificate','Date','DateTime','Time','Region','DynamicLink','RichText']);
const REFERENCES = new Set(['Collaborator','Department','Relation','CascadingSelect','OrgRole']);
const MAX_WRITE_BYTES = 16 * 1024 * 1024;
const MAX_WRITE_ITEMS = 200;
function createWriter(scopes, {root, connections, transport, headers, validConnection, secrets, userFailure, oauth, requestSignal, ErrorType, containsSecret, displayValue, fieldByteLimit,
  truncateDisplayArrays, maxResponse, maxAttachmentItems, maxPageSize}) {
  const rule = (ok, code = 'hap_write_argument_invalid') => { if (!ok) throw new ErrorType(code); };
  const id = value => typeof value === 'string' && ID.test(value);
  const plain = value => value && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value));
  function context(alias, operation) {
    rule(Object.hasOwn(scopes, alias), 'hap_read_scope_invalid');
    const scope = scopes[alias], connection = connections[alias];
    rule((scope.operations || ['read']).includes(operation), 'hap_write_not_authorized');
    rule(validConnection(connection) && connection.appId === scope.appId, 'hap_read_unconfigured');
    return {scope, connection};
  }
  // 与开发元数据相同的删除标记口径；不明/冲突选项不作为可写候选。
  function activeOption(option) {
    if (!plain(option)) return false;
    const flags = ['isDelete','isDeleted'].filter(k => Object.hasOwn(option,k)).map(k => option[k]);
    return flags.every(v => typeof v === 'boolean') && !flags.includes(true);
  }
  // 输入及最终编码请求均受16MiB约束；校验须在派发前，不能把本地超限标成未知写。
  const requestBudget = value => rule(Buffer.byteLength(JSON.stringify(value)) <= MAX_WRITE_BYTES);
  function fieldBody(triggerWorkflow=false) {
    // 附件会从小引用展开为大值：逐列计入完整包，不能先攒64份16MiB再统一拒绝。
    const body={fields:[],triggerWorkflow};let bytes=Buffer.byteLength(JSON.stringify(body));
    return {body,add(field) {
      bytes+=Buffer.byteLength(JSON.stringify(field))+(body.fields.length?1:0);
      rule(bytes<=MAX_WRITE_BYTES);
      body.fields.push(field);
    }};
  }
  async function send(connection, path, method, body, mutation = false) {
    if (mutation) requestBudget(body);
    // 取用户Token失败发生在业务派发之前，不能降为写结果未知，更不能换应用密钥。
    const authorization = await headers(connection);
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 10000);
    let reader;
    try {
      // 事务请求只派发一次。已发送后的HTTP/协议/网络异常都不能当作“没有写入”。
      const response = await transport(root + path, {method, redirect:'error',
        signal:requestSignal() ? AbortSignal.any([controller.signal,requestSignal()]) : controller.signal,
        headers:{...authorization,'Content-Type':'application/json'},
        ...(body == null ? {} : {body:JSON.stringify(body)})});
      // 拒绝HTTP或长度头前就接管流；写后异常仍归unknown，但连接必须释放。
      reader = response.body?.getReader();
      if (oauth && [401,403].includes(response.status)) throw new ErrorType('hap_user_permission_denied');
      rule(response.status === 200 && response.body, 'hap_read_upstream_failed');
      const length = response.headers.get('content-length');
      rule(length == null || /^\d+$/.test(length) && Number(length) <= maxResponse, 'hap_read_response_invalid');
      const chunks = []; let size = 0;
      for (;;) { const {done,value} = await reader.read(); if (done) break;
        size += value.byteLength; rule(size <= maxResponse, 'hap_read_response_invalid'); chunks.push(Buffer.from(value)); }
      const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      rule(plain(result), 'hap_read_response_invalid');
      if (result.success === false) {
        if (userFailure(result.error_code)) throw new ErrorType(userFailure(result.error_code));
        // 只有核过MDAPI枚举的缺参数/非法参数明确拒绝可重提；其他失败不能推断上游已回滚。
        const rejected = [10001,10002].includes(result.error_code);
        throw new ErrorType(mutation ? (rejected ? 'hap_write_business_failed' : 'hap_write_result_unknown') : 'hap_read_business_failed');
      }
      // 明确失败码不能因success遗漏置false而成为成功；派发后的矛盾仍由catch归unknown，绝不重试。
      rule(result.success === true && (!Object.hasOwn(result,'error_code')
        || Number.isSafeInteger(result.error_code) && [0,1].includes(result.error_code)), 'hap_read_business_failed');
      rule(Object.hasOwn(result,'data'), 'hap_read_response_invalid');
      rule(!containsSecret(result.data,secrets(connection)), 'hap_read_response_invalid');
      return result.data;
    } catch (error) {
      if (mutation && !['hap_write_business_failed','hap_user_permission_denied','provider_reauthorization_required'].includes(error.code)) throw new ErrorType('hap_write_result_unknown');
      if (error instanceof ErrorType) throw error;
      throw new ErrorType('hap_read_upstream_failed');
    } finally { clearTimeout(timer); if (reader) { try { await reader.cancel(); } catch (_) {} } }
  }
  async function scopedRow(scope, connection, recordId, fields = ['rowid']) {
    rule(id(recordId));
    // 身份/范围证明只需rowid；读取无关大附件/子表既浪费预算，也可能误挡合法局部修改。
    // 唯一需要正文的附件复用入口显式传当前已批准附件字段，不向业务代码开放投影参数。
    const body = {pageIndex:1,pageSize:2,fields,responseFormat:'json',useFieldIdAsKey:true,
      tableView:true,includeSystemFields:false,includeTotalCount:false,filter:{type:'condition',field:'rowid',operator:'eq',value:recordId}};
    if (scope.readRecordScope === 'view') body.viewId = scope.viewId;
    const data = await send(connection, '/v3/app/worksheets/'+encodeURIComponent(scope.worksheetId)+'/rows/list','POST',body);
    rule(plain(data) && Array.isArray(data.rows) && data.rows.length === 1
      && (data.rows[0].rowid || data.rows[0].rowId) === recordId, 'hap_write_record_out_of_scope');
    return data.rows[0];
  }
  async function encode(scope, connection, field, value) {
    const kind = TYPES[String(field.type)] || field.type;
    rule(field.isHidden === false && field.isReadOnly === false, 'hap_write_field_readonly');
    rule(value !== null || field.required !== true);
    if (kind === 'SubTable') {
      // 普通整字段赋值不能表达批准列的局部修改；源行CRUD及父关系维护应走专用子表接口。
      // 不接任意子表ID数组，避免整表覆盖绕过当前父关系和批准列。
      throw new ErrorType('hap_write_subtable_unsupported');
    }
    rule(SCALARS.has(kind) || REFERENCES.has(kind) || ['Number','Currency','Rating','Checkbox',
      'SingleSelect','Dropdown','MultipleSelect','Attachment'].includes(kind), 'hap_write_field_unsupported');
    // 普通/富文本与读取采用同一真实类型字节预算；多值按200项+整请求限制，不再误套4KiB。
    if (!REFERENCES.has(kind) && !['MultipleSelect','Attachment'].includes(kind))
      rule(Buffer.byteLength(JSON.stringify(value)) <= fieldByteLimit(field));
    if (kind === 'Relation') return relations().validateReferences(scope,field,value);
    if (value === null) return '';
    if (SCALARS.has(kind)) { rule(typeof value === 'string'); return value; }
    if (['Number','Currency','Rating'].includes(kind)) {
      rule(typeof value === 'number' && Number.isFinite(value) || typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value));
      return String(value);
    }
    if (kind === 'Checkbox') { rule(typeof value === 'boolean'); return value ? '1' : '0'; }
    if (['SingleSelect','Dropdown','MultipleSelect'].includes(kind)) {
      const values = Array.isArray(value) ? value : [value];
      rule(values.length <= (kind === 'MultipleSelect' ? MAX_WRITE_ITEMS : 1) && new Set(values).size === values.length
        && Array.isArray(field.options) && values.every(v => typeof v === 'string'
          && field.options.some(o => activeOption(o) && o.key === v)));
      return values;
    }
    if (REFERENCES.has(kind)) {
      const values = Array.isArray(value) ? value : [value];
      rule(values.length <= MAX_WRITE_ITEMS && values.every(id) && new Set(values).size === values.length);
      return values;
    }
    if (kind === 'Attachment') {
      // 不接网页URL/base64；仅从同一批准范围已有记录取该字段的文件，不访问额外业务表。
      rule(Array.isArray(value) && value.length <= MAX_WRITE_ITEMS);
      const files = new Array(value.length), sources = new Map();
      for (const [position,ref] of value.entries()) {
        rule(plain(ref) && Object.keys(ref).every(k => ['recordId','index'].includes(k)) && id(ref.recordId)
          && Number.isInteger(ref.index) && ref.index >= 0 && ref.index < maxAttachmentItems);
        if (!sources.has(ref.recordId)) sources.set(ref.recordId,[]);
        sources.get(ref.recordId).push({index:ref.index,position});
      }
      // 同次同字段按源分组只读一次；只保留所选文件，不缓存多份32MiB来源或跨请求权限。
      let bytes = 2, count = 0;
      for (const [recordId,refs] of sources) {
        const row = await scopedRow(scope,connection,recordId,[field.id]);
        let existing = row[field.id];
        if (typeof existing === 'string') {
          try { existing = JSON.parse(existing); } catch (_) { rule(false); }
          // 旧格式Unicode转义在此才还原，须重扫完整解码来源。
          rule(!containsSecret(existing,secrets(connection)));
        }
        rule(Array.isArray(existing));
        for (const ref of refs) {
          // 源列表可以更大，但仅选批准范围内前100项，不因写入扩容读出未展示尾部。
          rule(plain(existing[ref.index]));
          const file = existing[ref.index], name = file.originalFilename || file.fileName || file.name,
            url = file.downloadUrl || file.url;
          let parsed; try { parsed = new URL(url); } catch (_) { rule(false); }
          rule(typeof name === 'string' && name.length > 0 && typeof url === 'string' && !/[\x00-\x20\x7f]/.test(url)
            && ['https:','http:'].includes(parsed.protocol) && !parsed.username && !parsed.password);
          const selected = {name,url};
          bytes += Buffer.byteLength(JSON.stringify(selected)) + (count++ ? 1 : 0);
          rule(bytes <= MAX_WRITE_BYTES);
          files[ref.position] = selected; // 分组读取不改变用户提交顺序。
        }
      }
      return files;
    }
    throw new ErrorType('hap_write_field_unsupported');
  }
  function requireUpdateSuccess(data, recordId) {
    // MDAPI V3返回字符串RowId；兼容已有真值/对象回包，但不同ID仍视为发送后未知。
    rule(data === recordId || data === true || plain(data) && data.id === recordId, 'hap_write_result_unknown');
  }
  async function validateUpdates(scope, connection, recordId, definitions, fields, parentWorksheetId) {
    const relationsToReplace = fields.filter(item => ['29','Relation'].includes(String(
      definitions.find(field => field.id === item.id)?.type)));
    if (!relationsToReplace.length) return;
    // 普通行、子表源行及关联目标修改共用保护，不因专用入口直接encode而漏掉完整集合核验。
    // 专用子表入口已核父关系，后续写前元数据重读仍带同一父表；普通行/关联入口不新增参数。
    const parentQuery = parentWorksheetId == null ? '' : '&parentWorksheetId=' + encodeURIComponent(parentWorksheetId);
    const current = await send(connection, '/v3/app/worksheets/' + encodeURIComponent(scope.worksheetId)
      + '?responseFormat=json' + parentQuery, 'GET');
    rule(plain(current) && current.worksheetId === scope.worksheetId && Array.isArray(current.fields)
      && current.fields.length <= 1024, 'hap_relation_scope_changed');
    if (scope.readRecordScope === 'view') rule(Array.isArray(current.views)
      && current.views.filter(view => view.id === scope.viewId).length === 1, 'hap_write_record_out_of_scope');
    for (const item of relationsToReplace) {
      const original = definitions.find(field => field.id === item.id);
      const matches = current.fields.filter(field => field?.id === item.id);
      rule(matches.length === 1 && ['29','Relation'].includes(String(matches[0].type))
        && matches[0].dataSource === original.dataSource && Number(matches[0].subType) === Number(original.subType)
        && matches[0].isHidden === false && matches[0].isReadOnly === false, 'hap_relation_scope_changed');
      const field = matches[0];
      rule(Array.isArray(item.value) && (item.value.length > 0 || field.required !== true));
      await relations().validateReplacement(scope, connection, recordId, field);
    }
  }
  async function writeCore(alias, values, recordId) {
    const {scope,connection} = context(alias,recordId == null ? 'create' : 'update');
    rule(plain(values) && Object.keys(values).length > 0 && Object.keys(values).length <= 64);
    rule(Object.keys(values).every(f => scope.fieldIds.includes(f)), 'hap_write_field_not_authorized');
    requestBudget(values);
    rule(!containsSecret(values,secrets(connection)));
    const sheet = '/v3/app/worksheets/'+encodeURIComponent(scope.worksheetId);
    const structure = await send(connection,sheet+'?responseFormat=json','GET');
    rule(plain(structure) && structure.worksheetId === scope.worksheetId && Array.isArray(structure.fields)
      && structure.fields.length <= 1024, 'hap_read_response_invalid');
    if (scope.readRecordScope === 'view') rule(Array.isArray(structure.views) && structure.views.length <= 256
      && structure.views.filter(v => v.id === scope.viewId).length === 1, 'hap_write_record_out_of_scope');
    // 仅普通写入口读取选择；共享send和专用关系引擎仍显式关闭，避免内部挂接误触发。
    const encoded = fieldBody(scope.workflowTriggerPolicy?.[recordId == null ? 'create' : 'update'] === true);
    for (const [fieldId,value] of Object.entries(values)) {
      const selected = structure.fields.filter(f => f.id === fieldId);
      rule(selected.length === 1, 'hap_write_field_not_authorized');
      encoded.add({id:fieldId,value:await encode(scope,connection,selected[0],value),updateType:'0',allowNewOptions:false});
    }
    const body = encoded.body, fields = body.fields;
    requestBudget(body);
    if (recordId != null) {
      await scopedRow(scope,connection,recordId);
      await validateUpdates(scope, connection, recordId, structure.fields, fields);
    }
    const data = await send(connection,sheet+'/rows'+(recordId == null ? '' : '/'+encodeURIComponent(recordId)),
      recordId == null ? 'POST' : 'PATCH',body,true);
    if (recordId == null) { rule(plain(data) && id(data.id), 'hap_write_result_unknown'); return {recordId:data.id,success:true}; }
    requireUpdateSuccess(data, recordId);
    return {recordId,success:true};
  }
  async function write(alias,values,recordId) {
    try { return await writeCore(alias,values,recordId); }
    catch (error) { if (error instanceof ErrorType) throw error; throw new ErrorType('hap_write_argument_invalid'); }
  }
  const subtables = () => require('./website_hap_subtable.cjs').createSubtables(
    {context,send,scopedRow,encode,rule,id,plain,ErrorType,containsSecret,secrets,displayValue,fieldByteLimit,truncateDisplayArrays,scopes,
      validateUpdates,requireUpdateSuccess,requestBudget,fieldBody,maxPageSize,maxWriteItems:MAX_WRITE_ITEMS});
  const relations = () => require('./website_hap_related.cjs').createRelations(
    {context,send,scopedRow,encode,rule,id,plain,ErrorType,containsSecret,secrets,displayValue,fieldByteLimit,truncateDisplayArrays,scopes,
      validateUpdates,requireUpdateSuccess,requestBudget,fieldBody,maxPageSize,maxWriteItems:MAX_WRITE_ITEMS},true);
  const methods = {queryRelatedRows:(...args) => relations().queryRelatedRows(...args),
    queryRelationCandidates:(...args) => relations().queryRelationCandidates(...args),
    setRelationReferences:(...args) => relations().setRelationReferences(...args),
    createRelatedRow:(...args) => relations().createRelatedRow(...args),
    updateRelatedRow:(...args) => relations().updateRelatedRow(...args),
    querySubtableRows:(...args) => subtables().querySubtableRows(...args),
    createSubtableRow:(...args) => subtables().createSubtableRow(...args),
    updateSubtableRow:(...args) => subtables().updateSubtableRow(...args),
    createRow:(alias,values) => write(alias,values,null), updateRow:(alias,recordId,values) => {
    rule(id(recordId)); return write(alias,values,recordId); }};
  if (!oauth) return methods;
  // V3的rowId只证明记录结果；用户字段可能被服务端过滤，不伪造全部字段保存。
  return Object.fromEntries(Object.entries(methods).map(([name,method]) => [name,async(...args) => {
    const result = await method(...args);
    return result?.success === true ? {...result,fieldSaveStatus:'unverified'} : result;
  }]));
}
module.exports = {createWriter};
