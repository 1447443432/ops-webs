'use strict';

const scope = process.env.OPS_TOOLKIT_WORKSHEET_MODE === 'current'
  ? require('./plugin_worksheet_scope.json')
  : require('./mingo_hap_scope.json');

const binding = process.env.OPS_HAP_BINDING_FIELD;
if (process.env.OPS_TOOLKIT_WORKSHEET_MODE === 'current' && /^[a-f0-9]{24}$/i.test(binding || '')) {
  const fields = scope['module-config'].fieldIds;
  if (!fields.includes(binding)) fields.push(binding);
}

module.exports = scope;
