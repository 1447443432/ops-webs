/* Fullscreen configuration editor. The textarea remains the source for encoding and copying. */
(function (global) {
  'use strict';

  var cm = global.OpsConfigEditor;
  var setErrorPoints = cm.StateEffect.define();
  var errorPoints = cm.StateField.define({
    create: function () { return []; },
    update: function (points, transaction) {
      var update = transaction.effects.find(function (effect) { return effect.is(setErrorPoints); });
      return update ? update.value : transaction.docChanged ? [] : points;
    }
  });

  var errorRow = cm.Decoration.line({ class: 'config-code-error' });
  var errorToken = cm.Decoration.mark({ class: 'config-code-error-token' });
  var errorNumber = new (class extends cm.GutterMarker {
    constructor() {
      super();
      this.elementClass = 'config-code-error-number';
    }
  })();

  function errorRows(state, marker) {
    return Array.from(new Set(state.field(errorPoints).map(function (point) { return point.line; })))
      .filter(function (line) { return line > 0 && line <= state.doc.lines; })
      .map(function (line) { return marker.range(state.doc.line(line).from); });
  }

  var diagnosticExtensions = [
    errorPoints,
    cm.EditorView.decorations.compute(['doc', errorPoints], function (state) {
      var decorations = errorRows(state, errorRow);
      for (var point of state.field(errorPoints)) {
        if (!point.token || point.line < 1 || point.line > state.doc.lines) continue;
        var line = state.doc.line(point.line);
        var offset = line.from + point.column - 1;
        if (offset < line.to && state.sliceDoc(offset, offset + 1) === point.token) {
          decorations.push(errorToken.range(offset, offset + 1));
        }
      }
      return cm.Decoration.set(decorations, true);
    }),
    cm.gutterLineClass.compute(['doc', errorPoints], function (state) {
      return cm.RangeSet.of(errorRows(state, errorNumber), true);
    })
  ];

  function foldRanges(doc) {
    var ranges = new Map();
    for (var range of global.ConfigText.jsonFolds(doc.toString())) {
      var existing = ranges.get(range.line);
      if (!existing || range.from < existing.from) ranges.set(range.line, range);
    }
    return ranges;
  }

  var folds = cm.StateField.define({
    create: function (state) { return foldRanges(state.doc); },
    update: function (ranges, transaction) {
      return transaction.docChanged ? foldRanges(transaction.newDoc) : ranges;
    }
  });

  function jsonFolding(t) {
    return [
      folds,
      cm.foldService.of(function (state, from) {
        return state.field(folds).get(state.doc.lineAt(from).number) || null;
      }),
      cm.foldGutter({
        markerDOM: function (expanded) {
          var button = document.createElement('button');
          button.type = 'button';
          button.className = 'config-fold-toggle';
          button.textContent = expanded ? '▾' : '▸';
          button.title = t(expanded ? 'config.fold' : 'config.unfold');
          button.setAttribute('aria-label', button.title);
          button.setAttribute('aria-expanded', String(expanded));
          return button;
        }
      }),
      cm.EditorState.transactionExtender.of(function (transaction) {
        if (!transaction.docChanged) return null;
        var state = transaction.state;
        var effects = [];
        cm.foldedRanges(state).between(0, state.doc.length, function (from, to) {
          var range = state.field(folds).get(state.doc.lineAt(from).number);
          if (range?.from !== from || range?.to !== to) effects.push(cm.unfoldEffect.of({ from: from, to: to }));
        });
        return effects.length ? { effects: effects } : null;
      })
    ];
  }

  global.mountConfigEditor = function (area, field, initialFormat, t) {
    var container = document.createElement('div');
    container.className = 'config-code-editor' + (field.readOnly ? ' is-readonly' : '');
    var focused = field === document.activeElement;
    var scrollTop = field.scrollTop;
    var applying = false;
    var format = initialFormat;
    var folding = new cm.Compartment();
    var foldingExtension = jsonFolding(t);
    field.after(container);
    field.hidden = true;

    var view = new cm.EditorView({
      parent: container,
      state: cm.EditorState.create({
        doc: field.value,
        selection: { anchor: field.selectionStart, head: field.selectionEnd },
        extensions: [
          cm.lineNumbers(), folding.of(foldingExtension), diagnosticExtensions,
          cm.EditorView.lineWrapping, cm.EditorState.tabSize.of(2),
          cm.EditorState.readOnly.of(field.readOnly), cm.EditorView.editable.of(!field.readOnly),
          cm.placeholder(field.placeholder), cm.history(),
          cm.keymap.of([...cm.foldKeymap, ...cm.defaultKeymap, ...cm.historyKeymap]),
          cm.EditorView.contentAttributes.of({
            'aria-labelledby': area.getAttribute('aria-labelledby'),
            'aria-describedby': field.getAttribute('aria-describedby')
          }),
          cm.EditorView.updateListener.of(function (update) {
            if (!update.docChanged || applying) return;
            field.value = update.state.doc.toString();
            var paste = update.transactions.some(function (transaction) { return transaction.isUserEvent('input.paste'); });
            queueMicrotask(function () {
              field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: paste ? 'insertFromPaste' : 'insertText' }));
            });
          })
        ]
      })
    });
    view.scrollDOM.scrollTop = scrollTop;
    if (focused) view.focus();

    return {
      sync: function (nextFormat, points) {
        var effects = [setErrorPoints.of(points)];
        if (format !== nextFormat) {
          format = nextFormat;
          effects.push(folding.reconfigure(format === 'JSON' ? foldingExtension : []));
        }
        var changes = view.state.doc.toString() === field.value ? undefined
          : { from: 0, to: view.state.doc.length, insert: field.value };
        applying = true;
        try {
          view.dispatch({ changes: changes, effects: effects });
        } finally {
          applying = false;
        }
      },
      revealLine: function (line, column) {
        if (line < 1 || line > view.state.doc.lines) return;
        var row = view.state.doc.line(line);
        var offset = Math.min(row.to, row.from + (column || 1) - 1);
        var effects = [cm.EditorView.scrollIntoView(offset)];
        cm.foldedRanges(view.state).between(offset, offset, function (from, to) {
          effects.push(cm.unfoldEffect.of({ from: from, to: to }));
        });
        view.dispatch({ effects: effects });
      },
      close: function () {
        var selection = view.state.selection.main;
        view.destroy();
        container.remove();
        field.hidden = false;
        field.setSelectionRange(selection.from, selection.to);
        field.scrollTop = scrollTop;
      }
    };
  };
})(globalThis);
