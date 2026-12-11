/* Syntax checks and formatting for local configuration text. */
(function (global, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./tools-core.js'), require('./config-parsers.js'));
  } else {
    global.ConfigText = factory(global.OpsTools, global.OpsConfigParsers);
  }
})(globalThis, function (tools, parsers) {
  'use strict';

  var closingFor = { '{': '}', '[': ']', '(': ')' };
  var openingFor = { '}': '{', ']': '[', ')': '(' };

  function jsonBrackets(text, missingOpeningBrace) {
    var issues = [];
    var folds = [];
    var handled = new Set();
    var repairs = new Map();
    var stack = [];
    var depths = { '{': [], '[': [], '(': [] };

    function location(point) {
      return { line: point.line, column: point.column, token: point.token };
    }

    function addIssue(reason, point, expected, partner) {
      var issue = { ...location(point), reason: reason };
      if (expected) issue.expected = expected;
      if (partner) issue.related = location(partner);
      issues.push(issue);
      handled.add(point.offset);
      if (partner) handled.add(partner.offset);
      return issue;
    }

    function push(point) {
      depths[point.token].push(stack.length);
      stack.push(point);
    }

    function pop() {
      var point = stack.pop();
      depths[point.token].pop();
      return point;
    }

    var missingRoot;
    if (missingOpeningBrace) {
      var root = { line: 1, column: 1, offset: -1, token: '{' };
      missingRoot = addIssue('missingOpening', root);
      push(root);
    }

    function pair(opening, closing, balanced) {
      if (opening.offset < 0) {
        missingRoot.related = location(closing);
      } else if (opening.token === '(') {
        addIssue('jsonParentheses', opening, null, closing);
      } else if (balanced && closing.line > opening.line) {
        var from = opening.offset + 1;
        var to = closing.offset;
        var lineStart = to - closing.column + 1;
        if (/^[ \t]*$/.test(text.slice(lineStart, to))) {
          // Keep a closing bracket on its original line when it starts that line.
          to = lineStart - (text.slice(lineStart - 2, lineStart) === '\r\n' ? 2 : 1);
        }
        if (from < to) folds.push({ line: opening.line, from: from, to: to });
      }
    }

    function accept(point) {
      if (point.token === '(' || point.token === ')') repairs.set(point.offset, ' ');
      if (closingFor[point.token]) {
        push(point);
        return;
      }

      var openingToken = openingFor[point.token];
      var depth = depths[openingToken].at(-1);
      if (!stack.length || (point.token === ')' && depth === undefined)) {
        addIssue('unmatchedClosing', point, openingToken);
        repairs.set(point.offset, ' ');
      } else if (depth === undefined) {
        var opening = pop();
        var expected = closingFor[opening.token];
        addIssue('wrongClosing', point, expected, opening);
        repairs.set(point.offset, expected === ')' ? ' ' : expected);
      } else {
        var balanced = depth === stack.length - 1;
        while (stack.length - 1 > depth) {
          var unclosed = pop();
          addIssue('unclosedBefore', unclosed, closingFor[unclosed.token], point);
        }
        pair(pop(), point, balanced);
      }
    }

    var scanner = parsers.scanJson(text, true);
    var tokenKind = parsers.SyntaxKind;
    for (var kind = scanner.scan(); kind !== tokenKind.EOF; kind = scanner.scan()) {
      var offset = scanner.getTokenOffset();
      var line = scanner.getTokenStartLine() + 1;
      var column = scanner.getTokenStartCharacter() + 1;
      var token = text[offset];
      // The scanner skips strings and comments. Parentheses are part of unknown tokens in JSON.
      if (kind === tokenKind.Unknown) {
        var value = scanner.getTokenValue();
        for (var match of value.matchAll(/[()]/g)) {
          accept({ line: line, column: column + match.index, offset: offset + match.index, token: match[0] });
        }
      } else if (closingFor[token] || openingFor[token]) {
        accept({ line: line, column: column, offset: offset, token: token });
      }
    }

    stack.forEach(function (point) {
      if (point.offset >= 0) addIssue('unclosedBracket', point, closingFor[point.token]);
    });
    return { issues: issues, folds: folds, handled: handled, repairs: repairs };
  }

  function invalidSyntax(format, positions) {
    positions.sort(function (a, b) { return a.line - b.line || a.column - b.column; });
    var issues = positions.filter(function (position, index) {
      var previous = positions[index - 1];
      return !previous || position.line !== previous.line || position.column !== previous.column;
    });
    return { format: format, ok: false, code: 'invalid', issues: issues, ...issues[0] };
  }

  function jsonErrorPosition(error, text) {
    var lineColumn = /\bline (\d+)\s*,?\s*column (\d+)/i.exec(error.message);
    if (lineColumn) return { line: Number(lineColumn[1]), column: Number(lineColumn[2]) };
    var offset = /\bposition (\d+)/i.exec(error.message);
    var index = offset ? Number(offset[1]) : /unexpected end/i.test(error.message) ? text.length : undefined;
    if (index === undefined) return;
    var lines = text.slice(0, index).split(/\r\n?|\n/);
    return { line: lines.length, column: lines[lines.length - 1].length + 1 };
  }

  function invalidJson(text, error, missingOpeningBrace) {
    var brackets = jsonBrackets(text, missingOpeningBrace);
    var positions = brackets.issues.slice();
    // Recover known bracket errors in the parser input so it can locate later syntax errors.
    var source = text;
    if (brackets.repairs.size) {
      var characters = source.split('');
      brackets.repairs.forEach(function (token, offset) { characters[offset] = token; });
      source = characters.join('');
    }
    if (missingOpeningBrace) source = '{\n' + source;
    var lineOffset = missingOpeningBrace ? 0 : 1;
    // The visitor can resume after a syntax error and report later locations.
    try {
      parsers.visitJson(source, {
        onError: function (errorCode, offset, _length, line, column) {
          var originalOffset = missingOpeningBrace ? offset - 2 : offset;
          if (brackets.handled.has(originalOffset)) return;
          if (brackets.issues.length && (errorCode === parsers.ParseErrorCode.CloseBraceExpected ||
              errorCode === parsers.ParseErrorCode.CloseBracketExpected)) return;
          positions.push({ line: line + lineOffset, column: column + 1 });
        }
      }, { disallowComments: true, allowTrailingComma: false });
    } catch (_) {}
    if (!positions.length) {
      var position = jsonErrorPosition(error, text);
      if (position) positions.push(position);
    }
    return invalidSyntax('JSON', positions);
  }

  function inspectJson(text, formatOutput) {
    try {
      JSON.parse(text);
    } catch (error) {
      return { error: error };
    }
    var result = { format: 'JSON', ok: true };
    if (formatOutput) result.text = tools.formatJsonContent(text.trim());
    return result;
  }

  function preserveNumericLiterals(tags) {
    return tags.map(function (tag) {
      if (!['tag:yaml.org,2002:int', 'tag:yaml.org,2002:float'].includes(tag.tag)) return tag;
      return { ...tag, stringify: function (node, context) {
        return node.source ?? (tag.stringify ? tag.stringify(node, context) : String(node.value));
      } };
    });
  }

  function inspectYaml(text, formatOutput) {
    var yamlMarker = /^[ \t]*(?:%YAML\b|%TAG\b|---(?=\s|$)|[-?][ \t]+|\S[^\r\n]*:(?=[ \t\r]|$))/m;
    var recognizable = yamlMarker.test(text);
    var lineCounter = new parsers.LineCounter();
    var documents;
    try {
      documents = parsers.parseAllDocuments(text, {
        lineCounter: lineCounter,
        prettyErrors: false,
        intAsBigInt: true,
        customTags: formatOutput ? preserveNumericLiterals : undefined
      });
    } catch (_) {
      return recognizable ? { format: 'YAML', ok: false, code: 'invalid' } : null;
    }

    if (!recognizable && !documents.some(function (doc) { return parsers.isCollection(doc.contents); })) return null;
    var offsets = [];
    for (var doc of documents) {
      doc.errors.forEach(function (error) { offsets.push(error.pos[0]); });
      var anchors = new Set();
      parsers.visit(doc, function (_, node) {
        if (node?.anchor) anchors.add(node.anchor);
        if (parsers.isAlias(node) && !anchors.has(node.source)) {
          offsets.push(node.range[0]);
        }
      });
    }
    if (offsets.length) return invalidSyntax('YAML', offsets.map(function (offset) {
      var position = lineCounter.linePos(offset);
      return { line: position.line, column: position.col };
    }));

    var result = { format: 'YAML', ok: true };
    if (formatOutput) {
      try {
        result.text = documents.length
          ? documents.map(function (doc) { return doc.toString({ indent: 2, lineWidth: 0 }); }).join('')
          : text;
      } catch (_) {
        return { format: 'YAML', ok: false, code: 'formatFailed' };
      }
    }
    return result;
  }

  function inspect(value, formatOutput) {
    var text = value.replace(/^\uFEFF/, '');
    if (!text.trim()) return { format: '', ok: false, code: 'empty' };

    var json = inspectJson(text, formatOutput);
    if (json.ok) return json;
    var first = /^[ \t\r\n]*(\S)/.exec(text)?.[1];
    var flow = first === '{' || first === '[';
    var structure = /^[ \t\r\n]*(?:[\[\]{}()"\d-]|true\b|false\b|null\b)/.test(text) ? text.replace(
      /"(?:[^"\\]|\\.)*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null)\b/g, ''
    ) : '';
    var jsonShape = /^[ \t\r\n{}\[\]():,]*$/.test(structure);
    // Keep JSON-shaped text such as {"key": 1,} in the JSON validator.
    if (jsonShape && '{}[]()'.includes(first)) return invalidJson(text, json.error);
    var yamlResult = inspectYaml(text, formatOutput);
    if (yamlResult?.ok) return yamlResult;
    // A quoted property and a surplus closing brace can identify a JSON object missing its opening brace.
    if (first === '"' && jsonShape && /^[ \t\r\n]*:/.test(structure) &&
        structure.split('}').length > structure.split('{').length) {
      return invalidJson(text, json.error, true);
    }
    if (yamlResult) return yamlResult;
    if (flow || (jsonShape && /[}\])]/.test(structure))) return invalidJson(text, json.error);
    return { format: '', ok: false, code: 'unsupported' };
  }

  return {
    inspect: inspect,
    jsonFolds: function (text) { return jsonBrackets(text).folds; }
  };
});
