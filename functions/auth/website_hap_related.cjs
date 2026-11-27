'use strict';
// 子表与关联共用父范围、真实来源、分页成员和部分成功引擎；公开参数不能替换目标连接。
// 公开最多200不代表上游关系接口一次能返200；证明沿用已兼容的50条，不能拿短页猜步长。
const PROOF_PAGE_SIZE = 50;
const MAX_MEMBERSHIP_ROWS = 5000;
function createRelations(h, relationMode=false) {
  const {context,send,scopedRow,encode,rule,id,plain,ErrorType,containsSecret,secrets,displayValue,fieldByteLimit,truncateDisplayArrays,scopes,
    validateUpdates,requireUpdateSuccess,requestBudget,fieldBody,maxPageSize,maxWriteItems} = h;
  const q=encodeURIComponent, code=suffix=>(relationMode?'hap_relation_':'hap_subtable_')+suffix;
  const kind=f=>String(f?.type), table=f=>['34','SubTable'].includes(kind(f)), relation=f=>['29','Relation'].includes(kind(f));
  function binding(alias,parentId,fieldId,operation) {
    // 改目标内容核目标update和父read；只有维护父引用才要求父update，不能互相推定权限。
    const parentOperation=relationMode ? (['create','references'].includes(operation)?'update':'read') : operation;
    const {scope,connection}=context(alias,parentOperation);
    rule(id(parentId)&&id(fieldId));
    if (relationMode) {
      const targetAlias=scope.relationConnectionAliases?.[fieldId];
      rule(typeof targetAlias==='string',code('scope_invalid'));
      const target=context(targetAlias,operation==='references'?'read':operation);
      rule(target.scope.appId===scope.appId,code('scope_invalid'));
      return {scope,connection,parentId,fieldId,columns:target.scope.fieldIds,source:target.scope.worksheetId,
        targetScope:target.scope,targetConnection:target.connection};
    }
    const columns=scope.subtableFieldIds?.[fieldId],source=scope.subtableWorksheetIds?.[fieldId];
    rule(Array.isArray(columns)&&columns.length>0&&id(source),code('scope_invalid'));
    return {scope,connection,parentId,fieldId,columns,source,targetConnection:connection};
  }
  async function parent(c,writable) {
    const data=await send(c.connection,'/v3/app/worksheets/'+q(c.scope.worksheetId)+'?responseFormat=json','GET');
    rule(plain(data)&&data.worksheetId===c.scope.worksheetId&&Array.isArray(data.fields)&&data.fields.length<=1024,code('scope_changed'));
    if(c.scope.readRecordScope==='view') rule(Array.isArray(data.views)&&data.views.filter(v=>v.id===c.scope.viewId).length===1,'hap_write_record_out_of_scope');
    const fields=data.fields.filter(f=>f?.id===c.fieldId);
    // 隐藏不硬挡批准读取；真正写父引用时仍核隐藏/只读，不能把展示策略扩成写许可。
    rule(fields.length===1&&(relationMode?relation(fields[0]):table(fields[0]))&&fields[0].dataSource===c.source
      &&(!writable||(fields[0].isHidden===false&&fields[0].isReadOnly===false)),code('scope_changed'));
    const next = fields[0];
    if (relationMode) {
      rule([1,2].includes(Number(next.subType)), code('scope_changed'));
      // 两次核验间已观察到单/多条变化就停止，不用第一次的set模式覆盖新的多条集合。
      rule(!c.parentField || Number(c.parentField.subType) === Number(next.subType), code('scope_changed'));
    }
    c.parentField=next;
    await scopedRow(c.scope,c.connection,c.parentId);
  }
  async function targetMetadata(c, purpose = 'read', input = null) {
    // 子表不区分来源类型，统一从已核父上下文带主表Id；普通Relation不能借此改变授权路径。
    const parentQuery=relationMode?'':'&parentWorksheetId='+q(c.scope.worksheetId);
    const data=await send(c.targetConnection,'/v3/app/worksheets/'+q(c.source)+'?responseFormat=json'+parentQuery,'GET');
    rule(plain(data)&&data.worksheetId===c.source&&Array.isArray(data.fields)&&data.fields.length<=1024,code('scope_changed'));
    if(c.targetScope?.readRecordScope==='view') rule(Array.isArray(data.views)
      &&data.views.filter(v=>v.id===c.targetScope.viewId).length===1,code('scope_changed'));
    // 只读投影核全部批准列；局部写只核实际输入列；身份核验不读取/展开目标字段内容。
    if(purpose==='write')rule(plain(input));
    const columns=purpose==='identity'?[]:purpose==='write'?c.columns.filter(column=>Object.hasOwn(input,column)):c.columns;
    c.fields=columns.map(column=>{
      const selected=data.fields.filter(f=>f?.id===column);
      // 批准读取不核隐藏标记；实际提交隐藏列及SubTable写值仍拒绝，局部写不核无关列。
      rule(selected.length===1&&(purpose!=='write'||selected[0].isHidden===false)
        &&(purpose==='write'||!table(selected[0])),code('scope_changed'));
      // 数据按物理Id取值；别名仅是描述，不能因重名/改名阻断合法字段或参与授权。
      return selected[0];
    });
    if(c.targetScope) c.childScope=c.targetScope;
    else {
      c.childScope={appId:c.scope.appId,worksheetId:c.source,fieldIds:c.columns,readRecordScope:'all'};
      // 子表明细中的关联列可引用显式源连接已有的绑定，但绝不借此扩大子表批准列。
      const declared=Object.values(scopes||{}).filter(s=>s.appId===c.scope.appId&&s.worksheetId===c.source&&s.relationConnectionAliases);
      rule(declared.length<=1,code('scope_invalid'));
      if(declared.length) c.childScope.relationConnectionAliases=declared[0].relationConnectionAliases;
    }
  }
  async function prepare(c,writable=false,purpose='read',input=null){await parent(c,writable);await targetMetadata(c,purpose,input);return c;}
  function pagination(p={}) {
    rule(plain(p)&&Object.keys(p).every(k=>['pageIndex','pageSize'].includes(k)));
    const {pageIndex=1,pageSize=20}=p;
    rule(Number.isInteger(pageIndex)&&pageIndex>=1&&pageIndex<=1000&&Number.isInteger(pageSize)&&pageSize>=1&&pageSize<=maxPageSize);
    return {pageIndex,pageSize};
  }
  async function page(c,p={}) {
    const {pageIndex,pageSize}=pagination(p);
    const data=await send(c.connection,'/v3/app/worksheets/'+q(c.scope.worksheetId)+'/rows/'+q(c.parentId)+'/relations/'+q(c.fieldId)
      +'?pageIndex='+pageIndex+'&pageSize='+pageSize+'&isReturnSystemFields=false&useFieldIdAsKey=true','GET');
    // 模式确认可识别旧实例忽略新参数；缺失时失败关闭，不能退回别名或假装空数据。
    rule(plain(data)&&data.useFieldIdAsKey===true&&Array.isArray(data.rows)&&data.rows.length<=pageSize&&Number.isSafeInteger(data.total)
      &&data.total>=data.rows.length&&data.total>=0,code('response_invalid'));
    const recordIds=data.rows.map(row=>row?.rowid||row?.rowId);
    rule(recordIds.every(id)&&new Set(recordIds).size===recordIds.length,code('response_invalid'));
    return {raw:data.rows,recordIds,total:data.total,pageIndex,pageSize};
  }
  async function parentReferences(c,deadline,allowEmptyWire=false) {
    // 先取父原引用；响应与秘密预算仍约束整个值，不能用未用尾部绕过校验。
    const row=await scopedRow(c.scope,c.connection,c.parentId,[c.fieldId]);
    rule(Object.hasOwn(row,c.fieldId),code('response_invalid'));
    const entries=row[c.fieldId];
    // MDAPI未存关系可补空字符串；仅替换计数允许待核标记，不能据此授成员或认定空集合。
    if(allowEmptyWire&&entries===''){
      rule(Date.now()<deadline,code('membership_budget_exceeded'));return {emptyWire:true};
    }
    rule(Array.isArray(entries),code('response_invalid'));
    const ids=entries.map(entry=>{
      rule(Date.now()<deadline,code('membership_budget_exceeded'));
      if(typeof entry==='string'){rule(id(entry),code('response_invalid'));return entry;}
      // name是未使用的展示标题；只核协议类型，长度受整响应预算约束，不作为成员门禁。
      rule(plain(entry)&&Object.keys(entry).every(k=>['sid','rowid','rowId','name'].includes(k))
        &&(entry.name==null||typeof entry.name==='string'),code('response_invalid'));
      const keys=['sid','rowid','rowId'].filter(k=>Object.hasOwn(entry,k));
      rule(keys.length>0&&keys.every(k=>id(entry[k])&&entry[k]===entry[keys[0]]),code('response_invalid'));
      return entry[keys[0]];
    });
    rule(new Set(ids).size===ids.length,code('response_invalid'));
    rule(Date.now()<deadline,code('membership_budget_exceeded'));
    return {ids};
  }
  async function replacementCount(c) {
    const deadline=Date.now()+15000,refs=await parentReferences(c,deadline,true);
    // 已证超过完整替换上限即可拒绝；更短的纯ID也可能截断，须独立核total与完整页。
    if(!refs.emptyWire&&refs.ids.length>maxWriteItems)return refs.ids.length;
    const seen=new Set();let total;
    // 写集合上限200与证明页大小独立：最多4个小页核全，不能只读第一小页就授权替换。
    for(let index=1;index<=Math.ceil(maxWriteItems/PROOF_PAGE_SIZE);index++) {
      rule(Date.now()<deadline,code('membership_budget_exceeded'));
      const result=await page(c,{pageIndex:index,pageSize:PROOF_PAGE_SIZE});
      rule(Date.now()<deadline,code('membership_budget_exceeded'));
      rule((total===undefined||total===result.total)
        &&result.raw.length===Math.min(PROOF_PAGE_SIZE,Math.max(0,result.total-(index-1)*PROOF_PAGE_SIZE))
        &&(!refs.emptyWire||result.total===0)&&result.recordIds.every(recordId=>!seen.has(recordId)),code('response_invalid'));
      total=result.total;
      if(total>maxWriteItems)return total; // 已知超限即由调用者拒绝，不继续读取或派发写入。
      for(const recordId of result.recordIds)seen.add(recordId);
      if(seen.size===total)return total;
    }
    throw new ErrorType(code('response_invalid'));
  }
  async function members(c,recordIds) {
    rule(Array.isArray(recordIds)&&recordIds.every(id));
    if(!recordIds.length)return;
    const deadline=Date.now()+15000,refs=await parentReferences(c,deadline);
    const pending=new Set(recordIds),linked=new Set(refs.ids.slice(0,MAX_MEMBERSHIP_ROWS));
    for(const recordId of pending)if(linked.has(recordId))pending.delete(recordId);
    if(!pending.size)return;
    rule(refs.ids.length<=MAX_MEMBERSHIP_ROWS,code('membership_budget_exceeded'));
    // 上游纯ID也可能截至1000条；合法数组缺项须查原父关系，对整批共用一次搜索和截止时间。
    const seen=new Set();let total;
    // 恢复50条×100页，仍只搜索5000条/15秒；上限扩容不应破坏原小批量写入口。
    for(let index=1;index<=MAX_MEMBERSHIP_ROWS/PROOF_PAGE_SIZE;index++) {
      rule(Date.now()<deadline,code('membership_budget_exceeded'));
      const result=await page(c,{pageIndex:index,pageSize:PROOF_PAGE_SIZE});
      rule(Date.now()<deadline,code('membership_budget_exceeded'));
      rule((total===undefined||total===result.total)&&result.raw.length===Math.min(PROOF_PAGE_SIZE,Math.max(0,result.total-(index-1)*PROOF_PAGE_SIZE))
        &&result.recordIds.every(recordId=>!seen.has(recordId)),code('response_invalid'));
      total=result.total;
      for(const recordId of result.recordIds){seen.add(recordId);pending.delete(recordId);}
      if(!pending.size)return;
      rule(index*PROOF_PAGE_SIZE<total,'hap_write_record_out_of_scope');
    }
    throw new ErrorType(code('membership_budget_exceeded'));
  }
  async function member(c,recordId){return members(c,[recordId]);}
  async function eligible(c,ids,identityOnly=false) {
    if(!ids.length)return [];
    // 选入/写前成员证明不下载目标正文；实际关联展示仍使用同一批准列集合。
    // 按本批ID取齐；固定50会把200条关系页误报为目标越界。写入小批次也不多取记录。
    rule(ids.length<=maxPageSize);
    const body={pageIndex:1,pageSize:ids.length,fields:identityOnly?['rowid']:c.columns,responseFormat:'json',useFieldIdAsKey:true,tableView:true,includeSystemFields:false,
      includeTotalCount:false,filter:{type:'condition',field:'rowid',operator:'in',value:ids}};
    if(c.targetScope.readRecordScope==='view')body.viewId=c.targetScope.viewId;
    const data=await send(c.targetConnection,'/v3/app/worksheets/'+q(c.source)+'/rows/list','POST',body);
    rule(plain(data)&&Array.isArray(data.rows)&&data.rows.length===ids.length,'hap_write_record_out_of_scope');
    const map=new Map(data.rows.map(row=>[row?.rowid||row?.rowId,row]));
    rule(map.size===ids.length&&ids.every(v=>map.has(v)),'hap_write_record_out_of_scope');
    return ids.map(v=>map.get(v));
  }
  function project(c,rows) {
    return rows.map(row=>{
      rule(plain(row),code('response_invalid'));const item=Object.create(null);
      for(const f of c.fields) {
        const key=f.id;
        if(typeof key!=='string'||!Object.hasOwn(row,key)){item[f.id]=null;continue;}
        // send已扫描完整原响应；仅截取展示副本，不影响成员证明或写入。
        const value=truncateDisplayArrays(row[key],f);
        rule(Buffer.byteLength(JSON.stringify(value))<=fieldByteLimit(f),code('response_invalid'));
        item[f.id]=displayValue(value);
      }
      return item;
    });
  }
  async function values(c,input,operation) {
    rule(plain(input)&&Object.keys(input).length>0&&Object.keys(input).length<=c.columns.length);
    rule(Object.keys(input).every(k=>c.columns.includes(k)),'hap_write_field_not_authorized');
    requestBudget(input);
    rule(!containsSecret(input,secrets(c.targetConnection)));
    // 专用逐字段批准不继承父/目标普通策略。
    const encoded=fieldBody(c.scope.relationshipWorkflowTriggerPolicy?.[c.fieldId]?.[operation]===true);
    for(const [key,value]of Object.entries(input)) {
      const f=c.fields.find(f=>f.id===key);
      if(['14','Attachment'].includes(kind(f))&&Array.isArray(value)) {
        rule(value.length<=maxWriteItems&&value.every(plain));
        // 同批附件来源一次证明父成员，不能为200个引用逐项重扫关系页。
        await members(c,[...new Set(value.map(ref=>ref.recordId))]);
      }
      encoded.add({id:key,value:await encode(c.childScope,c.targetConnection,f,value),updateType:'0',allowNewOptions:false});
    }
    requestBudget(encoded.body);return encoded.body;
  }
  // 只比较批准列实际使用的映射；不保存元数据快照，也不把未批准列加入投影。
  const projectionKey=c=>JSON.stringify(c.fields.map(f=>[f.id,String(f.type)]));
  async function query(alias,parentId,fieldId,p) {
    pagination(p);const c=await prepare(binding(alias,parentId,fieldId,'read'));
    const before=relationMode?null:projectionKey(c),result=await page(c,p);
    if(!relationMode) {
      // 即使使用Id键，返回前仍复核父来源/范围和批准列事实；别名不再是映射或比较依据。
      // 只重核事实，不重读/重放关系页；上游未提供原子快照，不能宣称跨服务原子性。
      await parent(c,false);await targetMetadata(c);
      rule(before===projectionKey(c),code('scope_changed'));
    }
    const rows=relationMode?await eligible(c,result.recordIds):result.raw;
    return {rows:project(c,rows),recordIds:result.recordIds,total:result.total,pageIndex:result.pageIndex,pageSize:result.pageSize};
  }
  async function candidates(alias,parentId,fieldId,p={}) {
    rule(relationMode);const {pageIndex,pageSize}=pagination(p),c=await prepare(binding(alias,parentId,fieldId,'read'));
    const body={pageIndex,pageSize,fields:c.columns,responseFormat:'json',useFieldIdAsKey:true,tableView:true,includeSystemFields:false,includeTotalCount:true};
    if(c.targetScope.readRecordScope==='view')body.viewId=c.targetScope.viewId;
    const data=await send(c.targetConnection,'/v3/app/worksheets/'+q(c.source)+'/rows/list','POST',body);
    rule(plain(data)&&Array.isArray(data.rows)&&data.rows.length<=pageSize&&Number.isSafeInteger(data.total)&&data.total>=data.rows.length,code('response_invalid'));
    const ids=data.rows.map(r=>r?.rowid||r?.rowId);rule(ids.every(id)&&new Set(ids).size===ids.length,code('response_invalid'));
    return {rows:project(c,data.rows),recordIds:ids,total:data.total,pageIndex,pageSize};
  }
  async function update(alias,parentId,fieldId,recordId,input) {
    const c=await prepare(binding(alias,parentId,fieldId,'update'),!relationMode,'write',input);
    rule(id(recordId));const body=await values(c,input,'update');await parent(c,!relationMode);await member(c,recordId);
    if(relationMode)await eligible(c,[recordId],true);
    await validateUpdates(c.childScope,c.targetConnection,recordId,c.fields,body.fields,relationMode?undefined:c.scope.worksheetId);
    const data=await send(c.targetConnection,'/v3/app/worksheets/'+q(c.source)+'/rows/'+q(recordId),'PATCH',body,true);
    requireUpdateSuccess(data,recordId);
    return {success:true,parentRecordId:parentId,recordId};
  }
  async function create(alias,parentId,fieldId,input) {
    if(!relationMode)context(alias,'update');
    const c=await prepare(binding(alias,parentId,fieldId,'create'),true,'write',input),body=await values(c,input,'create');
    const data=await send(c.targetConnection,'/v3/app/worksheets/'+q(c.source)+'/rows','POST',body,true);
    rule(plain(data)&&id(data.id),'hap_write_result_unknown');let dispatched=false;
    try {
      if(relationMode)await eligible(c,[data.id],true);await parent(c,true);dispatched=true;
      const linked=await send(c.connection,'/v3/app/worksheets/'+q(c.scope.worksheetId)+'/rows/'+q(parentId),'PATCH',
        {fields:[{id:fieldId,value:[data.id],updateType:relationMode&&Number(c.parentField.subType)===1?'0':'1',allowNewOptions:false}],triggerWorkflow:c.scope.relationshipWorkflowTriggerPolicy?.[fieldId]?.link===true},true);
      requireUpdateSuccess(linked,parentId);
      return {success:true,parentRecordId:parentId,recordId:data.id};
    } catch(error) {
      // 源行已存在：后续范围/结构失败也必须返回partial，不能允许页面重建源行或父订单。
      const partial=new ErrorType('hap_write_partial');
      partial.receipt={parentRecordId:parentId,fieldId,recordId:data.id,
        linkStatus:!dispatched||['hap_write_business_failed','hap_user_permission_denied','provider_reauthorization_required'].includes(error.code)?'not_applied':'unknown'};
      throw partial;
    }
  }
  async function references(alias,parentId,fieldId,ids,mode) {
    rule(relationMode);const c=binding(alias,parentId,fieldId,'references');await parent(c,true);
    const single=Number(c.parentField.subType)===1;mode??=single?'set':'append';
    rule(Array.isArray(ids)&&ids.length<=maxWriteItems&&ids.every(id)&&new Set(ids).size===ids.length
      &&['set','append','remove'].includes(mode)&&(!single||mode==='set'&&ids.length<=1));
    rule(ids.length>0||c.parentField.required!==true);
    // 解除只改已核父引用，清空也没有新目标；不因目标正文不可读而阻断父字段维护。
    if(mode==='remove')await members(c,ids);
    else if(ids.length){await targetMetadata(c,'identity');await eligible(c,ids,true);}
    if(mode==='set'&&!single)rule(await replacementCount(c)<=maxWriteItems,code('replace_budget_exceeded'));
    await parent(c,true);
    const data=await send(c.connection,'/v3/app/worksheets/'+q(c.scope.worksheetId)+'/rows/'+q(parentId),'PATCH',
      {fields:[{id:fieldId,value:ids,updateType:{set:'0',append:'1',remove:'2'}[mode],allowNewOptions:false}],triggerWorkflow:c.scope.relationshipWorkflowTriggerPolicy?.[fieldId]?.link===true},true);
    requireUpdateSuccess(data,parentId);
    return {success:true,recordId:parentId};
  }
  async function validateReplacement(scope,connection,recordId,field) {
    // 调用者已核当前行权限/成员及最新字段；这里仅核整组覆盖预算，不借源别名另授CRUD权限。
    rule(relation(field) && [1,2].includes(Number(field.subType)), code('scope_changed'));
    if (Number(field.subType)===2) {
      rule(await replacementCount({scope,connection,parentId:recordId,fieldId:field.id})<=maxWriteItems,code('replace_budget_exceeded'));
    }
  }
  async function validateReferences(scope,field,value) {
    const alias=scope.relationConnectionAliases?.[field.id];rule(typeof alias==='string',code('scope_invalid'));
    const target=context(alias,'read');rule(target.scope.appId===scope.appId&&field.dataSource===target.scope.worksheetId,code('scope_changed'));
    const ids=Array.isArray(value)?value:value==null?[]:[value];
    rule([1,2].includes(Number(field.subType))&&ids.length<=(Number(field.subType)===1?1:maxWriteItems)&&ids.every(id)&&new Set(ids).size===ids.length);
    rule(ids.length>0||field.required!==true);
    const c={targetScope:target.scope,targetConnection:target.connection,source:target.scope.worksheetId,columns:target.scope.fieldIds};
    if(ids.length){await targetMetadata(c,'identity');await eligible(c,ids,true);}
    return ids;
  }
  const safe=fn=>async(...args)=>{try{return await fn(...args);}catch(error){if(error instanceof ErrorType)throw error;throw new ErrorType('hap_write_argument_invalid');}};
  return {querySubtableRows:safe(query),createSubtableRow:safe(create),updateSubtableRow:safe(update),
    queryRelatedRows:safe(query),queryRelationCandidates:safe(candidates),setRelationReferences:safe(references),
    createRelatedRow:safe(create),updateRelatedRow:safe(update),validateReferences:safe(validateReferences),validateReplacement:safe(validateReplacement)};
}
module.exports={createRelations};
