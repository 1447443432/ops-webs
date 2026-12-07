'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

test('icon upload sends the local file to HAP storage after name and size validation', async () => {
  const { uploadIconAttachment } = await import('../hap-view-plugin/src/icon-upload.mjs');
  const file = new File(['image'], 'test.png', { type: 'image/png' });
  const key = 'files/test.png';
  const context = { projectId: 'project', appId: 'app', worksheetId: 'worksheet' };
  let uploadCount = 0;
  const result = await uploadIconAttachment(file, context, async (args) => {
    assert.deepEqual(args, { ...context, type: 0, files: [{ bucket: 4, ext: '.png' }] });
    return [{ key, uptoken: 'ticket', serverName: 'https://p1.mingdaoyun.cn/',
      fileName: 'test.png', url: 'https://p1.mingdaoyun.cn/' + key }];
  }, async (url, init) => {
    uploadCount++;
    assert.equal(url, 'https://upload.qiniup.com/');
    assert.equal(init.body.get('file').name, file.name);
    assert.equal(init.body.get('key'), key);
    return Response.json({ key, fsize: file.size });
  });
  assert.equal(uploadCount, 1);
  assert.equal(result.attachments[0].fileExt, '.png');
  assert.equal(result.attachments[0].originalFileName, 'test');
  await assert.rejects(uploadIconAttachment(new File(['x'], 'icon.svg'), context, () => assert.fail()), /invalid_icon_file/);
});

test('plugin reads and edits module records only through the worksheet SDK', async () => {
  const { default: toolkit } = await import('../hap-view-plugin/src/worksheet.mjs');
  const worksheetId = '6b0956e6c6718e4e9eb1d585';
  const type = '6b0957bdc6718e4e9eb1d77d';
  const visibility = '6b0957bdc6718e4e9eb1d77f';
  const name = '6b0956e69d68901ba4a192db';
  const key = '6b0957bdc6718e4e9eb1d77e';
  const sort = '6b0956e69d68901ba4a192e0';
  const icon = '6b0956e69d68901ba4a192df';
  const attachment = '6b0957bdc6718e4e9eb1d781';
  const imageUrl = 'https://files.example.test/icon.png?signature=sample';
  const row = { rowid: 'encode', [type]: '["module_config"]', [visibility]: '["show"]', [name]: 'Encode', [key]: 'base64-encode', [sort]: '1',
    [attachment]: JSON.stringify([{ originalFilename: 'logo.png', url: imageUrl }]) };
  const hidden = { ...row, rowid: 'hidden', [visibility]: '["hide"]', [key]: 'prometheus-config', [sort]: '2',
    [attachment]: [{ fileName: 'logo.svg', url: 'https://files.example.test/logo.svg' }] };
  const privateRow = { ...row, rowid: 'account', [type]: '["site_account"]' };
  const calls = [];
  const api = {
    getFilterRows: async (args) => {
      calls.push(args);
      return { resultCode: 1, data: [row, hidden, privateRow], count: 3 };
    },
    updateWorksheetRow: async (args) => {
      calls.push(args);
      return { resultCode: 1 };
    }
  };
  const context = { appId: 'app', worksheetId, viewId: '6b0d07ecb5764daa73deed16', currentAccount: { accountId: 'user', fullname: 'User' } };
  const member = toolkit(context, api);
  assert.deepEqual((await member.request('/api/site/modules', 'GET')).modules.map(({ rowId }) => rowId), ['encode']);
  assert.deepEqual(calls[0].filterControls.map(({ values }) => values[0]), ['module_config', 'show']);
  await assert.rejects(member.request('/api/site/modules/update', 'POST', { rowId: 'encode', name: 'Changed' }), /worksheet_permission/);
  const opened = [];
  const modal = { openRecordInfo: async (params) => { opened.push(params); return { action: 'update' }; } };
  await assert.rejects(toolkit(context, api, {}, undefined, modal).openModuleAttachments('encode'), /worksheet_permission/);
  const admin = toolkit({ ...context, isCharge: true }, api, {}, undefined, modal);
  const list = await admin.request('/api/site/modules', 'GET');
  assert.equal(list.supportsModuleIcons, true);
  assert.deepEqual(list.modules.map(({ rowId }) => rowId), ['encode', 'hidden']);
  assert.deepEqual(list.modules.map(({ iconAttachmentUrl }) => iconAttachmentUrl), [imageUrl, '']);
  await assert.rejects(admin.openModuleAttachments('account'), /not_found/);
  await admin.openModuleAttachments('encode');
  assert.deepEqual(opened, [{ appId: 'app', worksheetId, viewId: '6b0956e6c6718e4e9eb1d589', recordId: 'encode' }]);
  assert.equal(calls.at(-1).viewId, '6b0956e6c6718e4e9eb1d589');
  await assert.rejects(admin.request('/api/site/modules/update', 'POST', { rowId: 'account', name: 'Changed' }), /not_found/);
  await assert.rejects(admin.request('/api/site/modules/update', 'POST', { rowId: 'encode', icon: '<svg>' }), /invalid_parameter/);
  await admin.request('/api/site/modules/update', 'POST', { rowId: 'encode', name: 'Changed', icon: 'server' });
  assert.equal(calls.at(-1).rowId, 'encode');
  assert.deepEqual(calls.at(-1).newOldControl.find(({ controlId }) => controlId === name), { controlId: name, type: 2, value: 'Changed' });
  assert.deepEqual(calls.at(-1).newOldControl.find(({ controlId }) => controlId === icon), { controlId: icon, type: 2, value: 'server' });
  await admin.request('/api/site/modules/update', 'POST', { rowId: 'encode', icon: '' });
  assert.deepEqual(calls.at(-1).newOldControl.find(({ controlId }) => controlId === icon), { controlId: icon, type: 2, value: '' });
  const share = toolkit({ ...context, isCharge: true, shareState: { shareId: 'link' } }, api, { audience: 'public' });
  const beforeShare = calls.length;
  assert.equal((await share.request('/api/auth/session', 'GET')).isAdmin, false);
  const external = { ...row, rowid: 'external', [key]: '', [name]: '百度', [sort]: '5',
    '6b0956e69d68901ba4a192de': 'https://www.baidu.com/' };
  const shareRows = [row, hidden, privateRow, external];
  const publicShare = toolkit({ ...context, shareState: { shareId: 'link' } }, {
    async getFilterRows(args) {
      calls.push(args);
      return { resultCode: 1, data: shareRows, count: shareRows.length };
    }
  }, {}, undefined, modal);
  assert.equal(publicShare.openModuleAttachments, undefined);
  assert.deepEqual((await publicShare.request('/api/site/modules/public', 'GET')).modules.map(({ rowId, externalUrl }) =>
    [rowId, externalUrl]), [['encode', ''], ['external', 'https://www.baidu.com/']]);
  assert.equal(calls.at(-1).viewId, context.viewId);
  assert.deepEqual(calls.at(-1).filterControls.map(({ values }) => values[0]), ['module_config', 'show']);
  external[visibility] = '["hide"]';
  assert.deepEqual((await publicShare.request('/api/site/modules/public', 'GET')).modules.map(({ rowId }) => rowId), ['encode']);
  await assert.rejects(share.request('/api/site/modules', 'GET'), /worksheet_permission/);
  await assert.rejects(share.request('/api/site/modules/update', 'POST', { rowId: 'encode' }), /worksheet_permission/);
  const otherView = toolkit({ worksheetId, viewId: 'view' }, api);
  await assert.rejects(otherView.request('/api/site/modules/public', 'GET'), /worksheet_unavailable/);
  assert.equal(calls.length, beforeShare + 2);
  assert.equal(calls.filter((call) => call.newOldControl).length, 2);
});

test('separate public worksheet exposes only listed public built-ins without a HAP account', async () => {
  const { default: toolkit } = await import('../hap-view-plugin/src/worksheet.mjs');
  const controls = [
    { controlId: 'name', controlName: '模块名称' }, { controlId: 'key', controlName: '内置标识' },
    { controlId: 'visible', controlName: '是否显示', options: [{ key: 'public', value: '显示' }] },
    { controlId: 'documentation', controlName: '规则文档链接' },
    { controlId: 'description', controlName: '模块简介' }
  ];
  const row = { rowid: 'one', key: 'base64-encode', visible: '["public"]' };
  const client = toolkit({ worksheetId: 'public', viewId: 'shared', controls, shareState: { shareId: 'link' }, isCharge: true }, {
    async getFilterRows({ filterControls }) {
      assert.deepEqual(filterControls.map(({ values }) => values[0]), ['public']);
      return { resultCode: 1, count: 2, data: [
        row,
        { rowid: 'two', key: 'prometheus-config', visible: '["hide"]', documentation: 'https://example.test/hidden' }
      ] };
    }
  }, { audience: 'public' });
  assert.equal((await client.request('/api/auth/session', 'GET')).isAdmin, false);
  assert.deepEqual(await client.request('/api/site/modules/public', 'GET'), { keys: ['base64-encode'] });
  row.documentation = 'https://example.test/rules';
  row.description = '生成 Base64 环境变量';
  assert.deepEqual(await client.request('/api/site/modules/public', 'GET'), { modules: [
    { rowId: 'builtin-base64-encode', key: 'base64-encode', visible: true, documentationUrl: row.documentation, description: row.description }
  ] });
});

test('rule documentation is optional, editable by admins and follows module visibility', async () => {
  const { default: toolkit } = await import('../hap-view-plugin/src/worksheet.mjs');
  const context = { worksheetId: '6b0956e6c6718e4e9eb1d585', viewId: '6b0d07ecb5764daa73deed16',
    currentAccount: { accountId: 'administrator', fullname: 'Admin' }, isCharge: true };
  const type = '6b0957bdc6718e4e9eb1d77d';
  const name = '6b0956e69d68901ba4a192db';
  const key = '6b0957bdc6718e4e9eb1d77e';
  const visibility = '6b0957bdc6718e4e9eb1d77f';
  const documentation = '6b0e5be15249743bc64557c9';
  const url = 'https://docs.example.test/rules';
  const row = { rowid: 'encode', [name]: 'Encode', [key]: 'base64-encode',
    [type]: '["module_config"]', [visibility]: '["show"]' };
  const hidden = { ...row, rowid: 'hidden', [key]: 'prometheus-config',
    [visibility]: '["hide"]', [documentation]: 'https://docs.example.test/private' };
  const api = {
    async getFilterRows() { return { resultCode: 1, data: [row, hidden], count: 2 }; },
    async updateWorksheetRow({ rowId, newOldControl }) {
      assert.equal(rowId, row.rowid);
      Object.assign(row, Object.fromEntries(newOldControl.map(({ controlId, value }) => [controlId, value])));
      return { resultCode: 1 };
    }
  };
  const admin = toolkit(context, api);
  const guest = toolkit({ ...context, shareState: { shareId: 'link' } }, api);
  const readPublic = async () => (await guest.request('/api/site/modules/public', 'GET')).modules.map(
    ({ key, documentationUrl }) => [key, documentationUrl]);
  const update = (documentationUrl) => admin.request('/api/site/modules/update', 'POST', { rowId: row.rowid, documentationUrl });

  assert.equal((await admin.request('/api/site/modules', 'GET')).supportsModuleDocumentation, true);
  assert.deepEqual(await readPublic(), [['base64-encode', '']]);
  for (const invalid of ['ftp://docs.example.test/rules', 'https://user@docs.example.test/rules', '/rules', 42]) {
    await assert.rejects(update(invalid), /invalid_parameter/);
  }
  await assert.rejects(guest.request('/api/site/modules/update', 'POST', { rowId: row.rowid, documentationUrl: url }), /worksheet_permission/);
  await update(' ' + url + ' ');
  assert.equal(row[documentation], url);
  assert.deepEqual(await readPublic(), [['base64-encode', url]]);
  await admin.request('/api/site/modules/update', 'POST', { rowId: row.rowid, name: 'Renamed' });
  assert.equal(row[documentation], url);
  await update('');
  assert.equal(row[documentation], '');
  assert.deepEqual(await readPublic(), [['base64-encode', '']]);
});

test('module descriptions can be blank, are limited to 48 characters, and follow module visibility', async () => {
  const { default: toolkit } = await import('../hap-view-plugin/src/worksheet.mjs');
  const context = { worksheetId: '6b0956e6c6718e4e9eb1d585', viewId: '6b0d07ecb5764daa73deed16',
    currentAccount: { accountId: 'administrator', fullname: 'Admin' }, isCharge: true };
  const type = '6b0957bdc6718e4e9eb1d77d';
  const name = '6b0956e69d68901ba4a192db';
  const key = '6b0957bdc6718e4e9eb1d77e';
  const visibility = '6b0957bdc6718e4e9eb1d77f';
  const description = '6b168a42c155ae3ec84c64d6';
  const row = { rowid: 'encode', [name]: 'Encode', [key]: 'base64-encode',
    [type]: '["module_config"]', [visibility]: '["show"]' };
  const hidden = { ...row, rowid: 'hidden', [key]: 'prometheus-config',
    [visibility]: '["hide"]', [description]: '管理员工具' };
  const api = {
    async getFilterRows() { return { resultCode: 1, data: [row, hidden], count: 2 }; },
    async updateWorksheetRow({ rowId, newOldControl }) {
      assert.equal(rowId, row.rowid);
      Object.assign(row, Object.fromEntries(newOldControl.map(({ controlId, value }) => [controlId, value])));
      return { resultCode: 1 };
    }
  };
  const admin = toolkit(context, api);
  const guest = toolkit({ ...context, shareState: { shareId: 'link' } }, api);
  const readPublic = async () => (await guest.request('/api/site/modules/public', 'GET')).modules.map(
    ({ rowId, description }) => [rowId, description]);
  const update = (description) => admin.request('/api/site/modules/update', 'POST', { rowId: row.rowid, description });
  const text = '配'.repeat(48);

  assert.equal((await admin.request('/api/site/modules', 'GET')).moduleDescriptionLimit, 48);
  assert.deepEqual(await readPublic(), [['encode', '']]);
  await assert.rejects(update(text + '置'), /invalid_parameter/);
  await assert.rejects(guest.request('/api/site/modules/update', 'POST', { rowId: row.rowid, description: text }), /worksheet_permission/);
  await update(' ' + text + ' ');
  assert.equal(row[description], text);
  assert.deepEqual(await readPublic(), [['encode', text]]);
  await update('');
  assert.equal(row[description], '');
  assert.deepEqual(await readPublic(), [['encode', '']]);
});

test('toolkit logout restricts the same HAP identity to public tools and protects password policy writes', async () => {
  const { default: toolkit } = await import('../hap-view-plugin/src/worksheet.mjs');
  const context = { appId: 'app', worksheetId: '6b0956e6c6718e4e9eb1d585', viewId: 'view', isCharge: true,
    currentAccount: { accountId: 'administrator', fullname: 'Admin' } };
  const type = '6b0957bdc6718e4e9eb1d77d';
  const name = '6b0956e69d68901ba4a192db';
  const value = '6b0957bdc6718e4e9eb1d784';
  const rows = [];
  const storage = new Map();
  const clientStorage = { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) };
  const api = {
    async getFilterRows({ filterControls }) {
      assert.deepEqual(filterControls.map(({ values }) => values[0]), ['system_config', 'password-policy']);
      return { resultCode: 1, count: rows.length, data: rows };
    },
    async addWorksheetRow({ receiveControls }) {
      rows.push({ rowid: 'policy', ...Object.fromEntries(receiveControls.map(({ controlId, value }) => [controlId, value])) });
      return { rowid: 'policy' };
    }
  };
  const plugin = toolkit(context, api, {}, clientStorage);
  const rules = { minLength: 10, maxLength: 64, requireLetter: true, requireDigit: true, requireSymbol: false };
  assert.equal((await plugin.request('/api/auth/policy', 'GET')).isDefault, true);
  await plugin.request('/api/auth/admin/policy', 'POST', rules);
  assert.equal(rows[0][name], 'password-policy');
  assert.equal(rows[0][type], '["system_config"]');
  assert.deepEqual(JSON.parse(rows[0][value]), rules);
  assert.deepEqual(await plugin.request('/api/auth/policy', 'GET'), { ...rules, isDefault: false });
  await plugin.request('/api/auth/logout', 'POST');
  const reloaded = toolkit(context, api, {}, clientStorage);
  assert.equal((await reloaded.request('/api/auth/session', 'GET')).loggedIn, false);
  await assert.rejects(reloaded.request('/api/auth/admin/policy', 'POST', rules), /worksheet_permission/);
  await reloaded.request('/api/auth/login', 'POST');
  assert.equal((await reloaded.request('/api/auth/session', 'GET')).isAdmin, true);
});
