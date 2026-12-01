/*
 * 运维工具集 — 纯浏览器端的核心计算逻辑。
 * 只返回结果与错误码，界面文案由 i18n.js 提供。
 * 不发起网络请求，不写 localStorage，不引入第三方依赖。
 */
(function (global, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    global.OpsTools = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Base64 编解码（UTF-8 安全）
   * ------------------------------------------------------------------ */

  function encodeUtf8Base64(text) {
    var bytes = new TextEncoder().encode(String(text));
    var bin = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function isBase64Like(raw) {
    // 用于识别环境变量的包装格式，实际解码前还会校验末尾和填充。
    var value = String(raw == null ? '' : raw).trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (!value) return false;
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return false;
    return value.length % 4 !== 1;
  }

  var BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  function prepareBase64(raw) {
    if (typeof raw !== 'string') return { ok: false, code: 'err.b64Empty' };
    var value = raw.trim().replace(/^data:[^,]*,/i, '').replace(/\s+/g, '');
    if (!value) return { ok: false, code: 'err.b64Empty' };
    if (/[^A-Za-z0-9+/_=-]/.test(value)) {
      return { ok: false, code: 'err.b64InvalidChars' };
    }
    if (/[+/]/.test(value) && /[-_]/.test(value)) {
      return { ok: false, code: 'err.b64InvalidFormat' };
    }
    var parts = /^([A-Za-z0-9+/]+)(={0,2})$/.exec(value.replace(/-/g, '+').replace(/_/g, '/'));
    if (!parts) return { ok: false, code: 'err.b64InvalidFormat' };
    var symbols = parts[1];
    var remainder = symbols.length % 4;
    if (remainder === 1) {
      return { ok: false, code: 'err.b64InvalidLength' };
    }
    var padding = (4 - remainder) % 4;
    if (parts[2] && parts[2].length !== padding) {
      return { ok: false, code: 'err.b64InvalidFormat' };
    }
    if (padding) {
      // 末尾只编码了一个或两个字节时，最后一个符号的未用低位必须为零。
      var last = BASE64_ALPHABET.indexOf(symbols[symbols.length - 1]);
      var unusedBits = padding === 2 ? 15 : 3;
      if ((last & unusedBits) !== 0) return { ok: false, code: 'err.b64InvalidFormat' };
    }
    return { ok: true, value: symbols + '='.repeat(padding) };
  }

  function decodePreparedBase64(value) {

    var bin;
    try {
      bin = atob(value);
    } catch (err) {
      return { ok: false, code: 'err.b64InvalidFormat' };
    }
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    try {
      var text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return { ok: true, text: text };
    } catch (err) {
      return { ok: false, code: 'err.b64NotUtf8' };
    }
  }

  function decodeBase64ToText(raw) {
    var prepared = prepareBase64(raw);
    return prepared.ok ? decodePreparedBase64(prepared.value) : prepared;
  }

  function formatJsonContent(text) {
    if (!/^[ \t\r\n]*[\[{]/.test(text)) return text;
    try {
      JSON.parse(text);
    } catch (_) {
      return text;
    }

    // 只调整空白，保留大整数的精度、字段顺序和字符串转义。
    var depth = 0;
    function newLine() {
      return '\n' + '  '.repeat(depth);
    }

    return text.replace(/"(?:[^"\\]|\\.)*"|\{\s*\}|\[\s*\]|[{}\[\],:]|[ \t\r\n]+/g, function (token) {
      switch (token[0]) {
        case '"': return token;
        case '{':
        case '[':
          if (token.length > 1) return token[0] + token[token.length - 1];
          depth++;
          return token + newLine();
        case '}':
        case ']':
          depth--;
          return newLine() + token;
        case ',': return token + newLine();
        case ':': return ': ';
        default: return '';
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 容器配置路径 / 变量名
   * ------------------------------------------------------------------ */

  function validateFilePath(path) {
    var value = String(path == null ? '' : path).trim();
    if (!value) return 'err.pathRequired';
    if (value === '/') return 'err.pathRoot';
    if (!value.startsWith('/')) return 'err.pathLeadingSlash';
    if (/\s/.test(value)) return 'err.pathWhitespace';
    return '';
  }

  var ENV_NAME_PREFIX = 'ENV_SERVICE_CONFIG';

  function deriveVarName(path) {
    var parts = String(path == null ? '' : path).trim().split('/').filter(function (part) {
      return part !== '';
    });
    var tail = parts.slice(-2).join('_');
    var normalized = tail
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toUpperCase();
    return ENV_NAME_PREFIX + '_' + (normalized || 'ROOT');
  }

  function validateVarName(name) {
    var value = String(name == null ? '' : name).trim();
    if (!value) return 'err.nameRequired';
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) return 'err.nameInvalid';
    if (value.indexOf(ENV_NAME_PREFIX) !== 0) return 'err.namePrefix';
    return '';
  }

  /* HAP 挂载配置：变量值 = Base64(挂载路径) + ':' + Base64(配置内容) */
  function buildMountValue(path, content) {
    return encodeUtf8Base64(String(path == null ? '' : path).trim()) + ':' + encodeUtf8Base64(String(content == null ? '' : content));
  }

  /* config.yaml 中的写法：变量名: "Base64(路径):Base64(内容)" */
  function formatMountEntry(name, path, content) {
    return String(name == null ? '' : name).trim() + ': "' + buildMountValue(path, content) + '"';
  }

  function isMountValueLike(raw) {
    var value = String(raw == null ? '' : raw).trim();
    var index = value.indexOf(':');
    if (index <= 0 || index !== value.lastIndexOf(':')) return false;
    var left = value.slice(0, index);
    var right = value.slice(index + 1);
    return !!left && !!right && isBase64Like(left) && isBase64Like(right);
  }

  function decodeMountValue(raw) {
    var value = String(raw == null ? '' : raw).trim();
    if (!value) return { ok: false, code: 'err.b64Empty' };

    var index = value.indexOf(':');
    if (index !== -1) {
      if (index !== value.lastIndexOf(':')) return { ok: false, code: 'err.b64CombinedInvalid' };
      var left = prepareBase64(value.slice(0, index));
      var right = prepareBase64(value.slice(index + 1));
      if (!left.ok || !right.ok) return { ok: false, code: 'err.b64CombinedInvalid' };
      var pathDecoded = decodePreparedBase64(left.value);
      if (!pathDecoded.ok) return pathDecoded;
      var contentDecoded = decodePreparedBase64(right.value);
      if (!contentDecoded.ok) return contentDecoded;
      return { ok: true, path: pathDecoded.text.trim(), body: contentDecoded.text, combined: true };
    }

    var decoded = decodeBase64ToText(value);
    if (!decoded.ok) return decoded;
    var meta = extractPathMetadata(decoded.text);
    return { ok: true, path: meta.path, body: meta.body, combined: false };
  }

  /* ------------------------------------------------------------------ *
   * 解码输入：支持 `变量名=Base64值` 或仅 Base64 值
   * ------------------------------------------------------------------ */

  function parseEnvInput(raw) {
    var text = String(raw == null ? '' : raw).trim();
    if (!text) return { ok: false, code: 'err.inputRequired' };

    if (/^"([\s\S]*)"$/.test(text) || /^'([\s\S]*)'$/.test(text)) {
      text = text.slice(1, -1).trim();
      if (!text) return { ok: false, code: 'err.inputRequired' };
    }

    var named = text.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(\S[\s\S]*)$/) ||
      text.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*"([\s\S]*)"$/) ||
      text.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s+(\S[\s\S]*)$/);
    if (named) {
      var left = named[1];
      var right = named[2].trim();
      if (left.length <= 128 && right !== '' && (isMountValueLike(right) || isBase64Like(right))) {
        return { ok: true, name: left, value: right };
      }
    }
    return { ok: true, name: '', value: text.replace(/\s+/g, '') };
  }

  /*
   * 若解码正文首行带路径标记（如 `# path: /app/config/application.yml`
   * 或 `path=/app/config/...`），就把它识别为还原出的文件路径。
   */
  function extractPathMetadata(text) {
    var source = String(text == null ? '' : text);
    var match = source.match(/^(?:[ \t]*#?[ \t]*(?:path|file)[ \t]*[:=][ \t]*)(\/[^\r\n]*?)[ \t]*\r?\n/i);
    if (!match) return { path: '', body: source };
    return { path: match[1], body: source.slice(match[0].length) };
  }

  /* ------------------------------------------------------------------ *
   * 密码生成器
   * ------------------------------------------------------------------ */

  var PASSWORD_SETS = {
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lower: 'abcdefghijklmnopqrstuvwxyz',
    digits: '0123456789'
  };
  var DEFAULT_SYMBOLS = '-_';
  var DEFAULT_AMBIGUOUS = 'iIl1l0oO';

  function defaultRandomInt(max) {
    var cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
    if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
      throw new Error('crypto unavailable');
    }
    var limit = Math.floor(0x100000000 / max) * max;
    var buf = new Uint32Array(1);
    do {
      cryptoObj.getRandomValues(buf);
    } while (buf[0] >= limit);
    return buf[0] % max;
  }

  function shuffle(items, randomInt) {
    for (var i = items.length - 1; i > 0; i -= 1) {
      var j = randomInt(i + 1);
      var tmp = items[i];
      items[i] = items[j];
      items[j] = tmp;
    }
    return items;
  }

  function dedupeChars(chars) {
    var seen = {};
    var out = [];
    String(chars == null ? '' : chars).split('').forEach(function (ch) {
      if (ch === '' || seen[ch]) return;
      seen[ch] = true;
      out.push(ch);
    });
    return out;
  }

  function generatePassword(options) {
    var opts = options || {};
    var length = Number(opts.length);
    if (!Number.isInteger(length) || length < 8 || length > 64) {
      return { ok: false, code: 'err.pwdLength' };
    }
    var sets = Array.isArray(opts.sets) ? opts.sets : [];
    var selected = ['upper', 'lower', 'digits', 'symbols'].filter(function (key) {
      return sets.indexOf(key) !== -1;
    });
    if (!selected.length) return { ok: false, code: 'err.pwdSets' };

    var randomInt = typeof opts.randomInt === 'function' ? opts.randomInt : null;
    if (!randomInt) {
      try {
        defaultRandomInt(2);
      } catch (err) {
        return { ok: false, code: 'err.pwdCrypto' };
      }
      randomInt = defaultRandomInt;
    }

    var ambiguous = opts.excludeAmbiguous ? dedupeChars(opts.ambiguous) : [];
    function isAmbiguous(ch) { return ambiguous.indexOf(ch) !== -1; }

    var pools = {};
    var used = [];
    var dropped = [];
    selected.forEach(function (key) {
      var chars = key === 'symbols'
        ? dedupeChars(opts.symbols)
        : PASSWORD_SETS[key].split('');
      chars = chars.filter(function (ch) { return !isAmbiguous(ch); });
      if (chars.length) {
        pools[key] = chars;
        used.push(key);
      } else {
        dropped.push(key);
      }
    });
    if (!used.length) return { ok: false, code: 'err.pwdNoPool', dropped: dropped };

    var all = used.reduce(function (acc, key) { return acc.concat(pools[key]); }, []);
    var chars = [];
    used.forEach(function (key) {
      chars.push(pools[key][randomInt(pools[key].length)]);
    });
    while (chars.length < length) {
      chars.push(all[randomInt(all.length)]);
    }
    shuffle(chars, randomInt);
    return { ok: true, password: chars.join(''), dropped: dropped };
  }

  /* ------------------------------------------------------------------ *
   * Prometheus 分组解析与配置生成
   * ------------------------------------------------------------------ */

  var PROM_GROUPS = [
    { id: 'server', jobName: 'server', defaultPort: 59100 },
    { id: 'kafka', jobName: 'kafka', defaultPort: 59102 },
    { id: 'cadvisor', jobName: 'cadvisor', defaultPort: 59101 }
  ];

  var PROM_KUBERNETES_DEFAULTS = {
    master: 'k8s-master',
    apiPort: '6443',
    metricsPort: '30686',
    tokenFile: '/usr/local/prometheus/privatedeploy_kubernetes_service.token'
  };

  function yamlQuote(value) {
    return JSON.stringify(String(value));
  }

  function parseGroupList(text, defaultPort) {
    var lines = String(text == null ? '' : text).split(/\r?\n/);
    var entries = [];
    var errors = [];
    var duplicates = [];
    var skipped = 0;
    var seen = {};

    lines.forEach(function (raw, index) {
      var lineNo = index + 1;
      var line = raw.trim();
      if (!line) return;

      var parts = line.split(';').map(function (part) { return part.trim(); });
      if (parts.length > 3) {
        errors.push({ line: lineNo, code: 'err.promTooManyFields' });
        return;
      }

      var hostPart = parts[0] || '';
      var name = parts[1] || '';
      var hideRaw = parts[2] || '';

      if (!hostPart) {
        errors.push({ line: lineNo, code: 'err.promHostRequired' });
        return;
      }
      var match = hostPart.match(/^(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)(?::([0-9]{1,5}))?$/);
      if (!match) {
        errors.push({ line: lineNo, code: 'err.promHostInvalid' });
        return;
      }
      var host = match[1];
      var port;
      if (match[2] !== undefined) {
        port = Number(match[2]);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          errors.push({ line: lineNo, code: 'err.promPortInvalid' });
          return;
        }
      } else if (defaultPort) {
        port = defaultPort;
      } else {
        errors.push({ line: lineNo, code: 'err.promPortRequired' });
        return;
      }

      var hidden = false;
      if (hideRaw) {
        if (/^true$/i.test(hideRaw)) {
          hidden = true;
        } else if (!/^false$/i.test(hideRaw)) {
          errors.push({ line: lineNo, code: 'err.promHideInvalid' });
          return;
        }
      }
      if (hidden) {
        skipped += 1;
        return;
      }

      var target = host + ':' + port;
      if (seen[target]) {
        duplicates.push({ line: lineNo, target: target });
        return;
      }
      seen[target] = true;
      entries.push({ target: target, name: name });
    });

    return { entries: entries, errors: errors, duplicates: duplicates, skipped: skipped };
  }

  function renderJobLines(definition, entries) {
    var lines = [];
    lines.push('  - job_name: ' + yamlQuote(definition.jobName));
    lines.push('    static_configs:');

    var unnamed = entries.filter(function (entry) { return !entry.name; });
    var named = entries.filter(function (entry) { return !!entry.name; });

    if (unnamed.length) {
      lines.push('      - targets:');
      unnamed.forEach(function (entry) {
        lines.push('          - ' + yamlQuote(entry.target));
      });
    }
    named.forEach(function (entry) {
      lines.push('      - targets:');
      lines.push('          - ' + yamlQuote(entry.target));
      lines.push('        labels:');
      lines.push('          instance: ' + yamlQuote(entry.name));
    });
    return lines;
  }

  function renderKubernetesJobs(input, errors) {
    var master = String(input.master || '').trim();
    var apiPort = String(input.apiPort || '').trim();
    var metricsPort = String(input.metricsPort || '').trim();
    var tokenFile = String(input.tokenFile || '').trim();
    if (master.includes(':') && !master.startsWith('[')) master = '[' + master + ']';
    if (!/^(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?|\[[0-9a-f:.]*:[0-9a-f:.]*\])$/i.test(master)) {
      errors.push({ field: 'master', code: 'err.promKubernetesHost' });
    } else {
      try { new URL('https://' + master); }
      catch (err) { errors.push({ field: 'master', code: 'err.promKubernetesHost' }); }
    }
    [['apiPort', apiPort], ['metricsPort', metricsPort]].forEach(function (port) {
      if (!/^\d{1,5}$/.test(port[1]) || Number(port[1]) < 1 || Number(port[1]) > 65535) {
        errors.push({ field: port[0], code: 'err.promPortInvalid' });
      }
    });
    if (!tokenFile.startsWith('/') || tokenFile === '/' || /[\x00-\x1f\x7f]/.test(tokenFile)) {
      errors.push({ field: 'tokenFile', code: 'err.promTokenPath' });
    }
    if (errors.length) return [];

    var apiAddress = master + ':' + Number(apiPort);
    var token = yamlQuote(tokenFile);
    return [
      [
        '  - job_name: privatedeploy_kubernetes_metrics',
        '    static_configs:',
        '      - targets:',
        '          - ' + yamlQuote(master + ':' + Number(metricsPort)),
        '        labels:',
        '          origin_prometheus: kubernetes_service'
      ],
      [
        '  - job_name: privatedeploy_kubernetes_service_cadvisor',
        '    scheme: https',
        '    metrics_path: /metrics/cadvisor',
        '    tls_config:',
        '      insecure_skip_verify: true',
        '    bearer_token_file: ' + token,
        '    kubernetes_sd_configs:',
        '      - role: node',
        '        api_server: ' + yamlQuote('https://' + apiAddress),
        '        bearer_token_file: ' + token,
        '        tls_config:',
        '          insecure_skip_verify: true',
        '    relabel_configs:',
        '      - action: labelmap',
        '        regex: __meta_kubernetes_node_label_(.+)',
        '      - target_label: __address__',
        '        replacement: ' + yamlQuote(apiAddress),
        '      - target_label: origin_prometheus',
        '        replacement: kubernetes_service',
        '      - source_labels: [__meta_kubernetes_node_name]',
        '        target_label: __metrics_path__',
        '        replacement: /api/v1/nodes/${1}/proxy/metrics/cadvisor',
        '    metric_relabel_configs:'
      ].concat([['instance', 'node'], ['pod_name', 'pod'], ['container_name', 'container']].flatMap(function (label) {
        return [
          '      - source_labels: [' + label[0] + ']',
          '        separator: ";"',
          '        regex: (.+)',
          '        target_label: ' + label[1],
          '        replacement: $1',
          '        action: replace'
        ];
      }))
    ];
  }

  /*
   * inputs: { server: {enabled, text}, kafka: ..., cadvisor: ..., kubernetes: ... }
   * 返回 { ok, yaml, errors: [{group, line, code}], analyses, jobCount }
   */
  function buildPrometheusYaml(inputs) {
    var analyses = {};
    var errors = [];
    var jobBlocks = [];

    PROM_GROUPS.forEach(function (definition) {
      var input = (inputs && inputs[definition.id]) || {};
      var enabled = !!input.enabled;
      var analysis = enabled
        ? parseGroupList(input.text, definition.defaultPort)
        : { entries: [], errors: [], duplicates: [], skipped: 0 };
      analyses[definition.id] = analysis;
      if (!enabled) return;

      analysis.errors.forEach(function (error) {
        errors.push({ group: definition.id, line: error.line, code: error.code });
      });
      if (analysis.errors.length) return;
      if (!analysis.entries.length) return;
      jobBlocks.push(renderJobLines(definition, analysis.entries));
    });

    var kubernetes = inputs && inputs.kubernetes;
    var kubernetesErrors = [];
    if (kubernetes && kubernetes.enabled) jobBlocks.push.apply(jobBlocks, renderKubernetesJobs(kubernetes, kubernetesErrors));
    analyses.kubernetes = { errors: kubernetesErrors, skipped: 0, duplicates: [] };
    kubernetesErrors.forEach(function (error) {
      errors.push({ group: 'kubernetes', field: error.field, code: error.code });
    });

    if (errors.length) {
      return { ok: false, yaml: '', errors: errors, analyses: analyses, jobCount: jobBlocks.length };
    }
    if (!jobBlocks.length) {
      return { ok: false, yaml: '', errors: [], analyses: analyses, jobCount: 0 };
    }

    var yaml = 'global:\n  scrape_interval: 15s\n\nscrape_configs:\n' +
      jobBlocks.map(function (lines) { return lines.join('\n'); }).join('\n\n') + '\n';
    return { ok: true, yaml: yaml, errors: [], analyses: analyses, jobCount: jobBlocks.length };
  }

  return {
    encodeUtf8Base64: encodeUtf8Base64,
    decodeBase64ToText: decodeBase64ToText,
    formatJsonContent: formatJsonContent,
    envNamePrefix: ENV_NAME_PREFIX,
    buildMountValue: buildMountValue,
    formatMountEntry: formatMountEntry,
    isMountValueLike: isMountValueLike,
    decodeMountValue: decodeMountValue,
    isBase64Like: isBase64Like,
    parseEnvInput: parseEnvInput,
    extractPathMetadata: extractPathMetadata,
    validateFilePath: validateFilePath,
    validateVarName: validateVarName,
    deriveVarName: deriveVarName,
    generatePassword: generatePassword,
    passwordSets: PASSWORD_SETS,
    defaultSymbols: DEFAULT_SYMBOLS,
    defaultAmbiguous: DEFAULT_AMBIGUOUS,
    promGroups: PROM_GROUPS,
    promKubernetesDefaults: PROM_KUBERNETES_DEFAULTS,
    parseGroupList: parseGroupList,
    buildPrometheusYaml: buildPrometheusYaml
  };
});
