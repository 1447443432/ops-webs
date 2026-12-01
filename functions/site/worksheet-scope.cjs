'use strict';

const scope = process.env.OPS_TOOLKIT_WORKSHEET_MODE === 'current'
  ? require('./plugin_worksheet_scope.json')
  : require('./mingo_hap_scope.json');

module.exports = scope;
