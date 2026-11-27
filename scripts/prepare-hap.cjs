'use strict';

const { copyFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const target = 'functions/site/module-icons.cjs';
copyFileSync(join(root, 'frontend/module-icons.js'), join(root, target));
console.log('Prepared ' + target);
