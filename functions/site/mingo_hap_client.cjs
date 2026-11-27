'use strict';
const {unescape:decodePercent} = require('node:querystring');
// 仅后端导入：scope来自服务端已确认需求。写权限必须显式批准，不接任意URL或详情旁路。
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const ALIAS = /^[a-z][a-z0-9_-]{0,31}$/;
const MAX_RESPONSE = 32 * 1024 * 1024;
// 所有公开读取入口共用上限，默认20不变；这不是写引用或完整集合覆盖权限。
const MAX_PAGE_SIZE = 200;
const DEFAULT_FIELD_BYTES = 16 * 1024;
const MAX_DISPLAY_ITEMS = 200;
const MAX_ATTACHMENT_ITEMS = 100;
// 只按上游真实字段类型确定预算；隐藏标记不拦已批准读取，不能按HTML/附件外观猜类型。
function fieldKind(field) {
  return field && (typeof field.type === 'string' || Number.isInteger(field.type))
    ? String(field.type) : '';
}
function fieldByteLimit(field) {
  const type = fieldKind(field);
  // 附件不另设字段字节预算，只受原始响应上限及100项展示上限约束。
  return ['41','RichText'].includes(type) ? 256 * 1024
    : ['14','Attachment'].includes(type) ? MAX_RESPONSE : DEFAULT_FIELD_BYTES;
}
// 只裁剪展示副本；原值必须先完整扫描，不能用截取结果证明授权或完整成员集合。
function truncateDisplayArrays(value, field = null) {
  const limit = ['14','Attachment'].includes(fieldKind(field)) ? MAX_ATTACHMENT_ITEMS : MAX_DISPLAY_ITEMS;
  if (Array.isArray(value)) {
    const length = Math.min(value.length,limit);
    let result = value.length > limit ? value.slice(0,length) : value;
    for (let i = 0; i < length; i++) {
      const child = truncateDisplayArrays(value[i]);
      if (child !== value[i]) { if (result === value) result = value.slice(0,length); result[i] = child; }
    }
    return result;
  }
  if (value && typeof value === 'object') {
    // 仅有实际截取才复制容器；宽对象若终将被16KiB预算拒绝，不应先复制一整份。
    // 不修改原值，空原型副本保留__proto__等JSON自有键而不触发原型赋值。
    let result = value;
    for (const key in value) if (Object.hasOwn(value,key)) {
      const child = truncateDisplayArrays(value[key]);
      if (child !== value[key]) {
        if (result === value) {
          result = Object.create(null);
          for (const own in value) if (Object.hasOwn(value,own)) result[own] = value[own];
        }
        result[key] = child;
      }
    }
    return result;
  }
  return value;
}
const validId = value => typeof value === 'string' && ID.test(value);
class HapReadError extends Error {
  constructor(code, reason = null) {
    super(code); this.name = 'HapReadError'; this.code = code;
    // 不增加Error的公开JSON属性；分支仅用于受控服务端诊断，原code/消息契约不变。
    Object.defineProperty(this, 'reason', {value:reason});
  }
}
const requireRule = (ok, code = 'hap_read_scope_invalid', reason = null) => { if (!ok) throw new HapReadError(code, reason); };
const valueType = value => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
const SCHEMA_KEYS = new Set(['success','error_code','error_msg','data','rows','total','count','list','items','records',
  'Rows','Data','Total','Count','List','Items','Records','Success','message','error','result','Result']);
const schemaKeys = value => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.keys(value).slice(0,20).map(key => SCHEMA_KEYS.has(key) ? key : '<other>') : [];
function emitReadDiagnostic(context, error, secrets, logger) {
  // 每次调用只投影结构和统计；不序列化响应对象、行值、HTTP头或原始异常正文。
  try {
    const scrub = text => {
      let result = String(text);
      for (const secret of secrets) if (secret) result = result.split(secret).join('[REDACTED]');
      return result;
    };
    const frames = [];
    for (const line of String(error?.stack || '').split('\n').slice(1, 33)) {
      const match = /^\s*at\s+(?:(.*?)\s+\()?(.+?):(\d+):(\d+)\)?$/.exec(line);
      if (match && frames.length < 16) frames.push({file:scrub(match[2].split(/[\\/]/).pop()).slice(0,128),
        function:scrub(match[1] || '<anonymous>').slice(0,128), line:Number(match[3]), column:Number(match[4])});
    }
    const code = error instanceof HapReadError ? error.code : 'hap_read_upstream_failed';
    const fallback = error?.name === 'AbortError' ? 'request_timeout'
      : context.stage === 'json_parse' ? 'json_parse_failed'
      : context.stage === 'rows_validate' ? 'rows_container_invalid'
      : context.stage === 'business_validate' && context.rootType !== 'object' ? 'response_root_invalid'
      : context.stage === 'http_send' || context.stage === 'response_body' ? 'transport_failed' : 'reader_failed';
    const reason = error instanceof HapReadError && error.reason ? error.reason : fallback;
    const event = {...context, event:'hap_read_failure', code:scrub(code), reason:scrub(reason),
      exceptionType:['HapReadError','SyntaxError','TypeError','AbortError','Error'].includes(error?.name) ? error.name : 'UnknownError',
      stackFrames:frames};
    // 已批准定位值同样屏蔽明确连接凭据；日志回调不能借引用修改冻结scope。
    const safe = JSON.parse(JSON.stringify(event, (_, value) => typeof value === 'string' ? scrub(value).slice(0,512) : value));
    if (typeof logger === 'function') {
      const pending = logger(safe);
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } else console.error(JSON.stringify(safe));
  } catch (_) { /* 诊断失败不能覆盖原故障或引发重试。 */ }
}

// 只供应字段自身的展示值，不透传个人资料、系统属性或关联记录全部字段。
const NAME_KEYS = new Set(['name','fullName','fullname','displayName','text','departmentName','accountName','roleName']);
const IDENTITY_KEYS = ['accountId','rowid','rowId','departmentId','roleId','fullname','fullName','accountName','departmentName'];
const DISPLAY_KEYS = new Set([...NAME_KEYS,'value','label','displayValue',
  'originalFilename','originalFileName','fileName','filename','size','filesize','fileSize',
  'mimeType','contentType','ext','url','downloadUrl','previewUrl']);
// 仅批准子表的ID/摘要可作为待展开标记，数量不等于展示明细数量；不输出这些原始引用。
function subtableReferences(value, columns) {
  const rows = Array.isArray(value) ? value : value && value.rows;
  return columns && Array.isArray(rows) && rows.length > 0 && rows.every(row =>
    typeof row === 'string' && validId(row) || row && typeof row === 'object' && !Array.isArray(row)
      && !columns.some(column => Object.hasOwn(row, column)) && validId(row.sid || row.rowid || row.rowId)
      && Object.keys(row).every(key => ['sid','rowid','rowId','name'].includes(key))
      // name仅是不会出站的技术摘要，长度由原始响应预算约束，不阻断父列表。
      && (row.name == null || typeof row.name === 'string'));
}
function displayValue(value, columns = null, depth = 0) {
  requireRule(depth <= 4, 'hap_read_response_invalid', 'display_depth_exceeded');
  if (columns) {
    const rows = Array.isArray(value) ? value : value && value.rows;
    // 技术引用先识别；内嵌展示最多200项，专用明细查询仍核父范围/列/分页。
    if (subtableReferences(value, columns)) return {needsQuery:true};
    requireRule(Array.isArray(rows), 'hap_read_response_invalid', 'display_rows_missing');
    return rows.slice(0,MAX_DISPLAY_ITEMS).map(row => {
      requireRule(row && typeof row === 'object' && !Array.isArray(row), 'hap_read_response_invalid', 'display_row_invalid');
      const item = Object.create(null);
      for (const column of columns) if (Object.hasOwn(row, column)) item[column] = displayValue(row[column], null, depth + 1);
      requireRule(Object.keys(item).length > 0, 'hap_read_display_unsupported', 'display_shape_unsupported');
      return item;
    });
  }
  if (value == null || ['string','number','boolean'].includes(typeof value)) {
    requireRule(typeof value !== 'number' || Number.isFinite(value), 'hap_read_response_invalid', 'display_number_invalid');
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0,MAX_DISPLAY_ITEMS).map(v => displayValue(v, null, depth + 1));
  }
  requireRule(value && typeof value === 'object', 'hap_read_response_invalid', 'display_type_invalid');
  const item = Object.create(null);
  const allowed = IDENTITY_KEYS.some(k => Object.hasOwn(value, k)) ? NAME_KEYS : DISPLAY_KEYS;
  for (const [key, child] of Object.entries(value)) {
    if (!allowed.has(key)) continue;
    // 展示属性必须是原子值，value不能藏任意嵌套记录/子表；这些须独立列批准。
    requireRule(child == null || ['string','number','boolean'].includes(typeof child), 'hap_read_response_invalid', 'display_property_non_scalar');
    if (['url','downloadUrl','previewUrl'].includes(key) && child) {
      let url; try { url = new URL(child); } catch (_) { throw new HapReadError('hap_read_response_invalid', 'display_url_invalid'); }
      requireRule(typeof child === 'string' && !/[\x00-\x20\x7f]/.test(child)
        && ['http:','https:'].includes(url.protocol) && !url.username && !url.password, 'hap_read_response_invalid', 'display_url_invalid');
    }
    item[key] = displayValue(child, null, depth + 1);
  }
  requireRule(Object.keys(item).length > 0, 'hap_read_display_unsupported', 'display_shape_unsupported');
  return item;
}

function containsSecret(value, secrets, depth = 0) {
  requireRule(depth <= 32, 'hap_read_response_invalid', 'secret_scan_depth_exceeded');
  if (typeof value === 'string') {
    let text = value;
    for (let i = 0; i < 3; i++) {
      if (secrets.some(s => text.includes(s))) return true;
      // 容忍坏%片段但仍解出其他合法编码，与Python unquote一致；不能因一个坏片段漏扫凭据。
      const decoded = decodePercent(text); if (decoded === text) break; text = decoded;
    }
    return secrets.some(s => text.includes(s));
  }
  // JSON数组的下标不是业务数据；逐值扫描完整尾部，避免Object.entries复制百万项索引。
  // 32MiB响应可以包含很多小元素，复制索引对会额外消耗数百MiB，挤爆256MiB函数。
  if (Array.isArray(value)) return value.some(child => containsSecret(child,secrets,depth + 1));
  if (value != null && typeof value === 'object') {
    // 宽对象即使最终会被字段预算拒绝，也不能在扫描阶段先复制全部键值对耗尽内存。
    for (const key in value) if (Object.hasOwn(value,key)
      && (containsSecret(key,secrets,depth + 1) || containsSecret(value[key],secrets,depth + 1))) return true;
  }
  return false;
}

function createHapReader(approvedScopes, options = {}) {
  requireRule(typeof process !== 'undefined' && typeof window === 'undefined', 'hap_backend_only');
  let scopes;
  try { scopes = JSON.parse(JSON.stringify(approvedScopes)); }
  catch (_) { throw new HapReadError('hap_read_scope_invalid'); }
  requireRule(scopes && typeof scopes === 'object' && !Array.isArray(scopes) && Object.keys(scopes).length <= 16);
  for (const [alias, scope] of Object.entries(scopes)) {
    requireRule(ALIAS.test(alias) && scope && validId(scope.appId) && validId(scope.worksheetId));
    requireRule(Array.isArray(scope.fieldIds) && scope.fieldIds.length > 0 && scope.fieldIds.length <= 64
      && new Set(scope.fieldIds.map(f => typeof f === 'string' ? f.toLowerCase() : f)).size === scope.fieldIds.length
      && scope.fieldIds.every(f => validId(f) && !f.startsWith('_') && !['rowid','ctime','utime','ownerid'].includes(f.toLowerCase())));
    if (scope.subtableFieldIds != null) {
      requireRule(typeof scope.subtableFieldIds === 'object' && !Array.isArray(scope.subtableFieldIds)
        && Object.keys(scope.subtableFieldIds).length > 0 && Object.keys(scope.subtableFieldIds).length <= 16);
      for (const [parent, columns] of Object.entries(scope.subtableFieldIds)) requireRule(scope.fieldIds.includes(parent)
        && Array.isArray(columns) && columns.length > 0 && columns.length <= 32
        && columns.every(c => validId(c) && !c.startsWith('_') && !['rowid','ctime','utime','ownerid'].includes(c.toLowerCase()))
        && new Set(columns.map(c => c.toLowerCase())).size === columns.length);
    }
    if (scope.subtableWorksheetIds != null) requireRule(scope.subtableFieldIds
      && typeof scope.subtableWorksheetIds === 'object' && !Array.isArray(scope.subtableWorksheetIds)
      && JSON.stringify(Object.keys(scope.subtableWorksheetIds).sort()) === JSON.stringify(Object.keys(scope.subtableFieldIds).sort())
      && Object.values(scope.subtableWorksheetIds).every(validId));
    const operations = scope.operations || ['read'];
    requireRule(Array.isArray(operations) && operations.length > 0 && operations.length <= 3
      && new Set(operations).size === operations.length && operations.every(op => ['read','create','update'].includes(op)));
    // 仅信任冻结scope中的严格boolean；不能靠启用触发获得原本没有的写操作。
    if (scope.workflowTriggerPolicy != null) {
      const policy = scope.workflowTriggerPolicy;
      requireRule(typeof policy === 'object' && !Array.isArray(policy)
        && Object.entries(policy).every(([key,value]) => ['create','update'].includes(key)
          && typeof value === 'boolean' && (!value || operations.includes(key))));
    }
    requireRule(scope.readRecordScope === 'view' && validId(scope.viewId)
      || scope.readRecordScope === 'all' && scope.viewId == null);
  }
  for (const scope of Object.values(scopes)) if (scope.relationConnectionAliases != null) {
    const bindings=scope.relationConnectionAliases;
    requireRule(bindings && typeof bindings==='object' && !Array.isArray(bindings)
      && Object.keys(bindings).length>0 && Object.keys(bindings).length<=16
      && Object.entries(bindings).every(([field,alias])=>scope.fieldIds.includes(field)
        && !scope.subtableFieldIds?.[field] && typeof alias==='string' && Object.hasOwn(scopes,alias)
        && scopes[alias].appId===scope.appId));
  }
  for(const scope of Object.values(scopes)) if(scope.relationshipWorkflowTriggerPolicy!=null) {
    const policies=scope.relationshipWorkflowTriggerPolicy;
    requireRule(policies&&typeof policies==='object'&&!Array.isArray(policies)&&Object.keys(policies).length<=16);
    for(const [field,p] of Object.entries(policies)) {
      const alias=scope.relationConnectionAliases?.[field],target=alias?scopes[alias]:scope,ops=scope.operations||['read'];
      requireRule(scope.fieldIds.includes(field)&&(alias||scope.subtableFieldIds?.[field])&&p&&typeof p==='object'&&!Array.isArray(p)
        &&Object.entries(p).every(([k,v])=>['create','update','link'].includes(k)&&typeof v==='boolean')
        &&(!p.create||target.operations?.includes('create')&&ops.includes('update'))
        &&(!p.update||target.operations?.includes('update')&&(!alias||ops.includes('read')))&&(!p.link||ops.includes('update')));
    }
  }
  const env = options.env || process.env;
  const transport = options.fetch || globalThis.fetch;
  requireRule(typeof transport === 'function', 'hap_read_unconfigured');
  let connections, base;
  try {
    // CLI 会把纯 JSON 字符串转为对象；固定标记保证环境变量仍是字符串，不是加密。
    requireRule(typeof env.HAP_CONNECTIONS === 'string' && env.HAP_CONNECTIONS.startsWith('json:'), 'hap_read_unconfigured');
    connections = JSON.parse(env.HAP_CONNECTIONS.slice(5));
    requireRule(connections && typeof connections === 'object' && !Array.isArray(connections), 'hap_read_unconfigured');
    base = new URL(env.HAP_API_BASE_URL);
  } catch (_) { throw new HapReadError('hap_read_unconfigured'); }
  requireRule(['http:','https:'].includes(base.protocol) && !base.username && !base.password
    && !base.search && !base.hash, 'hap_read_unconfigured');
  const root = base.href.replace(/\/+$/, '');
  const oauth = env.HAP_DATA_AUTH_MODE === 'oauth-user-v1';
  requireRule(oauth||!Object.values(scopes).some(s=>s.relationshipWorkflowTriggerPolicy&&Object.values(s.relationshipWorkflowTriggerPolicy).some(p=>Object.values(p).some(v=>v===true))));
  requireRule(env.HAP_DATA_AUTH_MODE === undefined || oauth, 'hap_read_unconfigured');
  const userAuth = oauth ? require('./website_hap_user_auth.cjs') : null;
  // MDAPI明确的组织／scope／应用／行字段／视图拒绝，不伪装空列表或切应用凭据。
  const userFailure = code => !oauth ? null : [10101,10105].includes(code) ? 'provider_reauthorization_required'
    : [10005,10106,50013,430002,430024,430028,600300,600302,600311].includes(code) ? 'hap_user_permission_denied' : null;
  const validConnection = connection => connection && validId(connection.appId) && (oauth
    ? Object.keys(connection).length === 1
    : ['appKey','sign'].every(k => typeof connection[k] === 'string' && connection[k].length > 0
      && connection[k].length <= 4096 && !/[\x00-\x1f\x7f]/.test(connection[k])));
  const secrets = connection => oauth ? userAuth.secrets() : [connection.appKey,connection.sign];
  const requestSignal = () => userAuth?.signal();
  async function headers(connection) {
    requireRule(validConnection(connection), 'hap_read_unconfigured');
    if (!oauth) return {'HAP-Appkey':connection.appKey,'HAP-Sign':connection.sign};
    try { return await userAuth.headers(connection,env,transport); }
    catch(error) { throw new HapReadError(error instanceof userAuth.UserAuthError ? error.code : 'provider_token_unavailable'); }
  }

  // 仅大字段需要类型事实；每次查询最多取一次原批准表结构，不缓存跨请求权限或修改冻结scope。
  async function readFieldMetadata(scope, connection, signal) {
    if (requestSignal()) signal = AbortSignal.any([signal,requestSignal()]);
    const response = await transport(root + '/v3/app/worksheets/' + encodeURIComponent(scope.worksheetId)
      + '?responseFormat=json', {method:'GET', redirect:'error', signal,
      headers:await headers(connection)});
    let metadataReader;
    try {
      // 先持有流，状态码/长度头拒绝时finally也能释放连接，不能等正文校验通过才接管。
      metadataReader = response.body?.getReader();
      if (oauth && [401,403].includes(response.status)) throw new HapReadError('hap_user_permission_denied');
      requireRule(response.status === 200 && response.body, 'hap_read_upstream_failed', 'field_metadata_unavailable');
      const length = response.headers.get('content-length');
      requireRule(length == null || /^\d+$/.test(length) && Number(length) <= MAX_RESPONSE,
        'hap_read_response_invalid', 'field_metadata_invalid');
      const chunks = []; let size = 0;
      for (;;) {
        const {done,value} = await metadataReader.read(); if (done) break;
        size += value.byteLength;
        requireRule(size <= MAX_RESPONSE, 'hap_read_response_invalid', 'field_metadata_invalid');
        chunks.push(Buffer.from(value));
      }
      const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (result?.success === false && userFailure(result.error_code)) throw new HapReadError(userFailure(result.error_code));
      requireRule(result?.success === true && (!Object.hasOwn(result,'error_code')
        || Number.isSafeInteger(result.error_code) && [0,1].includes(result.error_code)),
        'hap_read_business_failed', 'field_metadata_unavailable');
      const data = result.data;
      requireRule(data?.worksheetId === scope.worksheetId && Array.isArray(data.fields) && data.fields.length <= 1024,
        'hap_read_response_invalid', 'field_metadata_invalid');
      return data.fields;
    } finally { if (metadataReader) { try { await metadataReader.cancel(); } catch (_) {} } }
  }

  // 网页可选参数只有分页，不接受表、字段、视图、filter、method或URL覆盖。
  async function queryRows(alias, pagination = {}) {
    const scope = scopes[alias], connection = connections[alias];
    requireRule(typeof alias === 'string' && ALIAS.test(alias) && Object.hasOwn(scopes, alias) && scope);
    requireRule((scope.operations || ['read']).includes('read'), 'hap_write_not_authorized');
    requireRule(validConnection(connection) && connection.appId === scope.appId, 'hap_read_unconfigured');
    requireRule(pagination && typeof pagination === 'object' && !Array.isArray(pagination)
      && Object.keys(pagination).every(k => ['pageIndex','pageSize'].includes(k)), 'hap_read_argument_invalid');
    const {pageIndex = 1, pageSize = 20} = pagination;
    requireRule(Number.isInteger(pageIndex) && pageIndex >= 1 && pageIndex <= 1000
      && Number.isInteger(pageSize) && pageSize >= 1 && pageSize <= MAX_PAGE_SIZE, 'hap_read_argument_invalid');
    // 新版V3的true（默认值）返回平铺记录，false保留分组/看板原形态；仍保留原批准视图，不解包组内数据。
    const body = {pageIndex, pageSize, fields: scope.fieldIds, responseFormat: 'json', useFieldIdAsKey: true,
      tableView: true, includeSystemFields: false, includeTotalCount: false};
    if (scope.readRecordScope === 'view') body.viewId = scope.viewId;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let reader, operationId = null;
    try { operationId = require('node:crypto').randomUUID(); } catch (_) { /* 关联ID失败不影响读取。 */ }
    const started = Date.now();
    const diagnostic = {operationId, alias, appId:scope.appId, worksheetId:scope.worksheetId,
      viewId:scope.viewId || null, fieldIds:[...scope.fieldIds], pageIndex, pageSize,
      method:'POST', tableView:true, stage:'http_send', responseBytes:0};
    try {
      const response = await transport(root + '/v3/app/worksheets/' + encodeURIComponent(scope.worksheetId) + '/rows/list', {
        method: 'POST', redirect: 'error', signal: requestSignal()
          ? AbortSignal.any([controller.signal,requestSignal()]) : controller.signal,
        headers: {...await headers(connection), 'Content-Type': 'application/json'},
        body: JSON.stringify(body)
      });
      // HTTP或声明长度不合法时也必须回收未消费正文，避免失败请求耗尽连接。
      reader = response.body?.getReader();
      if (oauth && [401,403].includes(response.status)) throw new HapReadError('hap_user_permission_denied');
      diagnostic.httpStatus = response.status;
      diagnostic.contentType = response.headers.get('content-type')?.split(';')[0]?.trim().slice(0,96) || null;
      requireRule(response.status === 200 && response.body, 'hap_read_upstream_failed',
        response.status === 200 ? 'response_body_missing' : 'http_status_invalid');
      diagnostic.stage = 'response_body';
      const declared = response.headers.get('content-length');
      diagnostic.declaredBytes = declared != null && /^\d+$/.test(declared) ? Number(declared) : null;
      requireRule(declared == null || /^\d+$/.test(declared) && Number(declared) <= MAX_RESPONSE,
        'hap_read_response_invalid', /^\d+$/.test(declared || '') ? 'response_too_large' : 'content_length_invalid');
      const parts = []; let size = 0;
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        diagnostic.responseBytes = size;
        requireRule(size <= MAX_RESPONSE, 'hap_read_response_invalid', 'response_too_large');
        parts.push(Buffer.from(value));
      }
      diagnostic.stage = 'json_parse';
      const result = JSON.parse(Buffer.concat(parts).toString('utf8'));
      if (result?.success === false && userFailure(result.error_code)) throw new HapReadError(userFailure(result.error_code));
      diagnostic.rootType = valueType(result); diagnostic.rootKeys = schemaKeys(result);
      diagnostic.stage = 'business_validate';
      diagnostic.businessCode = Number.isSafeInteger(result?.error_code) ? result.error_code : null;
      // 兼容既有缺码/0/1成功响应，但明确失败码或非法码类型不能与success=true一起冒充成功。
      requireRule(result.success === true && (!Object.hasOwn(result, 'error_code')
        || Number.isSafeInteger(result.error_code) && [0,1].includes(result.error_code)),
        'hap_read_business_failed', 'business_failed');
      diagnostic.stage = 'rows_validate';
      diagnostic.dataType = valueType(result.data); diagnostic.dataKeys = schemaKeys(result.data);
      diagnostic.rowsType = valueType(result.data?.rows);
      diagnostic.rowCount = Array.isArray(result.data?.rows) ? result.data.rows.length : null;
      requireRule(result.data && Array.isArray(result.data.rows) && result.data.rows.length <= pageSize,
        'hap_read_response_invalid', Array.isArray(result.data?.rows) ? 'rows_exceed_page_size' : 'rows_missing');
      const rows = []; let fieldMetadata;
      for (const [rowIndex,row] of result.data.rows.entries()) {
        diagnostic.stage = 'row_validate'; diagnostic.rowIndex = rowIndex;
        delete diagnostic.fieldId; delete diagnostic.fieldBytes;
        delete diagnostic.arrayLength; delete diagnostic.valueType;
        requireRule(row && typeof row === 'object' && !Array.isArray(row), 'hap_read_response_invalid', 'row_invalid');
        // 旧API若仍返回组，不把组key或组内未投影数据作为记录，也不把每组分页冒充全局分页。
        requireRule(!(Array.isArray(row.rows) && Object.hasOwn(row,'key') && Object.hasOwn(row,'totalNum')
          && !validId(row.rowid || row.rowId)), 'hap_read_response_invalid', 'grouped_rows_unsupported');
        const projected = Object.create(null);
        for (const field of scope.fieldIds) {
          if (!Object.hasOwn(row, field)) {
            if (scope.subtableWorksheetIds?.[field] || scope.relationConnectionAliases?.[field]) projected[field] = {needsQuery:true};
            continue;
          }
          const value = row[field];
          diagnostic.stage = 'field_validate'; diagnostic.fieldId = field;
          diagnostic.valueType = valueType(value);
          diagnostic.arrayLength = Array.isArray(value) ? value.length : null;
          const encoded = JSON.stringify(value);
          diagnostic.fieldBytes = Buffer.byteLength(encoded);
          // 仅批准绑定的合法ID数组不出站、只给needsQuery，不能误套展示值预算。
          // 未知/未绑定值不享受例外；整页上限和下方原始秘密扫描始终保留。
          const referenceOnly = Object.hasOwn(scope.relationConnectionAliases || {}, field)
            && Array.isArray(value) && value.every(id => validId(id) && !/\s/.test(id))
            || subtableReferences(value, scope.subtableFieldIds?.[field]);
          // 必须先扫描完整原值，不能用展示截取隐藏尾部凭据；成员/授权引用不截取。
          requireRule(!containsSecret(value, secrets(connection)),
            'hap_read_response_invalid', 'credential_in_value');
          let definition = null;
          if (!referenceOnly && (diagnostic.fieldBytes > DEFAULT_FIELD_BYTES
              || Array.isArray(value) && value.length > MAX_ATTACHMENT_ITEMS)) {
            // 还需识别100项以上的附件列表；结构请求仍共享原查询的取消信号。
            if (fieldMetadata === undefined) fieldMetadata = await readFieldMetadata(scope, connection, controller.signal);
            const selected = fieldMetadata.filter(f => f?.id === field);
            requireRule(selected.length === 1,
              'hap_read_response_invalid', 'field_metadata_invalid');
            definition = selected[0];
          }
          const display = referenceOnly ? value : truncateDisplayArrays(value,definition);
          const displayBytes = display === value ? diagnostic.fieldBytes : Buffer.byteLength(JSON.stringify(display));
          requireRule(referenceOnly || displayBytes <= fieldByteLimit(definition),
            'hap_read_response_invalid', 'field_too_large');
          diagnostic.stage = 'field_project';
          projected[field] = scope.relationConnectionAliases?.[field] && value != null
            ? {needsQuery:true} : value == null ? null : displayValue(display, scope.subtableFieldIds?.[field] || null);
        }
        rows.push(projected);
      }
      // 已获准读取的记录也需要真实ID供关联选择；不能为了定位而要求额外update权限。
      // 只返回当前页的独立标识，不放开其他系统字段，写入仍由原操作/目标范围独立校验。
      diagnostic.stage = 'record_ids';
      delete diagnostic.fieldId; delete diagnostic.fieldBytes;
      delete diagnostic.arrayLength; delete diagnostic.valueType;
      const recordIds = result.data.rows.map(row => row.rowid || row.rowId);
      for (const [index, value] of recordIds.entries()) {
        diagnostic.rowIndex = index;
        diagnostic.recordIdPresent = value != null && value !== '';
        diagnostic.recordIdType = valueType(value);
        requireRule(validId(value) && !containsSecret(value, secrets(connection)),
          'hap_read_response_invalid', !diagnostic.recordIdPresent ? 'record_id_missing'
            : !validId(value) ? 'record_id_invalid' : 'record_id_contains_credential');
      }
      return {rows, pageIndex, pageSize, recordIds};
    } catch (error) {
      diagnostic.elapsedMs = Math.max(0, Date.now() - started);
      try { emitReadDiagnostic(diagnostic, error, secrets(connection), options.onDiagnostic); }
      catch (_) { /* 观察参数故障不改变原错误。 */ }
      if (error instanceof HapReadError) throw error;
      throw new HapReadError('hap_read_upstream_failed');
    } finally {
      clearTimeout(timer);
      if (reader) { try { await reader.cancel(); } catch (_) {} }
    }
  }
  const writer = () => require('./website_hap_write.cjs').createWriter(scopes,
    {root, connections, transport, headers, validConnection, secrets, userFailure, oauth, requestSignal, ErrorType:HapReadError, containsSecret, displayValue, fieldByteLimit,
      truncateDisplayArrays, maxResponse:MAX_RESPONSE, maxAttachmentItems:MAX_ATTACHMENT_ITEMS, maxPageSize:MAX_PAGE_SIZE});
  return Object.freeze({queryRows,
    queryRelatedRows:(...args) => writer().queryRelatedRows(...args),
    queryRelationCandidates:(...args) => writer().queryRelationCandidates(...args),
    setRelationReferences:(...args) => writer().setRelationReferences(...args),
    createRelatedRow:(...args) => writer().createRelatedRow(...args),
    updateRelatedRow:(...args) => writer().updateRelatedRow(...args),
    querySubtableRows:(...args) => writer().querySubtableRows(...args),
    createSubtableRow:(...args) => writer().createSubtableRow(...args),
    updateSubtableRow:(...args) => writer().updateSubtableRow(...args),
    createRow:(alias, values) => writer().createRow(alias, values),
    updateRow:(alias, recordId, values) => writer().updateRow(alias, recordId, values)});
}
module.exports = {createHapReader, HapReadError};
