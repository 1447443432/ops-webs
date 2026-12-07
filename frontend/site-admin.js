/*
 * 站点管理界面：模块管理、账号管理、系统配置。
 * 仅调用 /api/site 与 /api/auth 的管理员接口。
 */
(function () {
  'use strict';

  function T(key, vars) {
    return window.__siteT ? window.__siteT(key, vars) : key;
  }
  function api() {
    return window.__siteApi;
  }
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      if (ch === '&') return '&amp;';
      if (ch === '<') return '&lt;';
      if (ch === '>') return '&gt;';
      if (ch === '"') return '&quot;';
      return '&#39;';
    });
  }
  function toast(message, kind) {
    if (typeof window.__siteToast === 'function') window.__siteToast(message, kind);
  }

  var MODE_OPTIONS = [
    { value: 'iframe', label: 'modeIframe' },
    { value: 'newWindow', label: 'modeNewWindow' },
    { value: 'external', label: 'modeExternal' }
  ];

  function modeLabel(value) {
    var found = MODE_OPTIONS.filter(function (item) { return item.value === value; })[0];
    return found ? T(found.label) : value || '—';
  }

  function defaultPolicy() {
    return { minLength: 8, maxLength: 64, requireLetter: true, requireDigit: true, requireSymbol: false };
  }

  window.__renderAdmin = function (host, ctx) {
    var view = {
      tab: ctx.worksheetMode ? 'modules' : window.__adminTab || 'modules',
      modules: undefined,
      modulesError: null,
      supportsModuleIcons: false,
      supportsModuleDocumentation: false,
      moduleDescriptionLimit: 0,
      accounts: undefined,
      accountsError: null,
      policy: undefined,
      policyError: null,
      notice: {},
      busy: false,
      loading: { modules: false, accounts: false, policy: false }
    };

    var root = document.createElement('div');
    root.className = 'admin';
    host.replaceChildren(root);

    function setNotice(tab, message, kind) {
      view.notice[tab] = message ? { message: message, kind: kind || 'error' } : null;
    }
    function noticeHtml(tab) {
      var notice = view.notice[tab];
      if (!notice) return '';
      return '<p class="admin-notice admin-notice-' + escapeHtml(notice.kind) + '" role="alert">' + escapeHtml(notice.message) + '</p>';
    }
    function skeletonHtml() {
      return '<div class="admin-skeleton" aria-hidden="true"><span></span><span></span><span></span></div>';
    }
    function errorHtml(err, retryAttr) {
      var message = (err && err.message) || T('unknownError');
      return '<div class="admin-error" role="alert"><p>' + escapeHtml(T('loadFailed') + '：' + message) + '</p>' +
        '<button type="button" class="btn btn-secondary btn-small" ' + retryAttr + '>' + escapeHtml(T('retry')) + '</button></div>';
    }

    function frame() {
      root.innerHTML =
        '<div class="panel-head"><div><h2>' + escapeHtml(T(ctx.pluginMode ? 'tabConfig' : 'adminTitle')) + '</h2></div></div>' +
        (ctx.worksheetMode ? '' : '<div class="tabs" role="tablist">' +
        [['modules', 'tabModules'], ['accounts', 'tabAccounts'], ['config', ctx.pluginMode ? 'pluginPasswordRules' : 'tabConfig']].map(function (pair) {
          var active = view.tab === pair[0];
          return '<button type="button" role="tab" class="tab' + (active ? ' is-active' : '') + '" aria-selected="' +
            (active ? 'true' : 'false') + '" data-tab="' + pair[0] + '">' + escapeHtml(T(pair[1])) + '</button>';
        }).join('') +
        '</div>') + '<div id="adminTabBody" class="admin-body' + (ctx.worksheetMode ? ' admin-modules-only' : '') + '"></div>';
      root.querySelectorAll('[data-tab]').forEach(function (button) {
        button.addEventListener('click', function () {
          view.tab = button.getAttribute('data-tab');
          window.__adminTab = view.tab;
          ctx.onTabChange?.();
          frame();
        });
      });
      body();
    }

    function body() {
      var target = root.querySelector('#adminTabBody');
      if (!target) return;
      if (view.tab === 'modules') modulesTab(target);
      else if (view.tab === 'accounts') accountsTab(target);
      else configTab(target);
    }

    function requestData(kind) {
      if (view.loading[kind]) return;
      view.loading[kind] = true;
      if (kind === 'modules') {
        view.modules = undefined;
        view.modulesError = null;
        body();
        api().get('/api/site/modules')
          .then(function (data) {
            view.modules = Array.isArray(data.modules) ? data.modules : [];
            view.supportsModuleIcons = data.supportsModuleIcons === true && Boolean(window.ModuleIcons);
            view.supportsModuleDocumentation = data.supportsModuleDocumentation === true;
            view.moduleDescriptionLimit = Number.isInteger(data.moduleDescriptionLimit) && data.moduleDescriptionLimit > 0
              ? data.moduleDescriptionLimit : 0;
          })
          .catch(function (err) {
            view.modulesError = err;
            if (err.status === 401) { ctx.onSessionExpired(); return; }
          })
          .then(function () { view.loading.modules = false; body(); });
      } else if (kind === 'accounts') {
        view.accounts = undefined;
        view.accountsError = null;
        body();
        api().get('/api/auth/admin/accounts')
          .then(function (data) { view.accounts = Array.isArray(data.accounts) ? data.accounts : []; })
          .catch(function (err) {
            view.accountsError = err;
            if (err.status === 401) { ctx.onSessionExpired(); return; }
          })
          .then(function () { view.loading.accounts = false; body(); });
      } else {
        view.policy = undefined;
        view.policyError = null;
        body();
        api().get('/api/auth/policy')
          .then(function (data) { view.policy = data; })
          .catch(function (err) { view.policyError = err; })
          .then(function () { view.loading.policy = false; body(); });
      }
    }

    function mapWriteError(err) {
      switch (err && err.code) {
        case 'last_visible_module': return T('lastVisibleBlocked');
        case 'last_admin_protected': return T('lastAdminBlocked');
        case 'initial_admin_protected': return T('initialAdminProtected');
        case 'write_result_unknown': return T('unknownResult');
        default: return (err && err.message) || T('unknownError');
      }
    }

    function runWrite(tab, action, successMessage) {
      if (view.busy) return Promise.resolve(false);
      view.busy = true;
      setNotice(tab, null);
      return action()
        .then(function () {
          if (successMessage) toast(successMessage);
          return true;
        })
        .catch(function (err) {
          setNotice(tab, mapWriteError(err), err && err.code === 'write_result_unknown' ? 'warn' : 'error');
          return false;
        })
        .then(function (ok) {
          view.busy = false;
          return ok;
        });
    }

    /* ---------------------------- 模块 ---------------------------- */

    function modulesTab(target) {
      if (view.modules === undefined) {
        target.innerHTML = noticeHtml('modules') + skeletonHtml();
        if (!view.modulesError && !view.loading.modules) requestData('modules');
        return;
      }
      if (view.modulesError) {
        target.innerHTML = noticeHtml('modules') + errorHtml(view.modulesError, 'data-retry="modules"');
        target.querySelector('[data-retry="modules"]').addEventListener('click', function () { requestData('modules'); });
        return;
      }
      var modules = view.modules;
      var rows = modules.map(function (module, index) {
        return '<div class="admin-row module-row" data-row="' + escapeHtml(module.rowId) + '">' +
          '<span class="cell cell-name" data-label="' + escapeHtml(T('moduleName')) + '"><span class="module-list-name">' +
          '<span class="module-icon-preview" aria-hidden="true">' + window.__moduleIcon(module) + '</span>' +
          '<span class="truncate">' + escapeHtml(module.name || '—') + '</span></span></span>' +
          '<span class="cell cell-key" data-label="' + escapeHtml(T('moduleKey')) + '"><code>' + escapeHtml(module.key || '—') + '</code></span>' +
          '<span class="cell module-visibility" data-label="' + escapeHtml(T('moduleVisible')) + '"><label class="toggle">' +
          '<input type="checkbox" data-module-visible="' + escapeHtml(module.rowId) + '"' + (module.visible ? ' checked' : '') +
          ' aria-label="' + escapeHtml(T('moduleVisible')) + '">' +
          '<span class="toggle-track"></span></label><span class="tag">' +
          escapeHtml(module.visible ? T('moduleShown') : T('moduleHidden')) + '</span></span>' +
          '<span class="cell module-order" data-label="' + escapeHtml(T('moduleSort')) + '">' + escapeHtml(module.sortOrder == null ? '—' : module.sortOrder) + '</span>' +
          '<span class="cell" data-label="' + escapeHtml(T('moduleOpenMode')) + '">' + escapeHtml(modeLabel(module.openMode)) + '</span>' +
          '<span class="cell cell-url" data-label="' + escapeHtml(T('moduleExternalUrl')) + '">' +
          (module.externalUrl ? '<span class="truncate" title="' + escapeHtml(module.externalUrl) + '">' + escapeHtml(module.externalUrl) + '</span>' : '—') + '</span>' +
          '<span class="cell cell-actions" data-label="' + escapeHtml(T('moduleActions')) + '">' +
          '<button type="button" class="btn btn-secondary btn-small" aria-haspopup="dialog" data-module-edit="' + escapeHtml(module.rowId) + '">' + escapeHtml(T('edit')) + '</button>' +
          '<button type="button" class="btn btn-secondary btn-small" data-module-move="' + escapeHtml(module.rowId) + '" data-dir="up" aria-label="' + escapeHtml(T('moveUp')) + '"' + (index === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button type="button" class="btn btn-secondary btn-small" data-module-move="' + escapeHtml(module.rowId) + '" data-dir="down" aria-label="' + escapeHtml(T('moveDown')) + '"' + (index === modules.length - 1 ? ' disabled' : '') + '>↓</button>' +
          '</span></div>';
      }).join('');

      target.innerHTML =
        noticeHtml('modules') +
        (ctx.worksheetMode ? '<div class="module-admin-heading"><div><h3>' + escapeHtml(T('tabModules')) +
          '</h3><p>' + escapeHtml(T('moduleVisibilityHint')) + '</p></div>' : '') +
        '<div class="admin-toolbar">' +
        '<button type="button" class="btn btn-primary btn-small" aria-haspopup="dialog" data-act="create-open">' + escapeHtml(T('addModule')) + '</button>' +
        (modules.length === 0
          ? '<button type="button" class="btn btn-secondary btn-small" data-act="init-defaults">' + escapeHtml(T('initDefaults')) + '</button>'
          : '<button type="button" class="btn btn-ghost btn-small" data-act="refresh-modules">' + escapeHtml(T('refreshList')) + '</button>') +
        '</div>' +
        (ctx.worksheetMode ? '</div>' : '') +
        (modules.length === 0
          ? '<p class="hint">' + escapeHtml(T('modulesEmpty')) + '</p>'
          : '<div class="admin-list module-list"><div class="admin-row admin-head-row">' +
            ['moduleName', 'moduleKey', 'moduleVisible', 'moduleSort', 'moduleOpenMode', 'moduleExternalUrl', 'moduleActions']
              .map(function (key) { return '<span class="cell">' + escapeHtml(T(key)) + '</span>'; }).join('') +
            '</div>' + rows + '</div>');

      bindModules(target);
    }

    function iconLabel(name) {
      if (window.ModuleIcons.isCustom(name)) return T('iconCustom');
      return T(name ? 'icon-' + name : 'iconDefault');
    }

    function iconPicker(module) {
      if (!view.supportsModuleIcons) return '<p class="hint">' + escapeHtml(T('iconStorageUnavailable')) + '</p>';
      var key = module.key;
      var current = module.icon;
      var directUpload = ctx.worksheetMode && ctx.uploadModuleIcon && module.rowId;
      var custom = window.ModuleIcons.isCustom(current);
      var selected = custom || window.ModuleIcons.svg(current) ? current : '';
      return '<details class="module-icon-picker">' +
        '<summary><span class="module-icon-preview" aria-hidden="true">' + window.__moduleIcon(module) + '</span>' +
        '<span>' + escapeHtml(T('moduleIcon')) + '</span><span class="module-icon-choice-label" data-icon-label>' +
        escapeHtml(module.iconAttachmentUrl ? T('moduleIconAttachmentSelected') : iconLabel(selected)) + '</span></summary>' +
        '<div class="module-icon-tools"><input type="text" data-icon-search aria-label="' + escapeHtml(T('iconSearch')) +
        '" placeholder="' + escapeHtml(T('iconSearch')) + '">' + (ctx.worksheetMode ?
        (directUpload ? '<button type="button" class="btn btn-secondary btn-small" data-pick-icon-attachment>' +
          escapeHtml(T('manageIconAttachment')) + '</button>' +
          '<input type="file" data-icon-attachment-file accept=".ico,.png,.jpg,.jpeg,.webp" hidden>' : '') +
        '</div>' +
        (directUpload ? '<div class="module-icon-upload-hint" data-icon-attachment-pending hidden>' +
          '<span data-icon-attachment-name></span> <button type="button" class="btn btn-primary btn-small" data-confirm-icon-attachment>' +
          escapeHtml(T('confirmIconUpload')) + '</button></div>' : '') +
        (ctx.openModuleAttachments && module.rowId ? '<button type="button" class="btn btn-ghost btn-small" data-manage-icon-attachment>' +
          escapeHtml(T(directUpload ? 'editIconAttachmentRecord' : 'manageIconAttachment')) + '</button>' : '') +
        (!module.rowId ? '<p class="module-icon-upload-hint">' +
          escapeHtml(T('moduleIconAttachmentCreateHint')) + '</p>' : '') :
        '<button type="button" class="btn btn-secondary btn-small" data-upload-icon>' + escapeHtml(T('iconUpload')) + '</button>' +
        '<input type="file" data-icon-file accept="image/png,image/jpeg,image/webp,.ico,image/x-icon,image/vnd.microsoft.icon" hidden></div>' +
        '<p class="module-icon-upload-hint">' + escapeHtml(T('iconUploadHint')) + '</p>' +
        '<p class="module-icon-upload-status" data-icon-status role="status" hidden></p>') +
        '<fieldset class="module-icon-options" aria-label="' + escapeHtml(T('moduleIcon')) + '">' +
        '<label class="module-icon-option" data-icon-option="custom"' + (custom ? '' : ' hidden') +
        '><input type="radio" name="icon" value="' + (custom ? escapeHtml(current) : '') + '"' + (custom ? ' checked' : '') +
        '><span class="module-icon-preview" aria-hidden="true">' + (custom ? window.__moduleIcon({ icon: current }) : '') +
        '</span><span>' + escapeHtml(T('iconCustom')) + '</span></label>' +
        [''].concat(window.ModuleIcons.keys).map(function (name) {
          return '<label class="module-icon-option" data-icon-option="' + escapeHtml(name) + '"><input type="radio" name="icon" value="' + escapeHtml(name) + '"' +
            (selected === name ? ' checked' : '') + '><span class="module-icon-preview" aria-hidden="true">' +
            window.__moduleIcon({ key: key, icon: name }) + '</span><span>' + escapeHtml(iconLabel(name)) + '</span></label>';
        }).join('') + '</fieldset><p class="module-icon-upload-hint" data-icon-empty hidden>' + escapeHtml(T('iconNoResults')) + '</p></details>';
    }

    async function makeIconThumbnail(file, isIco) {
      var bitmap;
      var url;
      try {
        if (isIco) {
          var signature = new Uint8Array(await file.slice(0, 4).arrayBuffer());
          if (signature.length !== 4 || signature[0] !== 0 || signature[1] !== 0 || signature[2] !== 1 || signature[3] !== 0) {
            throw new Error('invalid_ico');
          }
          url = URL.createObjectURL(file.slice(0, file.size, 'image/x-icon'));
          bitmap = new Image();
          bitmap.src = url;
          await bitmap.decode();
        } else {
          bitmap = await createImageBitmap(file);
        }
        if (!bitmap.width || !bitmap.height || Math.max(bitmap.width, bitmap.height) > 4096) throw new Error('image_size');
        var canvas = document.createElement('canvas');
        function renderPng(size) {
          canvas.width = canvas.height = size;
          var scale = size / Math.max(bitmap.width, bitmap.height);
          var width = Math.max(1, Math.round(bitmap.width * scale));
          var height = Math.max(1, Math.round(bitmap.height * scale));
          canvas.getContext('2d').drawImage(bitmap, Math.floor((size - width) / 2), Math.floor((size - height) / 2), width, height);
          return canvas.toDataURL('image/png');
        }
        var icon = renderPng(64);
        if (icon.length > window.ModuleIcons.hapTextLimit) icon = renderPng(48);
        if (!window.ModuleIcons.isCustom(icon)) throw new Error('invalid_thumbnail');
        return icon;
      } finally {
        if (url) URL.revokeObjectURL(url);
        if (bitmap && !isIco) bitmap.close();
      }
    }

    function confirmModuleVisibility(name, visible) {
      if (root.querySelector('.module-visibility-dialog[open]')) return Promise.resolve(false);
      var dialog = document.createElement('dialog');
      dialog.className = 'module-dialog module-visibility-dialog';
      dialog.setAttribute('aria-labelledby', 'moduleVisibilityTitle');
      dialog.setAttribute('aria-describedby', 'moduleVisibilityDescription');
      var action = T(visible ? 'confirmShowModule' : 'confirmHideModule');
      dialog.innerHTML =
        '<form method="dialog" class="module-dialog-form">' +
        '<header class="module-dialog-header"><h3 id="moduleVisibilityTitle">' + escapeHtml(action) + '</h3></header>' +
        '<div class="module-dialog-body"><p id="moduleVisibilityDescription"><strong>' + escapeHtml(name) + '</strong><br>' +
        escapeHtml(T(visible ? 'confirmShowModuleHint' : 'confirmHideModuleHint')) + '</p></div>' +
        '<footer class="module-form-footer"><div class="btn-row"><button type="submit" class="btn btn-ghost" value="cancel" autofocus>' +
        escapeHtml(T('cancel')) + '</button><button type="submit" class="btn btn-primary" value="confirm">' +
        escapeHtml(action) + '</button></div></footer></form>';
      root.appendChild(dialog);
      return new Promise(function (resolve) {
        dialog.addEventListener('close', function () {
          dialog.remove();
          resolve(dialog.returnValue === 'confirm');
        }, { once: true });
        dialog.showModal();
      });
    }

    function openModuleDialog(trigger, module) {
      if (view.busy || root.querySelector('.module-dialog')) return;
      var editing = Boolean(module);
      var current = module || {};
      var nextSort = view.modules.reduce(function (max, item) { return Math.max(max, item.sortOrder || 0); }, 0) + 1;
      var dialog = document.createElement('dialog');
      dialog.className = 'module-dialog';
      dialog.setAttribute('aria-labelledby', 'moduleDialogTitle');
      var required = '<span class="module-required" aria-hidden="true">' + escapeHtml(T('formRequired')) + '</span>';
      var descriptionLimit = view.moduleDescriptionLimit;
      dialog.innerHTML = '<form class="module-dialog-form" autocomplete="off" novalidate>' +
        '<header class="module-dialog-header"><h3 id="moduleDialogTitle">' + escapeHtml(T(editing ? 'editModule' : 'addModule')) + '</h3>' +
        '<button type="button" class="btn btn-ghost btn-small module-dialog-close" data-close aria-label="' + escapeHtml(T('close')) + '">&times;</button></header>' +
        '<div class="module-dialog-body"><div class="module-form-grid">' +
        '<div class="field"><label class="field-label" for="nmName">' + escapeHtml(T('moduleName')) + required + '</label>' +
        '<input type="text" id="nmName" name="name" maxlength="200" value="' + escapeHtml(current.name || '') + '" aria-describedby="nmNameError" required autofocus>' +
        '<p class="module-field-error" id="nmNameError" role="status"></p></div>' +
        '<div class="field"><label class="field-label" for="nmMode">' + escapeHtml(T('moduleOpenMode')) + required + '</label>' +
        '<select id="nmMode" name="openMode" required>' + MODE_OPTIONS.map(function (item) {
          return '<option value="' + item.value + '"' + ((current.openMode || 'iframe') === item.value ? ' selected' : '') + '>' +
            escapeHtml(T(item.label)) + '</option>';
        }).join('') + '</select></div>' +
        '<div class="field"><label class="field-label" for="nmSort">' + escapeHtml(T('moduleSort')) + '</label>' +
        '<input type="number" id="nmSort" name="sortOrder" min="0" max="1000000" step="1" placeholder="' +
        escapeHtml(editing ? '' : T('moduleSortAuto', { next: nextSort })) + '" aria-describedby="nmSortHint nmSortError" value="' +
        escapeHtml(current.sortOrder ?? '') + '">' +
        '<p class="module-field-hint" id="nmSortHint">' + escapeHtml(T(editing ? 'moduleSortKeep' : 'moduleSortHint')) + '</p>' +
        '<p class="module-field-error" id="nmSortError" role="status"></p></div>' +
        '<div class="field module-url-field"><label class="field-label" for="nmUrl">' + escapeHtml(T('moduleExternalUrl')) + required + '</label>' +
        '<input type="text" id="nmUrl" name="externalUrl" inputmode="url" placeholder="https://&hellip;" maxlength="2000" aria-describedby="nmUrlHint nmUrlError" value="' +
        escapeHtml(current.externalUrl || '') + '"><p class="module-field-hint" id="nmUrlHint"></p>' +
        '<p class="module-field-error" id="nmUrlError" role="status"></p></div>' +
        '<div class="field"><label class="field-label" for="nmKey">' + escapeHtml(T('moduleKey')) + '</label>' +
        '<input type="text" id="nmKey" name="key" maxlength="100" value="' + escapeHtml(current.key || '') + '"' +
        (editing ? ' readonly' : ' aria-describedby="nmKeyHint"') + '>' +
        (editing ? '' : '<p class="module-field-hint" id="nmKeyHint">' + escapeHtml(T('moduleKeyHint')) + '</p>') +
        '</div>' + (descriptionLimit ?
          '<div class="field module-description-field"><label class="field-label" for="nmDescription">' + escapeHtml(T('moduleDescription')) + '</label>' +
          '<input type="text" id="nmDescription" name="description" maxlength="' + descriptionLimit +
          '" aria-describedby="nmDescriptionHint nmDescriptionError" value="' + escapeHtml(current.description || '') + '">' +
          '<div class="module-description-help"><p class="module-field-hint" id="nmDescriptionHint">' +
          escapeHtml(T('moduleDescriptionHint', { max: descriptionLimit })) + '</p>' +
          '<span class="module-description-count" id="nmDescriptionCount" aria-hidden="true"></span></div>' +
          '<p class="module-field-error" id="nmDescriptionError" role="status"></p></div>' : '') +
        (view.supportsModuleDocumentation ?
          '<div class="field module-documentation-field"><label class="field-label" for="nmDocumentationUrl">' + escapeHtml(T('moduleDocumentationUrl')) + '</label>' +
          '<input type="text" id="nmDocumentationUrl" name="documentationUrl" inputmode="url" placeholder="https://&hellip;" maxlength="2000" aria-describedby="nmDocumentationUrlHint nmDocumentationUrlError" value="' +
          escapeHtml(current.documentationUrl || '') + '">' +
          '<p class="module-field-hint" id="nmDocumentationUrlHint">' + escapeHtml(T('moduleDocumentationHint')) + '</p>' +
          '<p class="module-field-error" id="nmDocumentationUrlError" role="status"></p></div>' : '') +
        '</div>' + iconPicker(current) +
        '<p class="admin-notice" data-module-error role="alert" hidden></p></div>' +
        '<footer class="module-form-footer">' +
        '<label class="check"><input type="checkbox" name="visible"' +
        (current.visible !== false ? ' checked' : '') + '> <span>' + escapeHtml(T('moduleShowInNav')) + '</span></label>' +
        '<div class="btn-row"><button type="button" class="btn btn-ghost" data-close>' + escapeHtml(T('cancel')) + '</button>' +
        '<button type="submit" class="btn btn-primary">' + escapeHtml(T('save')) + '</button></div></footer></form>';

      var form = dialog.querySelector('form');
      var submit = form.querySelector('[type="submit"]');
      var error = form.querySelector('[data-module-error]');
      var visibleControl = form.elements.namedItem('visible');
      var nameControl = form.elements.namedItem('name');
      var modeControl = form.elements.namedItem('openMode');
      var sortControl = form.elements.namedItem('sortOrder');
      var urlControl = form.elements.namedItem('externalUrl');
      var documentationControl = form.elements.namedItem('documentationUrl');
      var descriptionControl = form.elements.namedItem('description');
      var descriptionCount = form.querySelector('#nmDescriptionCount');
      var keyControl = form.elements.namedItem('key');
      var descriptionLimitHit = false;
      var checkedFields = new Set();
      var validatedFields = [nameControl, sortControl, urlControl];
      if (documentationControl) validatedFields.push(documentationControl);
      if (descriptionControl) validatedFields.push(descriptionControl);
      var urlHint = form.querySelector('#nmUrlHint');
      var urlRequired = form.querySelector('label[for="nmUrl"] .module-required');

      function fieldError(input, message, notice) {
        form.querySelector('#' + input.id + 'Error').textContent = message || notice;
        if (message) input.setAttribute('aria-invalid', 'true');
        else input.removeAttribute('aria-invalid');
      }

      function validateField(input) {
        checkedFields.add(input);
        var value = input.value.trim();
        var message = '';
        var notice = '';
        if (input === nameControl && !value) message = T('invalidModuleName');
        if (input === sortControl && !input.validity.valid) message = T('invalidModuleSort');
        if (input === urlControl) {
          if (!value && input.required) message = T('moduleUrlRequired');
          else if (value && (!/^https?:\/\//i.test(value) || !URL.canParse(value))) message = T('invalidExternalUrl');
        }
        if (input === documentationControl && value && !ctx.normalizeDocumentationUrl(value)) {
          message = T('moduleUrlFormat');
        }
        if (input === descriptionControl) {
          var length = input.value.length;
          descriptionCount.textContent = length + ' / ' + descriptionLimit;
          input.toggleAttribute('data-limit-hit', descriptionLimitHit);
          if (length > descriptionLimit) message = T('moduleDescriptionTooLong', { max: descriptionLimit });
          else if (descriptionLimitHit) notice = T('moduleDescriptionAtLimit', { max: descriptionLimit });
        }
        fieldError(input, message, notice);
        return !message;
      }

      function descriptionBaseLength() {
        return descriptionControl.value.length - (descriptionControl.selectionEnd - descriptionControl.selectionStart);
      }

      function checkDescriptionInsertion(text, baseLength = descriptionBaseLength()) {
        descriptionLimitHit = baseLength + text.replace(/[\r\n]/g, '').length > descriptionLimit;
        validateField(descriptionControl);
      }

      function syncUrlRequirement() {
        urlControl.required = modeControl.value !== 'iframe' || !ctx.isBuiltin(keyControl.value.trim());
        urlRequired.hidden = !urlControl.required;
        urlHint.textContent = T(urlControl.required ? 'moduleUrlFormat' : 'moduleUrlBuiltinHint');
        if (checkedFields.has(urlControl)) validateField(urlControl);
      }

      validatedFields.forEach(function (input) {
        input.addEventListener('blur', function () { validateField(input); });
        input.addEventListener('input', function (event) {
          if (checkedFields.has(input) && (input !== descriptionControl || !event.isComposing)) validateField(input);
        });
      });
      if (descriptionControl) {
        var compositionBase = 0;
        descriptionControl.addEventListener('beforeinput', function (event) {
          if (event.isComposing) return;
          if (!event.inputType.startsWith('insert')) {
            descriptionLimitHit = false;
            return;
          }
          var text = event.data ?? event.dataTransfer?.getData('text/plain');
          if (typeof text === 'string') checkDescriptionInsertion(text);
        });
        descriptionControl.addEventListener('paste', function (event) {
          var text = event.clipboardData?.getData('text/plain');
          if (text) checkDescriptionInsertion(text);
        });
        descriptionControl.addEventListener('compositionstart', function () {
          compositionBase = descriptionBaseLength();
        });
        descriptionControl.addEventListener('compositionend', function (event) {
          if (event.data) checkDescriptionInsertion(event.data, compositionBase);
          else validateField(descriptionControl);
        });
        validateField(descriptionControl);
      }
      modeControl.addEventListener('change', syncUrlRequirement);
      keyControl.addEventListener('input', syncUrlRequirement);
      syncUrlRequirement();
      var closeButtons = dialog.querySelectorAll('[data-close]');
      closeButtons.forEach(function (button) { button.addEventListener('click', function () { dialog.close(); }); });
      dialog.addEventListener('cancel', function (event) { if (view.busy) event.preventDefault(); });
      dialog.addEventListener('close', function () {
        dialog.remove();
        if (trigger.isConnected && dialog.returnValue !== 'saved') trigger.focus({ preventScroll: true });
      }, { once: true });

      var picker = form.querySelector('.module-icon-picker');
      var processingIcon = false;
      var iconChanged = false;
      if (picker) {
        var search = picker.querySelector('[data-icon-search]');
        var fileInput = picker.querySelector('[data-icon-file]');
        var uploadButton = picker.querySelector('[data-upload-icon]');
        var attachmentButton = picker.querySelector('[data-manage-icon-attachment]');
        var chooseAttachment = picker.querySelector('[data-pick-icon-attachment]');
        var attachmentInput = picker.querySelector('[data-icon-attachment-file]');
        var attachmentPending = picker.querySelector('[data-icon-attachment-pending]');
        var confirmAttachment = picker.querySelector('[data-confirm-icon-attachment]');
        var pendingFile;
        var uploadStatus = picker.querySelector('[data-icon-status]');
        var customOption = picker.querySelector('[data-icon-option="custom"]');
        var customRadio = customOption.querySelector('input');
        function filterIcons() {
          var term = search.value.trim().toLowerCase();
          var matches = false;
          picker.querySelectorAll('[data-icon-option]').forEach(function (option) {
            var name = option.dataset.iconOption;
            option.hidden = (name === 'custom' && !customRadio.value) ||
              !(name + ' ' + option.textContent).toLowerCase().includes(term);
            if (!option.hidden) matches = true;
          });
          picker.querySelector('[data-icon-empty]').hidden = matches;
        }
        search.addEventListener('input', filterIcons);
        search.addEventListener('keydown', function (event) { if (event.key === 'Enter') event.preventDefault(); });
        async function refreshIconAttachment() {
          var data = await api().get('/api/site/modules');
          var refreshed = data.modules.find(function (item) { return item.rowId === current.rowId; });
          if (refreshed && dialog.open) {
            current.iconAttachmentUrl = refreshed.iconAttachmentUrl;
            updateIconPreview();
          }
          requestData('modules');
          ctx.refreshModules();
        }
        chooseAttachment?.addEventListener('click', function () { attachmentInput.click(); });
        attachmentInput?.addEventListener('change', function () {
          var file = attachmentInput.files[0];
          attachmentInput.value = '';
          if (!file) return;
          pendingFile = null;
          attachmentPending.hidden = true;
          if (!/\.(ico|png|jpe?g|webp)$/i.test(file.name)) return showError(T('iconUploadFormat'));
          if (!file.size || file.size > 2 * 1024 * 1024) return showError(T('iconUploadSize'));
          error.hidden = true;
          pendingFile = file;
          attachmentPending.querySelector('[data-icon-attachment-name]').textContent = file.name;
          attachmentPending.hidden = false;
        });
        confirmAttachment?.addEventListener('click', async function () {
          if (!pendingFile || processingIcon || view.busy) return;
          processingIcon = true;
          error.hidden = true;
          confirmAttachment.disabled = chooseAttachment.disabled = submit.disabled = true;
          if (attachmentButton) attachmentButton.disabled = true;
          try {
            await ctx.uploadModuleIcon(current.rowId, pendingFile);
            pendingFile = null;
            attachmentPending.hidden = true;
            await refreshIconAttachment();
            toast(T('moduleSaved'));
          } catch (err) {
            var reason = {
              attachment_ticket_invalid: 'iconAttachmentTicketFailed',
              attachment_upload_network: 'iconAttachmentNetworkFailed',
              worksheet_write_failed: 'iconAttachmentWriteFailed'
            }[err.message] || 'iconAttachmentUploadFailed';
            var status = /^attachment_upload_failed:(\d{3})$/.exec(err.message);
            if (dialog.open) showError(T(reason) + (status ? ' (' + status[1] + ')' : ''));
          } finally {
            processingIcon = false;
            confirmAttachment.disabled = chooseAttachment.disabled = submit.disabled = false;
            if (attachmentButton) attachmentButton.disabled = false;
          }
        });
        attachmentButton?.addEventListener('click', async function () {
          if (view.busy || attachmentButton.disabled) return;
          attachmentButton.disabled = true;
          try {
            var result = await ctx.openModuleAttachments(current.rowId);
            if (result?.action === 'delete' && dialog.open) dialog.close();
            await refreshIconAttachment();
          } catch (err) {
            if (dialog.open) showError(err.message || T('unknownError'));
          } finally {
            attachmentButton.disabled = false;
          }
        });
        uploadButton?.addEventListener('click', function () { if (!view.busy) fileInput.click(); });
        function setUploadStatus(key, failed) {
          if (!uploadStatus) return;
          uploadStatus.hidden = !key;
          uploadStatus.textContent = key ? T(key) : '';
          uploadStatus.classList.toggle('is-error', Boolean(failed));
        }
        fileInput?.addEventListener('change', async function () {
          var file = fileInput.files[0];
          fileInput.value = '';
          if (!file || processingIcon || view.busy) return;
          if (file.size > 2 * 1024 * 1024) return setUploadStatus('iconUploadSize', true);
          var isIco = /\.ico$/i.test(file.name) || ['image/x-icon', 'image/vnd.microsoft.icon', 'image/ico'].includes(file.type);
          if (!isIco && !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return setUploadStatus('iconUploadFormat', true);
          processingIcon = true;
          submit.disabled = uploadButton.disabled = true;
          setUploadStatus('iconUploading');
          try {
            var thumbnail = await makeIconThumbnail(file, isIco);
            if (!dialog.open) return;
            customRadio.value = thumbnail;
            customRadio.checked = true;
            customOption.querySelector('.module-icon-preview').innerHTML = window.__moduleIcon({ icon: thumbnail });
            search.value = '';
            filterIcons();
            customRadio.dispatchEvent(new Event('change', { bubbles: true }));
            setUploadStatus();
          } catch (err) {
            if (dialog.open) setUploadStatus(err.message === 'image_size' ? 'iconUploadDimensions' : 'iconUploadFailed', true);
          } finally {
            processingIcon = false;
            submit.disabled = uploadButton.disabled = false;
          }
        });
        function updateIconPreview() {
          var icon = picker.querySelector('input[name="icon"]:checked')?.value || '';
          picker.querySelector('summary .module-icon-preview').innerHTML = window.__moduleIcon({ ...current, icon: icon });
          picker.querySelector('[data-icon-label]').textContent = current.iconAttachmentUrl ? T('moduleIconAttachmentSelected') : iconLabel(icon);
        }
        picker.addEventListener('change', function (event) {
          if (event.target.name !== 'icon') return;
          iconChanged = true;
          updateIconPreview();
          if (!processingIcon) setUploadStatus();
        });
      }

      function showError(message, warning) {
        error.className = 'admin-notice admin-notice-' + (warning ? 'warn' : 'error');
        error.textContent = message;
        error.hidden = false;
      }

      form.addEventListener('submit', async function (event) {
        event.preventDefault();
        if (view.busy || processingIcon) return;
        var invalid = validatedFields.filter(function (input) { return !validateField(input); });
        if (invalid.length) {
          invalid[0].focus();
          return;
        }
        var data = new FormData(form);
        var payload = {
          name: String(data.get('name') || '').trim(),
          openMode: data.get('openMode'),
          externalUrl: String(data.get('externalUrl') || '').trim()
        };
        if (documentationControl) {
          var documentationUrl = ctx.normalizeDocumentationUrl(data.get('documentationUrl'));
          if (documentationUrl !== (current.documentationUrl || '')) payload.documentationUrl = documentationUrl;
        }
        if (descriptionControl) {
          var description = descriptionControl.value.trim();
          if (description !== (current.description || '')) payload.description = description;
        }
        if (editing) {
          payload.rowId = module.rowId;
        } else {
          var key = String(data.get('key') || '').trim();
          if (key) payload.key = key;
        }
        if (!editing || visibleControl.checked !== current.visible) payload.visible = visibleControl.checked;
        if (editing && Object.hasOwn(payload, 'visible')) {
          if (!await confirmModuleVisibility(payload.name, payload.visible) || !dialog.open || !root.isConnected) return;
        }
        var sort = data.get('sortOrder');
        if (sort !== '') payload.sortOrder = Number(sort);
        var icon = data.get('icon');
        if (iconChanged && icon !== null && icon !== (current.icon || '')) payload.icon = icon;
        error.hidden = true;
        view.busy = true;
        submit.disabled = true;
        submit.textContent = T('saving');
        closeButtons.forEach(function (button) { button.disabled = true; });
        try {
          await api().post('/api/site/modules/' + (editing ? 'update' : 'create'), payload);
          dialog.close('saved');
          toast(T(editing ? 'moduleSaved' : 'moduleCreated'));
          requestData('modules');
          ctx.refreshModules();
        } catch (err) {
          if (err.status === 401) {
            dialog.close();
            ctx.onSessionExpired();
          } else if (dialog.open) {
            showError(mapWriteError(err), err.code === 'write_result_unknown');
          }
        } finally {
          view.busy = false;
          submit.disabled = false;
          submit.textContent = T('save');
          closeButtons.forEach(function (button) { button.disabled = false; });
        }
      });

      root.appendChild(dialog);
      dialog.showModal();
    }

    function bindModules(target) {
      var createBtn = target.querySelector('[data-act="create-open"]');
      if (createBtn) createBtn.addEventListener('click', function () { openModuleDialog(createBtn); });
      var initBtn = target.querySelector('[data-act="init-defaults"]');
      if (initBtn) {
        initBtn.addEventListener('click', function () {
          initBtn.disabled = true;
          runWrite('modules', function () { return api().post('/api/site/modules/init', {}); }, T('initDefaultsDone')).then(function (ok) {
            initBtn.disabled = false;
            if (ok) { requestData('modules'); ctx.refreshModules(); }
            else modulesTab(target);
          });
        });
      }
      var refreshBtn = target.querySelector('[data-act="refresh-modules"]');
      if (refreshBtn) refreshBtn.addEventListener('click', function () { requestData('modules'); });

      target.querySelectorAll('[data-module-edit]').forEach(function (button) {
        button.addEventListener('click', function () {
          var rowId = button.getAttribute('data-module-edit');
          var module = (view.modules || []).filter(function (item) { return item.rowId === rowId; })[0];
          if (module) openModuleDialog(button, module);
        });
      });
      target.querySelectorAll('[data-module-visible]').forEach(function (input) {
        input.addEventListener('change', async function () {
          var rowId = input.getAttribute('data-module-visible');
          var module = (view.modules || []).filter(function (item) { return item.rowId === rowId; })[0];
          if (!module) return;
          var next = input.checked;
          input.checked = module.visible;
          if (view.busy || next === module.visible) return;
          if (!next && (view.modules || []).filter(function (item) { return item.rowId !== rowId && item.visible; }).length === 0) {
            input.checked = true;
            setNotice('modules', T('lastVisibleBlocked'));
            modulesTab(target);
            return;
          }
          if (!await confirmModuleVisibility(module.name, next) || !input.isConnected) return;
          input.disabled = true;
          runWrite('modules', function () {
            return api().post('/api/site/modules/update', { rowId: rowId, visible: next });
          }, T('moduleSaved')).then(function (ok) {
            if (ok) { requestData('modules'); ctx.refreshModules(); }
            else { input.checked = !next; input.disabled = false; modulesTab(target); }
          });
        });
      });
      target.querySelectorAll('[data-module-move]').forEach(function (button) {
        button.addEventListener('click', function () {
          var rowId = button.getAttribute('data-module-move');
          var direction = button.getAttribute('data-dir');
          button.disabled = true;
          runWrite('modules', function () {
            return api().post('/api/site/modules/reorder', { rowId: rowId, direction: direction });
          }, T('moduleOrderSaved')).then(function (ok) {
            if (ok) { requestData('modules'); ctx.refreshModules(); }
            else { button.disabled = false; modulesTab(target); }
          });
        });
      });
    }

    /* ---------------------------- 账号 ---------------------------- */

    function accountsTab(target) {
      if (view.accounts === undefined) {
        target.innerHTML = noticeHtml('accounts') + skeletonHtml();
        if (!view.accountsError && !view.loading.accounts) requestData('accounts');
        return;
      }
      if (view.accountsError) {
        target.innerHTML = noticeHtml('accounts') + errorHtml(view.accountsError, 'data-retry="accounts"');
        target.querySelector('[data-retry="accounts"]').addEventListener('click', function () { requestData('accounts'); });
        return;
      }
      var rows = view.accounts.map(function (account) {
        return '<div class="admin-row account-row" data-account="' + escapeHtml(account.rowId) + '">' +
          '<span class="cell cell-name" data-label="' + escapeHtml(T('accountLabel')) + '">' + escapeHtml(account.account) + '</span>' +
          '<span class="cell" data-label="' + escapeHtml(T('accountEnabled')) + '"><span class="pill ' + (account.enabled ? 'pill-ok' : 'pill-muted') + '">' +
          escapeHtml(account.enabled ? T('accountEnabled') : T('accountDisabled')) + '</span></span>' +
          '<span class="cell" data-label="' + escapeHtml(T('accountAdmin')) + '"><span class="pill ' + (account.isAdmin ? 'pill-accent' : '') + '">' +
          escapeHtml(account.isProtected ? T('initialAdmin') : account.isAdmin ? T('accountAdmin') : T('accountMember')) + '</span></span>' +
          '<span class="cell" data-label="' + escapeHtml(T('accountMustChange')) + '">' + escapeHtml(account.mustChangePassword ? T('accountMustChange') : '—') + '</span>' +
          '<span class="cell cell-actions">' +
          (account.isProtected ? '' :
          '<button type="button" class="btn btn-ghost btn-small" data-account-toggle="' + escapeHtml(account.rowId) + '">' +
          escapeHtml(account.enabled ? T('disableAccount') : T('enableAccount')) + '</button>' +
          '<button type="button" class="btn btn-ghost btn-small" data-account-admin="' + escapeHtml(account.rowId) + '">' +
          escapeHtml(account.isAdmin ? T('revokeAdmin') : T('makeAdmin')) + '</button>') +
          '<button type="button" class="btn btn-ghost btn-small" data-account-reset="' + escapeHtml(account.rowId) + '">' + escapeHtml(T('resetPassword')) + '</button>' +
          '</span></div>';
      }).join('');

      target.innerHTML =
        noticeHtml('accounts') +
        '<div class="admin-toolbar">' +
        '<button type="button" class="btn btn-primary btn-small" data-act="account-create-open">' + escapeHtml(T('accountNew')) + '</button>' +
        '<button type="button" class="btn btn-ghost btn-small" data-act="refresh-accounts">' + escapeHtml(T('refreshList')) + '</button>' +
        '</div>' +
        (view.accounts.length === 0
          ? '<p class="hint">' + escapeHtml(T('accountsEmpty')) + '</p>'
          : '<div class="admin-list account-list"><div class="admin-row admin-head-row">' +
            ['accountLabel', 'accountEnabled', 'accountAdmin', 'accountMustChange', 'moduleActions']
              .map(function (key) { return '<span class="cell">' + escapeHtml(T(key)) + '</span>'; }).join('') +
            '</div>' + rows + '</div>');

      bindAccounts(target);
    }

    function openAccountDialog(trigger) {
      if (view.busy || root.querySelector('.module-dialog[open]')) return;
      var dialog = document.createElement('dialog');
      dialog.className = 'module-dialog account-create-dialog';
      dialog.setAttribute('aria-labelledby', 'accountCreateTitle');
      var required = '<span class="module-required" aria-hidden="true">' + escapeHtml(T('formRequired')) + '</span>';
      dialog.innerHTML = '<form class="module-dialog-form">' +
        '<header class="module-dialog-header"><h3 id="accountCreateTitle">' + escapeHtml(T('accountNew')) + '</h3>' +
        '<button type="button" class="btn btn-ghost btn-small module-dialog-close" data-close aria-label="' + escapeHtml(T('close')) + '">&times;</button></header>' +
        '<div class="module-dialog-body">' +
        '<div class="field"><label class="field-label" for="acctName">' + escapeHtml(T('accountLabel')) + required + '</label>' +
        '<input type="text" id="acctName" name="account" maxlength="64" pattern=".*\\S.*" autocomplete="off" required autofocus></div>' +
        '<div class="field"><label class="field-label" for="acctPassword">' + escapeHtml(T('passwordLabel')) + required + '</label>' +
        '<input type="password" id="acctPassword" name="password" autocomplete="new-password" required></div>' +
        '<label class="check"><input type="checkbox" name="isAdmin"><span>' + escapeHtml(T('isAdminLabel')) + '</span></label>' +
        '<p class="field-msg" data-module-error role="alert"></p></div>' +
        '<footer class="module-form-footer"><div class="btn-row"><button type="button" class="btn btn-ghost" data-close>' + escapeHtml(T('cancel')) + '</button>' +
        '<button type="submit" class="btn btn-primary">' + escapeHtml(T('save')) + '</button></div></footer></form>';

      var form = dialog.querySelector('form');
      var submit = form.querySelector('[type="submit"]');
      var closeButtons = dialog.querySelectorAll('[data-close]');
      var error = dialog.querySelector('[role="alert"]');
      closeButtons.forEach(function (button) { button.addEventListener('click', function () { dialog.close(); }); });
      dialog.addEventListener('cancel', function (event) { if (submit.disabled) event.preventDefault(); });
      dialog.addEventListener('close', function () {
        dialog.remove();
        if (trigger.isConnected) trigger.focus();
      }, { once: true });

      form.addEventListener('submit', async function (event) {
        event.preventDefault();
        if (view.busy) return;
        var data = new FormData(form);
        error.textContent = '';
        view.busy = true;
        submit.disabled = true;
        submit.textContent = T('saving');
        closeButtons.forEach(function (button) { button.disabled = true; });
        try {
          await api().post('/api/auth/admin/accounts', {
            account: String(data.get('account') || '').trim(),
            password: String(data.get('password') || ''),
            isAdmin: data.has('isAdmin')
          });
          dialog.close();
          toast(T('accountCreated'));
          requestData('accounts');
        } catch (err) {
          if (err.status === 401) {
            dialog.close();
            ctx.onSessionExpired();
          } else {
            error.textContent = mapWriteError(err);
          }
        } finally {
          view.busy = false;
          submit.disabled = false;
          submit.textContent = T('save');
          closeButtons.forEach(function (button) { button.disabled = false; });
        }
      });

      root.appendChild(dialog);
      dialog.showModal();
    }

    function bindAccounts(target) {
      var openBtn = target.querySelector('[data-act="account-create-open"]');
      if (openBtn) openBtn.addEventListener('click', function () { openAccountDialog(openBtn); });
      var refreshBtn = target.querySelector('[data-act="refresh-accounts"]');
      if (refreshBtn) refreshBtn.addEventListener('click', function () { requestData('accounts'); });

      target.querySelectorAll('[data-account-toggle]').forEach(function (button) {
        button.addEventListener('click', function () {
          var rowId = button.getAttribute('data-account-toggle');
          var account = (view.accounts || []).filter(function (item) { return item.rowId === rowId; })[0];
          if (!account) return;
          button.disabled = true;
          runWrite('accounts', function () {
            return api().post('/api/auth/admin/accounts/update', { rowId: rowId, enabled: !account.enabled });
          }, T('accountUpdated')).then(function (ok) {
            if (ok) { requestData('accounts'); ctx.refreshSession(); }
            else { button.disabled = false; accountsTab(target); }
          });
        });
      });
      target.querySelectorAll('[data-account-admin]').forEach(function (button) {
        button.addEventListener('click', function () {
          var rowId = button.getAttribute('data-account-admin');
          var account = (view.accounts || []).filter(function (item) { return item.rowId === rowId; })[0];
          if (!account) return;
          button.disabled = true;
          runWrite('accounts', function () {
            return api().post('/api/auth/admin/accounts/update', { rowId: rowId, isAdmin: !account.isAdmin });
          }, T('accountUpdated')).then(function (ok) {
            if (ok) { requestData('accounts'); ctx.refreshSession(); }
            else { button.disabled = false; accountsTab(target); }
          });
        });
      });
      target.querySelectorAll('[data-account-reset]').forEach(function (button) {
        button.addEventListener('click', function () {
          var rowId = button.getAttribute('data-account-reset');
          var account = (view.accounts || []).filter(function (item) { return item.rowId === rowId; })[0];
          if (account) openResetModal(account, target);
        });
      });

    }

    function openResetModal(account, target) {
      var overlay = document.createElement('div');
      overlay.className = 'admin-modal-overlay';
      overlay.innerHTML =
        '<form class="admin-modal" novalidate>' +
        '<h3>' + escapeHtml(T('resetPassword')) + '</h3>' +
        '<p class="hint">' + escapeHtml(T('resetPasswordFor')) + '<strong>' + escapeHtml(account.account) + '</strong></p>' +
        '<div class="field"><label class="field-label" for="resetNew">' + escapeHtml(T('newPasswordHint')) + '</label><input type="password" id="resetNew" autocomplete="new-password" required></div>' +
        '<div class="field"><label class="field-label" for="resetConfirm">' + escapeHtml(T('confirmNewPassword')) + '</label><input type="password" id="resetConfirm" autocomplete="new-password" required></div>' +
        '<p class="field-msg" data-reset-error></p>' +
        '<div class="btn-row"><button type="button" class="btn btn-ghost btn-small" data-act="close">' + escapeHtml(T('cancel')) + '</button>' +
        '<button type="submit" class="btn btn-primary btn-small">' + escapeHtml(T('save')) + '</button></div>' +
        '</form>';
      var close = function () { overlay.remove(); };
      overlay.addEventListener('click', function (event) {
        if (event.target === overlay || (event.target && event.target.getAttribute('data-act') === 'close')) close();
      });
      var form = overlay.querySelector('form');
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        var newPassword = overlay.querySelector('#resetNew').value;
        var confirmPassword = overlay.querySelector('#resetConfirm').value;
        var error = overlay.querySelector('[data-reset-error]');
        if (newPassword !== confirmPassword) {
          error.textContent = T('passwordMismatch');
          return;
        }
        var submit = form.querySelector('[type="submit"]');
        submit.disabled = true;
        runWrite('accounts', function () {
          return api().post('/api/auth/admin/reset-password', { rowId: account.rowId, newPassword: newPassword });
        }, T('passwordResetDone')).then(function (ok) {
          if (ok) { close(); requestData('accounts'); }
          else { error.textContent = (view.notice.accounts && view.notice.accounts.message) || T('unknownError'); submit.disabled = false; }
        });
      });
      document.body.appendChild(overlay);
      var input = overlay.querySelector('#resetNew');
      if (input) input.focus();
    }

    /* ---------------------------- 系统配置 ---------------------------- */

    function configTab(target) {
      if (view.policy === undefined) {
        target.innerHTML = noticeHtml('config') + skeletonHtml();
        if (!view.policyError && !view.loading.policy) requestData('policy');
        return;
      }
      if (view.policyError) {
        target.innerHTML = noticeHtml('config') + errorHtml(view.policyError, 'data-retry="policy"');
        target.querySelector('[data-retry="policy"]').addEventListener('click', function () { requestData('policy'); });
        return;
      }
      var policy = view.policy || defaultPolicy();
      var defaults = defaultPolicy();
      var usesDefaultRules = Object.keys(defaults).every(function (key) { return policy[key] === defaults[key]; });
      target.innerHTML =
        noticeHtml('config') +
        '<div class="policy-heading"><h3 id="policyTitle">' + escapeHtml(T('policyTitle')) + '</h3>' +
        (ctx.pluginMode ? '<p class="hint">' + escapeHtml(T('pluginPolicyHint')) + '</p>' : '') +
        (usesDefaultRules ? '<p class="hint">' + escapeHtml(T('policyDefaultNotice')) + '</p>' : '') +
        '</div><form class="admin-form" id="policyForm" aria-labelledby="policyTitle">' +
        '<div class="form-grid">' +
        '<div class="field"><label class="field-label" for="polMin">' + escapeHtml(T('minLength')) + '</label>' +
        '<input type="number" id="polMin" name="minLength" min="8" max="64" step="1" value="' + escapeHtml(policy.minLength) + '"></div>' +
        '<div class="field"><label class="field-label" for="polMax">' + escapeHtml(T('maxLength')) + '</label>' +
        '<input type="number" id="polMax" name="maxLength" min="8" max="64" step="1" value="' + escapeHtml(policy.maxLength) + '"></div>' +
        '</div>' +
        '<div class="field"><div class="admin-checks">' +
        '<label class="check"><input type="checkbox" name="requireLetter"' + (policy.requireLetter ? ' checked' : '') + '> <span>' + escapeHtml(T('ruleLetter')) + '</span></label>' +
        '<label class="check"><input type="checkbox" name="requireDigit"' + (policy.requireDigit ? ' checked' : '') + '> <span>' + escapeHtml(T('ruleDigit')) + '</span></label>' +
        '<label class="check"><input type="checkbox" name="requireSymbol"' + (policy.requireSymbol ? ' checked' : '') + '> <span>' + escapeHtml(T('ruleSymbol')) + '</span></label>' +
        '</div></div>' +
        '<div class="btn-row"><button type="submit" class="btn btn-primary btn-small">' + escapeHtml(T('save')) + '</button>' +
        '<button type="button" class="btn btn-ghost btn-small" data-act="policy-default">' + escapeHtml(T('restoreDefaults')) + '</button></div>' +
        '</form>';

      var form = target.querySelector('#policyForm');
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        if (view.busy) return;
        var data = new FormData(form);
        var payload = {
          minLength: Number(data.get('minLength')),
          maxLength: Number(data.get('maxLength')),
          requireLetter: data.get('requireLetter') === 'on',
          requireDigit: data.get('requireDigit') === 'on',
          requireSymbol: data.get('requireSymbol') === 'on'
        };
        runWrite('config', function () { return api().post('/api/auth/admin/policy', payload); }, T('policySaved'))
          .then(function (ok) {
            if (ok) {
              view.policy = Object.assign({}, payload, { isDefault: false });
              ctx.refreshPolicy();
              configTab(target);
            } else {
              configTab(target);
            }
          });
      });
      var defaultBtn = target.querySelector('[data-act="policy-default"]');
      defaultBtn.addEventListener('click', function () {
        if (view.busy) return;
        if (!window.confirm(T('restoreDefaults') + '?')) return;
        runWrite('config', function () { return api().post('/api/auth/admin/policy', defaultPolicy()); }, T('policyRestored'))
          .then(function (ok) {
            if (ok) {
              view.policy = Object.assign({}, defaultPolicy(), { isDefault: false });
              ctx.refreshPolicy();
            }
            configTab(target);
          });
      });
    }

    frame();
  };
})();
