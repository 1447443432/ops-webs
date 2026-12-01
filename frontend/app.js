/*
 * 运维工具集 — 页面交互。
 * 所有计算调用 tools-core.js，界面文案由 i18n.js 提供。
 * 不发起网络请求，不使用 localStorage，不保存任何业务输入。
 */
(function () {
  'use strict';

  var I18N = window.I18N;
  var T = window.OpsTools;
  var plugin = Boolean(window.__opsToolkitPlugin);

  var languageTags = { zh: 'zh-CN', en: 'en', ja: 'ja' };
  function languageFromUrl() {
    return (!plugin && I18N.urlLanguage(location.href)) || 'zh';
  }
  var lang = languageFromUrl();
  var layout = document.documentElement.dataset;
  var routeBase = layout.routing === 'path' ? layout.basePath || '' : null;
  if (!plugin) {
    var entryUrl = I18N.localizedUrl(location.href, undefined, undefined, routeBase);
    if (entryUrl.href !== location.href) history.replaceState(history.state, '', entryUrl);
  }
  var started = false;
  window.__getLang = function () { return lang; };
  var refreshDynamic = null;

  function t(key, params) {
    return I18N.translate(lang, key, params);
  }

  /* ------------------------------------------------------------------ *
   * 主题与语言
   * ------------------------------------------------------------------ */

  var mql = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var theme = mql && mql.matches ? 'dark' : 'light';
  var manualTheme = false;

  var themeToggle = document.getElementById('themeToggle');
  var themeToggleText = document.getElementById('themeToggleText');
  var langToggle = document.getElementById('langToggle');
  var languageMenu = document.getElementById('languageMenu');
  var languageName = document.getElementById('languageName');
  var languageOptions = languageMenu.querySelectorAll('[data-language]');

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', theme);
    if (themeToggleText) {
      themeToggleText.textContent = theme === 'dark' ? t('themeLight') : t('themeDark');
    }
    if (themeToggle) {
      themeToggle.setAttribute('aria-label', t('themeToggleAria'));
      themeToggle.setAttribute('title', t('themeToggleAria'));
      themeToggle.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    }
  }

  function applyLanguage() {
    document.documentElement.lang = languageTags[lang];
    document.title = t('docTitle');

    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(function (el) {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    document.querySelectorAll('[data-i18n-aria-label]').forEach(function (el) {
      el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria-label')));
    });

    if (themeToggleText) {
      themeToggleText.textContent = theme === 'dark' ? t('themeLight') : t('themeDark');
    }
    languageOptions.forEach(function (option) {
      var active = option.dataset.language === lang;
      option.setAttribute('aria-pressed', String(active));
      if (active) {
        languageName.textContent = option.textContent;
        languageName.lang = languageTags[lang];
      }
    });
    langToggle.title = t('langToggleAria');
    applyTheme();
    if (typeof refreshDynamic === 'function') refreshDynamic();
    if (typeof window.__refreshAuthUI === 'function') {
      try { window.__refreshAuthUI(); } catch (err) { /* 认证视图刷新失败不影响工具页 */ }
    }
  }

  if (themeToggle) {
    themeToggle.addEventListener('click', function () {
      manualTheme = true;
      theme = theme === 'dark' ? 'light' : 'dark';
      applyTheme();
    });
  }

  languageOptions.forEach(function (option) {
    option.addEventListener('click', function () {
      lang = option.dataset.language;
      if (!plugin) history.replaceState(history.state, '', I18N.localizedUrl(location.href, lang, undefined, routeBase));
      languageMenu.open = false;
      langToggle.focus();
      applyLanguage();
    });
  });
  document.addEventListener('click', function (event) {
    if (!languageMenu.contains(event.target)) languageMenu.open = false;
  });
  languageMenu.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || !languageMenu.open) return;
    event.stopPropagation();
    languageMenu.open = false;
    langToggle.focus();
  });
  function syncLanguageFromUrl() {
    var next = languageFromUrl();
    if (next === lang) return;
    lang = next;
    applyLanguage();
  }
  window.addEventListener('popstate', syncLanguageFromUrl);
  window.addEventListener('hashchange', syncLanguageFromUrl);

  if (mql) {
    var onSystemTheme = function (event) {
      if (manualTheme) return;
      theme = event.matches ? 'dark' : 'light';
      applyTheme();
    };
    if (typeof mql.addEventListener === 'function') mql.addEventListener('change', onSystemTheme);
    else if (typeof mql.addListener === 'function') mql.addListener(onSystemTheme);
  }

  applyTheme();
  applyLanguage();
  document.querySelectorAll('[data-tool-icon]').forEach(function (icon) {
    icon.innerHTML = window.ModuleIcons?.svg(icon.dataset.toolIcon) || '';
  });

  /* ------------------------------------------------------------------ *
   * 通用工具
   * ------------------------------------------------------------------ */

  var toastEl = document.getElementById('toast');
  var toastTimer = null;

  function toast(message, type) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.toggle('is-error', type === 'error');
    toastEl.classList.add('is-visible');
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toastEl.classList.remove('is-visible');
    }, 2400);
  }
  window.__siteToast = toast;


  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function legacyCopy(text) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (err) {
      ok = false;
    }
    document.body.removeChild(area);
    if (!ok) throw new Error('copy failed');
  }

  function selectElementText(el) {
    if (!el || !window.getSelection) return;
    try {
      var range = document.createRange();
      range.selectNodeContents(el);
      var selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    } catch (err) {
      /* 选择失败时只依赖提示文案 */
    }
  }

  function copyText(text, options) {
    var opts = options || {};
    var btn = opts.btn || null;
    var oldLabel = btn ? btn.textContent : '';

    if (!text) {
      toast(t('common.nothingToCopy'), 'error');
      return;
    }

    function restore() {
      if (btn) {
        btn.textContent = oldLabel;
        if (typeof opts.restore === 'function') opts.restore();
        else btn.disabled = false;
      }
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = t('common.copyBusy');
    }

    var done = function () {
      toast(opts.message || t('common.copied'));
      restore();
    };
    var failed = function () {
      toast(t('common.copyFailed'), 'error');
      if (opts.sourceEl) selectElementText(opts.sourceEl);
      restore();
    };

    try {
      if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(done, function () {
          try {
            legacyCopy(text);
            done();
          } catch (err) {
            failed();
          }
        });
        return;
      }
      legacyCopy(text);
      done();
    } catch (err) {
      failed();
    }
  }

  function flashButton(btn, onDone) {
    if (!btn) return;
    btn.disabled = true;
    window.setTimeout(function () {
      if (typeof onDone === 'function') onDone();
      else btn.disabled = false;
    }, 350);
  }

  function debounce(fn, delay) {
    var timer = null;
    return function () {
      var args = arguments;
      var context = this;
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        timer = null;
        fn.apply(context, args);
      }, delay);
    };
  }

  /* ------------------------------------------------------------------ *
   * 站点访问策略引导：进入业务界面前先读取平台供应的访问策略。
   * 本站点为公开页面，不调用平台登录或退出接口。
   * ------------------------------------------------------------------ */

  var APP_STARTED = false;
  var accessGate = document.getElementById('accessGate');
  var accessGateTitle = document.getElementById('accessGateTitle');
  var accessGateMsg = document.getElementById('accessGateMsg');
  var accessRetryBtn = document.getElementById('accessRetryBtn');
  var topbarEl = document.querySelector('.topbar');
  var shellEl = document.querySelector('.shell');

  function startApp() {
    if (APP_STARTED) return;
    APP_STARTED = true;

  /* ------------------------------------------------------------------ *
   * 工具一：配置文件 Base64 编码（自动生成）
   * ------------------------------------------------------------------ */

  var encodePathEl = document.getElementById('encodePath');
  var encodeContentEl = document.getElementById('encodeContent');
  var encodeResultEl = document.getElementById('encodeResult');
  var encodeResultPre = document.getElementById('encodeResultPre');
  var encodePlaceholder = document.getElementById('encodePlaceholder');
  var encodeError = document.getElementById('encodeError');
  var copyEncodeBtn = document.getElementById('copyEncodeBtn');
  var clearEncodeBtn = document.getElementById('clearEncodeBtn');
  var currentEncode = '';

  function updateEncode() {
    if (!encodePathEl) return;
    var path = encodePathEl.value.trim();
    var content = encodeContentEl.value;
    var pathError = path ? T.validateFilePath(path) : '';
    clearEncodeBtn.disabled = !(encodePathEl.value || content);

    currentEncode = '';
    encodeResultEl.textContent = '';
    encodeResultPre.hidden = true;
    copyEncodeBtn.disabled = true;
    encodePlaceholder.hidden = false;
    encodeError.textContent = '';
    encodePathEl.removeAttribute('aria-invalid');

    if (!path && content === '') return;

    if (path && pathError) {
      encodeError.textContent = t(pathError);
      encodePathEl.setAttribute('aria-invalid', 'true');
      return;
    }

    if (!path || content.trim() === '') return;

    currentEncode = T.formatMountEntry(T.deriveVarName(path), path, T.formatJsonContent(content));
    encodeResultEl.textContent = currentEncode;
    encodeResultPre.hidden = false;
    encodePlaceholder.hidden = true;
    copyEncodeBtn.disabled = false;
  }

  if (encodePathEl) {
    var debouncedEncode = debounce(updateEncode, 200);

    function formatEncodeContent() {
      var formatted = T.formatJsonContent(encodeContentEl.value);
      if (formatted !== encodeContentEl.value) encodeContentEl.value = formatted;
    }

    function onEncodeInput() {
      clearEncodeBtn.disabled = !(encodePathEl.value || encodeContentEl.value);
      currentEncode = '';
      copyEncodeBtn.disabled = true;
      debouncedEncode();
    }
    encodePathEl.addEventListener('input', onEncodeInput);
    encodeContentEl.addEventListener('input', function (event) {
      if (event.inputType === 'insertFromPaste') formatEncodeContent();
      onEncodeInput();
    });
    encodeContentEl.addEventListener('change', function () {
      formatEncodeContent();
      updateEncode();
    });

    clearEncodeBtn.addEventListener('click', function () {
      encodePathEl.value = '';
      encodeContentEl.value = '';
      updateEncode();
      toast(t('encode.cleared'));
    });

    copyEncodeBtn.addEventListener('click', function () {
      copyText(currentEncode, {
        btn: copyEncodeBtn,
        sourceEl: encodeResultEl,
        restore: function () { copyEncodeBtn.disabled = !currentEncode; }
      });
    });

    updateEncode();
  }

  /* ------------------------------------------------------------------ *
   * 工具二：配置文件 Base64 解码（自动解析）
   * ------------------------------------------------------------------ */

  var decodeInputEl = document.getElementById('decodeInput');
  var decodePathEl = document.getElementById('decodePath');
  var decodeBodyEl = document.getElementById('decodeBody');
  var decodeInputError = document.getElementById('decodeInputError');
  var decodeBodyError = document.getElementById('decodeBodyError');
  var copyPathBtn = document.getElementById('copyPathBtn');
  var copyBodyBtn = document.getElementById('copyBodyBtn');
  var clearDecodeBtn = document.getElementById('clearDecodeBtn');

  function resetDecodeOutput() {
    decodePathEl.value = '';
    decodePathEl.placeholder = t('decode.pathPlaceholder');
    decodeBodyEl.value = '';
    decodePathEl.disabled = true;
    decodeBodyEl.disabled = true;
    copyPathBtn.disabled = true;
    copyBodyBtn.disabled = true;
  }

  function showDecodeError(code, text) {
    var quotes = text.match(/['"]/g);
    var reason = quotes && quotes.length === 1 ? 'decode.unpairedQuote' : code;
    var title = document.createElement('strong');
    var message = document.createElement('p');
    title.textContent = t(reason === 'err.b64NotUtf8' ? 'decode.textErrorTitle' : 'decode.errorTitle');
    message.textContent = t(reason);
    decodeInputError.replaceChildren(title, message);
    decodeInputEl.setAttribute('aria-invalid', 'true');
  }

  function updateDecode() {
    if (!decodeInputEl) return;
    decodeInputError.textContent = '';
    decodeBodyError.textContent = '';
    decodeInputEl.removeAttribute('aria-invalid');
    resetDecodeOutput();

    var text = decodeInputEl.value.trim();
    clearDecodeBtn.disabled = !decodeInputEl.value;
    if (!text) return;

    var parsed = T.parseEnvInput(text);
    if (!parsed.ok) {
      showDecodeError(parsed.code, text);
      return;
    }

    var decoded = T.decodeMountValue(parsed.value);
    if (!decoded.ok) {
      showDecodeError(decoded.code, text);
      return;
    }

    if (decoded.path) {
      decodePathEl.value = decoded.path;
      decodePathEl.placeholder = '';
      decodePathEl.disabled = false;
      copyPathBtn.disabled = false;
    } else {
      decodePathEl.placeholder = t('decode.noPath');
    }

    decodeBodyEl.value = T.formatJsonContent(decoded.body);
    decodeBodyEl.disabled = decoded.body === '';
    copyBodyBtn.disabled = decoded.body === '';
  }

  if (decodeInputEl) {
    var debouncedDecode = debounce(updateDecode, 200);
    decodeInputEl.addEventListener('input', function () {
      clearDecodeBtn.disabled = !decodeInputEl.value;
      resetDecodeOutput();
      debouncedDecode();
    });

    clearDecodeBtn.addEventListener('click', function () {
      decodeInputEl.value = '';
      updateDecode();
      toast(t('decode.cleared'));
    });

    copyPathBtn.addEventListener('click', function () {
      copyText(decodePathEl.value, {
        btn: copyPathBtn,
        sourceEl: decodePathEl,
        message: t('decode.copiedPath'),
        restore: function () { copyPathBtn.disabled = !decodePathEl.value; }
      });
    });

    copyBodyBtn.addEventListener('click', function () {
      copyText(decodeBodyEl.value, {
        btn: copyBodyBtn,
        sourceEl: decodeBodyEl,
        message: t('decode.copiedBody'),
        restore: function () { copyBodyBtn.disabled = !decodeBodyEl.value; }
      });
    });

    updateDecode();
  }

  /* ------------------------------------------------------------------ *
   * 工具三：密码生成器（对齐参考默认值与功能）
   * ------------------------------------------------------------------ */

  var pwdLengthRange = document.getElementById('pwdLengthRange');
  var pwdLengthNum = document.getElementById('pwdLengthNum');
  var pwdLengthOut = document.getElementById('pwdLengthOut');
  var pwdLengthMsg = document.getElementById('pwdLengthMsg');
  var pwdSetsMsg = document.getElementById('pwdSetsMsg');
  var setUpper = document.getElementById('setUpper');
  var setLower = document.getElementById('setLower');
  var setDigits = document.getElementById('setDigits');
  var setSymbols = document.getElementById('setSymbols');
  var symbolChars = document.getElementById('symbolChars');
  var excludeAmbiguous = document.getElementById('excludeAmbiguous');
  var ambiguousChars = document.getElementById('ambiguousChars');
  var regeneratePwdBtn = document.getElementById('regeneratePwdBtn');
  var pwdResultEl = document.getElementById('pwdResult');
  var pwdEmpty = document.getElementById('pwdEmpty');
  var copyPwdBtn = document.getElementById('copyPwdBtn');
  var pwdNotice = document.getElementById('pwdNotice');
  var pwdError = document.getElementById('pwdError');
  var pwdHistoryList = document.getElementById('pwdHistoryList');
  var pwdHistoryPager = document.getElementById('pwdHistoryPager');
  var pwdHistoryPrev = document.getElementById('pwdHistoryPrev');
  var pwdHistoryNext = document.getElementById('pwdHistoryNext');
  var pwdHistoryPage = document.getElementById('pwdHistoryPage');
  var clearHistoryBtn = document.getElementById('clearHistoryBtn');

  var PWD_SET_LABELS = {
    upper: 'password.upper',
    lower: 'password.lower',
    digits: 'password.digits',
    symbols: 'password.symbols'
  };

  var currentPassword = '';
  var pwdErrorCode = '';
  var lastDropped = [];
  var pwdHistory = [];
  var historyPage = 0;
  var HISTORY_PAGE_SIZE = 6;

  function getPasswordSets() {
    var sets = [];
    if (setUpper.checked) sets.push('upper');
    if (setLower.checked) sets.push('lower');
    if (setDigits.checked) sets.push('digits');
    if (setSymbols.checked) sets.push('symbols');
    return sets;
  }

  function syncPasswordControls() {
    if (!pwdLengthNum) return { valid: false };
    var length = Number(pwdLengthNum.value);
    var lengthValid = Number.isInteger(length) && length >= 8 && length <= 64;
    var sets = getPasswordSets();
    var setsValid = sets.length > 0;

    if (pwdLengthNum.value !== '' && pwdLengthOut) pwdLengthOut.textContent = pwdLengthNum.value;
    if (lengthValid) {
      pwdLengthRange.value = String(length);
      pwdLengthNum.removeAttribute('aria-invalid');
    } else {
      pwdLengthNum.setAttribute('aria-invalid', 'true');
    }

    pwdLengthMsg.textContent = lengthValid ? '' : t('err.pwdLength');
    pwdSetsMsg.textContent = setsValid ? '' : t('err.pwdSets');

    symbolChars.disabled = !setSymbols.checked;
    ambiguousChars.disabled = !excludeAmbiguous.checked;
    regeneratePwdBtn.disabled = !(lengthValid && setsValid);

    return { valid: lengthValid && setsValid, length: length, sets: sets };
  }

  function renderPasswordMessages() {
    pwdError.textContent = pwdErrorCode ? t(pwdErrorCode) : '';
    if (lastDropped.length) {
      var labels = lastDropped.map(function (key) { return t(PWD_SET_LABELS[key]); }).join(', ');
      pwdNotice.textContent = t('password.dropped', { sets: labels });
      pwdNotice.hidden = false;
    } else {
      pwdNotice.textContent = '';
      pwdNotice.hidden = true;
    }
  }

  function renderHistory() {
    if (!pwdHistoryList) return;
    var pages = Math.max(1, Math.ceil(pwdHistory.length / HISTORY_PAGE_SIZE));
    historyPage = Math.max(0, Math.min(historyPage, pages - 1));
    pwdHistoryPager.hidden = pages === 1;
    pwdHistoryPrev.disabled = historyPage === 0;
    pwdHistoryNext.disabled = historyPage === pages - 1;
    pwdHistoryPage.textContent = pages > 1 ? t('password.historyPage', { page: historyPage + 1, total: pages }) : '';
    clearHistoryBtn.disabled = pwdHistory.length === 0;
    pwdHistoryList.innerHTML = '';
    if (!pwdHistory.length) {
      var empty = document.createElement('p');
      empty.className = 'history-empty';
      empty.textContent = t('password.historyEmpty');
      pwdHistoryList.appendChild(empty);
      return;
    }
    var start = historyPage * HISTORY_PAGE_SIZE;
    pwdHistory.slice(start, start + HISTORY_PAGE_SIZE).forEach(function (pwd) {
      var row = document.createElement('div');
      row.className = 'history-row';
      var code = document.createElement('code');
      code.textContent = pwd;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-small';
      btn.textContent = t('common.copy');
      btn.addEventListener('click', function () {
        copyText(pwd, { btn: btn, sourceEl: code });
      });
      row.appendChild(code);
      row.appendChild(btn);
      pwdHistoryList.appendChild(row);
    });
  }

  function pushHistory(pwd) {
    pwdHistory.unshift(pwd);
    if (pwdHistory.length > 20) pwdHistory.length = 20;
    historyPage = 0;
    renderHistory();
  }

  function clearPasswordOutput() {
    currentPassword = '';
    pwdResultEl.textContent = '';
    pwdEmpty.hidden = false;
    copyPwdBtn.disabled = true;
  }

  function generatePasswordNow(recordHistory) {
    var options = syncPasswordControls();
    if (!options.valid) {
      clearPasswordOutput();
      pwdErrorCode = '';
      lastDropped = [];
      renderPasswordMessages();
      return;
    }

    var result = T.generatePassword({
      length: options.length,
      sets: options.sets,
      symbols: symbolChars.value,
      excludeAmbiguous: excludeAmbiguous.checked,
      ambiguous: ambiguousChars.value
    });

    if (!result.ok) {
      clearPasswordOutput();
      pwdErrorCode = result.code;
      lastDropped = result.dropped || [];
      renderPasswordMessages();
      return;
    }

    currentPassword = result.password;
    pwdResultEl.textContent = result.password;
    pwdEmpty.hidden = true;
    copyPwdBtn.disabled = false;
    pwdErrorCode = '';
    lastDropped = result.dropped || [];
    renderPasswordMessages();

    if (recordHistory !== false) pushHistory(result.password);
  }

  if (pwdLengthRange) {
    var debouncedGenerate = debounce(function () { generatePasswordNow(true); }, 200);

    pwdLengthRange.addEventListener('input', function () {
      if (pwdLengthOut) pwdLengthOut.textContent = pwdLengthRange.value;
      pwdLengthNum.value = pwdLengthRange.value;
      generatePasswordNow(true);
    });

    pwdLengthNum.addEventListener('input', function () {
      if (pwdLengthOut) pwdLengthOut.textContent = pwdLengthNum.value;
      var options = syncPasswordControls();
      if (options.valid) debouncedGenerate();
    });

    pwdLengthNum.addEventListener('change', function () {
      var length = Math.min(64, Math.max(8, Math.round(Number(pwdLengthNum.value) || 12)));
      pwdLengthNum.value = String(length);
      pwdLengthRange.value = String(length);
      if (pwdLengthOut) pwdLengthOut.textContent = String(length);
      generatePasswordNow(true);
    });

    [setUpper, setLower, setDigits, setSymbols, excludeAmbiguous].forEach(function (checkbox) {
      checkbox.addEventListener('change', function () {
        generatePasswordNow(true);
      });
    });

    symbolChars.addEventListener('input', debouncedGenerate);
    ambiguousChars.addEventListener('input', debouncedGenerate);

    regeneratePwdBtn.addEventListener('click', function () {
      generatePasswordNow(true);
      flashButton(regeneratePwdBtn, syncPasswordControls);
    });

    copyPwdBtn.addEventListener('click', function () {
      copyText(currentPassword, {
        btn: copyPwdBtn,
        sourceEl: pwdResultEl,
        message: t('password.copied'),
        restore: function () { copyPwdBtn.disabled = !currentPassword; }
      });
    });

    pwdHistoryPrev.addEventListener('click', function () {
      historyPage--;
      renderHistory();
      if (pwdHistoryPrev.disabled) pwdHistoryNext.focus({ preventScroll: true });
    });
    pwdHistoryNext.addEventListener('click', function () {
      historyPage++;
      renderHistory();
      if (pwdHistoryNext.disabled) pwdHistoryPrev.focus({ preventScroll: true });
    });
    clearHistoryBtn.addEventListener('click', function () {
      pwdHistory = [];
      renderHistory();
      toast(t('password.historyCleared'));
    });

    syncPasswordControls();
    generatePasswordNow(true);
  }

  /* ------------------------------------------------------------------ *
   * 工具四：Prometheus 采集配置生成器（分组表单式）
   * ------------------------------------------------------------------ */

  var PROM_IDS = ['server', 'kafka', 'cadvisor', 'kubernetes'];
  var PROM_TITLE_KEYS = {
    server: 'prom.groupServer',
    kafka: 'prom.groupKafka',
    cadvisor: 'prom.groupCadvisor',
    kubernetes: 'prom.groupKubernetes'
  };

  var promGroupsEl = document.getElementById('promGroups');
  var yamlPanel = document.getElementById('yamlPanel');
  var yamlPre = document.getElementById('yamlPre');
  var yamlPlain = document.getElementById('yamlPlain');
  var yamlEmpty = document.getElementById('yamlEmpty');
  var yamlStatus = document.getElementById('yamlStatus');
  var yamlLineCount = document.getElementById('yamlLineCount');
  var yamlFootHint = document.getElementById('yamlFootHint');
  var copyYamlBtn = document.getElementById('copyYamlBtn');
  var yamlCommandBtn = document.getElementById('yamlCommandBtn');
  var downloadYamlBtn = document.getElementById('downloadYamlBtn');
  var fullscreenYamlBtn = document.getElementById('fullscreenYamlBtn');
  var clearPromBtn = document.getElementById('clearPromBtn');

  var currentYaml = '';
  var showYamlCommand = false;
  var isFullscreen = false;

  function yamlPreviewText() {
    return showYamlCommand
      ? "cd /usr/local/prometheus\n\ncat > prometheus.yaml << 'EOF'\n" + currentYaml + 'EOF\n'
      : currentYaml;
  }

  function highlightYaml(text) {
    return String(text).split('\n').map(function (line) {
      var keyMatch = line.match(/^(\s*)(- )?([A-Za-z0-9_.-]+):(\s*)(.*)$/);
      if (keyMatch) {
        var html = escapeHtml(keyMatch[1]);
        if (keyMatch[2]) html += '<span class="yaml-dash">' + escapeHtml(keyMatch[2]) + '</span>';
        html += '<span class="yaml-key">' + escapeHtml(keyMatch[3]) + '</span><span class="yaml-colon">:</span>';
        if (keyMatch[5]) html += keyMatch[4] + '<span class="yaml-string">' + escapeHtml(keyMatch[5]) + '</span>';
        return html;
      }
      var listMatch = line.match(/^(\s*)(- )(.+)$/);
      if (listMatch) {
        return escapeHtml(listMatch[1]) +
          '<span class="yaml-dash">' + escapeHtml(listMatch[2]) + '</span>' +
          '<span class="yaml-string">' + escapeHtml(listMatch[3]) + '</span>';
      }
      return escapeHtml(line);
    }).map(function (line) {
      return '<span class="yaml-line">' + line + '</span>';
    }).join('\n');
  }

  function promCard(id) {
    return promGroupsEl.querySelector('[data-group="' + id + '"]');
  }

  function readPromInputs() {
    var inputs = {};
    PROM_IDS.forEach(function (id) {
      var card = promCard(id);
      var toggle = card.querySelector('[data-group-toggle]');
      var input = { enabled: toggle.getAttribute('aria-checked') === 'true' };
      card.querySelectorAll('textarea, [data-kubernetes-field]').forEach(function (field) {
        input[field.dataset.kubernetesField || 'text'] = field.value;
      });
      inputs[id] = input;
    });
    return inputs;
  }

  function renderPromMessages(id, input, analysis) {
    var card = promCard(id);
    var box = card.querySelector('[data-group-msgs]');
    box.innerHTML = '';
    card.querySelectorAll('[aria-invalid]').forEach(function (field) { field.removeAttribute('aria-invalid'); });
    if (!input.enabled || !analysis) return;

    analysis.errors.forEach(function (error) {
      var line = document.createElement('p');
      line.className = 'msg-error';
      if (error.field) {
        var field = card.querySelector('[data-kubernetes-field="' + error.field + '"]');
        field.setAttribute('aria-invalid', 'true');
        line.textContent = t('prom.fieldError', { field: field.labels[0].textContent.trim(), reason: t(error.code) });
      } else {
        line.textContent = t('prom.lineError', { line: error.line, reason: t(error.code) });
      }
      box.appendChild(line);
    });

    if (analysis.skipped > 0) {
      var skipped = document.createElement('p');
      skipped.className = 'msg-notice';
      skipped.textContent = t('prom.skipped', { n: analysis.skipped });
      box.appendChild(skipped);
    }
    if (analysis.duplicates.length > 0) {
      var dup = document.createElement('p');
      dup.className = 'msg-warn';
      dup.textContent = t('prom.duplicates', { n: analysis.duplicates.length });
      box.appendChild(dup);
    }
  }

  function updatePrometheus() {
    if (!promGroupsEl) return;
    yamlFootHint.textContent = t(showYamlCommand ? 'prom.commandFoot' : 'prom.panelFoot');
    var inputs = readPromInputs();
    clearPromBtn.disabled = !PROM_IDS.some(function (id) {
      var input = inputs[id];
      if (input.enabled) return true;
      if (id !== 'kubernetes') return Boolean(input.text);
      return Object.keys(T.promKubernetesDefaults).some(function (field) {
        return input[field] && input[field] !== T.promKubernetesDefaults[field];
      });
    });

    PROM_IDS.forEach(function (id) {
      var card = promCard(id);
      var toggle = card.querySelector('[data-group-toggle]');
      var on = inputs[id].enabled;
      card.classList.toggle('is-off', !on);
      card.querySelectorAll('textarea, [data-kubernetes-field]').forEach(function (field) { field.disabled = !on; });
      toggle.querySelector('.switch-text').textContent = t(on ? 'prom.enabled' : 'prom.disabled');
      toggle.setAttribute('aria-label', t('prom.enableGroup', { group: t(PROM_TITLE_KEYS[id]) }));
    });

    var result = T.buildPrometheusYaml(inputs);

    PROM_IDS.forEach(function (id) {
      renderPromMessages(id, inputs[id], result.analyses[id]);
    });

    if (result.ok) {
      currentYaml = result.yaml;
      var preview = yamlPreviewText().trimEnd();
      yamlPlain.innerHTML = highlightYaml(preview);
      yamlLineCount.textContent = t('prom.lineCount', { n: preview.split('\n').length });
      yamlLineCount.hidden = false;
      yamlPre.hidden = false;
      yamlEmpty.hidden = true;
      yamlStatus.hidden = true;
      copyYamlBtn.disabled = false;
      yamlCommandBtn.disabled = false;
      downloadYamlBtn.disabled = false;
    } else {
      currentYaml = '';
      yamlPlain.innerHTML = '';
      yamlLineCount.hidden = true;
      yamlPre.hidden = true;
      yamlEmpty.hidden = false;
      copyYamlBtn.disabled = true;
      yamlCommandBtn.disabled = true;
      downloadYamlBtn.disabled = true;
      if (result.errors.length) {
        yamlStatus.textContent = t('prom.fixErrors', { n: result.errors.length });
        yamlStatus.hidden = false;
      } else {
        yamlStatus.hidden = true;
      }
    }
  }

  function syncFullscreenButton() {
    if (!fullscreenYamlBtn) return;
    fullscreenYamlBtn.textContent = t(isFullscreen ? 'common.exitFullscreen' : 'common.fullscreen');
    fullscreenYamlBtn.setAttribute('aria-pressed', isFullscreen ? 'true' : 'false');
    fullscreenYamlBtn.setAttribute('title', t(isFullscreen ? 'common.exitFullscreen' : 'common.fullscreen'));
  }

  function setFullscreen(on) {
    if (!yamlPanel || !fullscreenYamlBtn) return;
    isFullscreen = on;
    yamlPanel.classList.toggle('is-fullscreen', on);
    document.body.classList.toggle('has-fullscreen', on);
    syncFullscreenButton();
  }

  if (promGroupsEl) {
    var kubernetesFields = promCard('kubernetes').querySelectorAll('[data-kubernetes-field]');
    kubernetesFields.forEach(function (field) {
      field.value = T.promKubernetesDefaults[field.dataset.kubernetesField];
    });
    promGroupsEl.addEventListener('click', function (event) {
      var toggle = event.target.closest('[data-group-toggle]');
      if (!toggle) return;
      var on = toggle.getAttribute('aria-checked') !== 'true';
      toggle.setAttribute('aria-checked', on ? 'true' : 'false');
      updatePrometheus();
      if (on) {
        var card = toggle.closest('.group-card');
        var list = card.querySelector('textarea, [data-kubernetes-field]');
        if (list) list.focus();
      }
    });

    promGroupsEl.addEventListener('input', function (event) {
      if (event.target.matches('[data-group-list], [data-kubernetes-field]')) updatePrometheus();
    });

    yamlCommandBtn.addEventListener('click', function () {
      showYamlCommand = !showYamlCommand;
      yamlCommandBtn.setAttribute('aria-pressed', String(showYamlCommand));
      updatePrometheus();
      yamlPre.scrollTop = 0;
    });

    copyYamlBtn.addEventListener('click', function () {
      copyText(yamlPreviewText(), {
        btn: copyYamlBtn,
        sourceEl: yamlPre,
        message: t('common.copied'),
        restore: function () { copyYamlBtn.disabled = !currentYaml; }
      });
    });

    downloadYamlBtn.addEventListener('click', function () {
      if (!currentYaml) return;
      flashButton(downloadYamlBtn, function () {
        downloadYamlBtn.disabled = !currentYaml;
      });
      try {
        var blob = new Blob([currentYaml], { type: 'text/yaml;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = 'prometheus.yaml';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        toast(t('prom.downloaded'));
      } catch (err) {
        toast(t('prom.downloadFailed'), 'error');
      }
    });

    fullscreenYamlBtn.addEventListener('click', function () {
      setFullscreen(!isFullscreen);
    });

    clearPromBtn.addEventListener('click', function () {
      var ok = window.confirm(t('prom.clearConfirm'));
      if (!ok) return;
      PROM_IDS.forEach(function (id) {
        var card = promCard(id);
        var toggle = card.querySelector('[data-group-toggle]');
        toggle.setAttribute('aria-checked', 'false');
        card.querySelectorAll('textarea, [data-kubernetes-field]').forEach(function (field) { field.value = ''; });
      });
      updatePrometheus();
      toast(t('prom.cleared'));
    });

    updatePrometheus();
  }

  /* ------------------------------------------------------------------ *
   * 导航
   * ------------------------------------------------------------------ */

  var DEFAULT_TOOL = 'encode';
  var panels = Array.prototype.slice.call(document.querySelectorAll('.panel'));
  var sidebar = document.getElementById('toolNav');
  var navToggle = document.getElementById('navToggle');

  function navItemsNow() {
    return Array.prototype.slice.call(document.querySelectorAll('.nav-item'));
  }

  function closeNav() {
    if (!sidebar || !navToggle) return;
    sidebar.classList.remove('is-open');
    navToggle.setAttribute('aria-expanded', 'false');
  }

  function selectTool(name) {
    navItemsNow().forEach(function (item) {
      if (item.dataset.tool === name) item.setAttribute('aria-current', 'true');
      else item.removeAttribute('aria-current');
    });
    panels.forEach(function (panel) {
      panel.hidden = panel.dataset.panel !== name;
    });
    if (isFullscreen) setFullscreen(false);
    closeNav();
    window.scrollTo(0, 0);
  }

  if (sidebar) {
    sidebar.addEventListener('click', function (event) {
      var target = event.target.closest ? event.target.closest('.nav-item') : null;
      if (!target || !sidebar.contains(target)) return;
      selectTool(target.dataset.tool);
      if (typeof window.__onToolSelected === 'function') window.__onToolSelected(target.dataset.tool, target);
    });
  }
  window.__selectTool = function (name) { selectTool(name); };

  if (navToggle) {
    navToggle.addEventListener('click', function () {
      var open = sidebar.classList.toggle('is-open');
      navToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  document.addEventListener('click', function (event) {
    if (!sidebar || !sidebar.classList.contains('is-open')) return;
    if (sidebar.contains(event.target) || (navToggle && navToggle.contains(event.target))) return;
    closeNav();
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (isFullscreen) setFullscreen(false);
    closeNav();
  });

  /* ------------------------------------------------------------------ *
   * 语言切换后的动态文案刷新
   * ------------------------------------------------------------------ */

  refreshDynamic = function () {
    if (encodePathEl) updateEncode();
    if (decodeInputEl) updateDecode();
    if (pwdLengthNum) {
      syncPasswordControls();
      renderPasswordMessages();
      renderHistory();
    }
    if (promGroupsEl) updatePrometheus();
    syncFullscreenButton();
  };

  applyLanguage();
  selectTool(DEFAULT_TOOL);
  if (plugin) {
    window.__clearPluginTools = function () {
      encodePathEl.value = '';
      encodeContentEl.value = '';
      updateEncode();
      decodeInputEl.value = '';
      updateDecode();
      pwdHistory = [];
      clearPasswordOutput();
      renderHistory();
      PROM_IDS.forEach(function (id) {
        var card = promCard(id);
        card.querySelector('[data-group-toggle]').setAttribute('aria-checked', 'false');
        card.querySelectorAll('textarea, [data-kubernetes-field]').forEach(function (field) { field.value = ''; });
      });
      if (isFullscreen) setFullscreen(false);
      updatePrometheus();
    };
  }
  started = true;
  }

  async function checkSiteAccess() {
    if (accessGate) accessGate.classList.add('is-loading');
    if (accessRetryBtn) {
      accessRetryBtn.disabled = true;
      accessRetryBtn.hidden = true;
    }
    if (accessGateMsg) accessGateMsg.hidden = true;
    if (accessGateTitle) accessGateTitle.textContent = t('gate.checking');

    try {
      if (!plugin && layout.backend !== 'sqlite') {
        var authModule = await import(/* webpackIgnore: true */ '/mingo_auth_client.js');
        if (!authModule || typeof authModule.bootstrapSiteAccess !== 'function') {
          throw new Error('site access module unavailable');
        }
        await authModule.bootstrapSiteAccess();
      }
      if (typeof window.__siteBootstrap === 'function') {
        try { await window.__siteBootstrap(); } catch (err) { /* 站点数据加载失败时仍展示内置工具 */ }
      }
      startApp();
      applyTheme();
      applyLanguage();
      if (typeof window.__afterAppStart === 'function') {
        try { window.__afterAppStart(); } catch (err) { /* 路由应用失败不影响工具页 */ }
      }
      if (topbarEl) topbarEl.hidden = false;
      if (shellEl) shellEl.hidden = false;
      if (accessGate) accessGate.hidden = true;
    } catch (err) {
      if (accessGate) accessGate.classList.remove('is-loading');
      if (accessGateTitle) accessGateTitle.textContent = t('gate.failedTitle');
      if (accessGateMsg) {
        accessGateMsg.textContent = t('gate.failedMsg');
        accessGateMsg.hidden = false;
      }
      if (accessRetryBtn) {
        accessRetryBtn.hidden = false;
        accessRetryBtn.disabled = false;
      }
    }
  }

  if (accessRetryBtn) accessRetryBtn.addEventListener('click', checkSiteAccess);
  checkSiteAccess();
})();
