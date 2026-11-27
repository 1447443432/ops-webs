'use strict';
// 兼容原子表外观；校验、分页、源行写入与partial回执统一由关系引擎实现。
const {createRelations}=require('./website_hap_related.cjs');
function createSubtables(options){return createRelations(options,false);}
module.exports={createSubtables};
