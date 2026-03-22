// diff_display.js — Renders diff output to HTML
// Separated from algorithm for maintainability.

(function(exports) {
  'use strict';

  function escHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /**
   * Escape and add newline stand-in (↵) for any embedded newlines.
   * (Lines are already split, so this is mostly a safety net.)
   */
  function visAndEsc(s) {
    return escHtml(s).replace(/\n/g, '<span class="diff-nl">\u21B5</span>\n');
  }

  /**
   * Bold stopping strings in already-escaped HTML.
   */
  function boldStopStrings(html, stopStrings) {
    if (!stopStrings || stopStrings.length === 0) return html;
    // Filter and sort longest-first so longer patterns match before substrings
    var filtered = stopStrings.filter(function(s) { return s && s.length > 0; });
    if (filtered.length === 0) return html;
    filtered.sort(function(a, b) { return b.length - a.length; });
    var combined = filtered.map(function(s) {
      return escHtml(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('|');
    var re = new RegExp(combined, 'g');
    return html.replace(re, '<b class="diff-stop-str">$&</b>');
  }

  /**
   * Render one segment to HTML.
   * Segment format: "text" | {removed} | {added} | {removed, added}
   */
  function renderSegment(seg, stopStrings) {
    if (typeof seg === 'string') {
      return boldStopStrings(visAndEsc(seg), stopStrings);
    }
    const hasR = seg.removed != null;
    const hasA = seg.added != null;
    if (hasR && hasA) {
      // Replacement: removed stacked above, added below
      return '<span class="diff-replace">' +
        '<span class="diff-rem-inline">' + boldStopStrings(visAndEsc(seg.removed), stopStrings) + '</span>' +
        '<span class="diff-add-inline">' + boldStopStrings(visAndEsc(seg.added), stopStrings) + '</span>' +
        '</span>';
    }
    if (hasR) {
      return '<span class="diff-rem">' + boldStopStrings(visAndEsc(seg.removed), stopStrings) + '</span>';
    }
    if (hasA) {
      return '<span class="diff-add">' + boldStopStrings(visAndEsc(seg.added), stopStrings) + '</span>';
    }
    return '';
  }

  function renderSegments(segments, stopStrings) {
    return segments.map(function(s) { return renderSegment(s, stopStrings); }).join('');
  }

  function lineNoSpan(line) {
    var n = line.newLineNo || line.oldLineNo || '';
    return '<span class="diff-lineno">' + n + '</span>';
  }

  function renderDiffLine(line, stopStrings) {
    var cls = 'diff-line diff-' + line.type;
    return '<div class="' + cls + '">' +
      lineNoSpan(line) +
      renderSegments(line.segments, stopStrings) +
      '<span class="diff-nl">\u21B5</span></div>';
  }

  function prefixNotice(count) {
    if (count <= 0) return '';
    return '<div class="diff-prefix-notice">\u22EF ' + count +
      ' common prefix line' + (count > 1 ? 's' : '') + ' pruned \u22EF</div>';
  }

  /**
   * Render in "comparison" mode: all lines including prefix, with highlights.
   */
  function renderComparison(diff, stopStrings) {
    var allLines = (diff.prefixLines || []).concat(diff.lines);
    if (allLines.length === 0) {
      return '<div class="diff-identical">Prompts are identical</div>';
    }
    var html = '';
    for (var i = 0; i < allLines.length; i++) {
      html += renderDiffLine(allLines[i], stopStrings);
    }
    return html;
  }

  /**
   * Render in "differences" mode: only changed lines + 1 line context before/after.
   */
  function renderDifferences(diff, stopStrings) {
    var html = prefixNotice(diff.commonPrefixLineCount);
    if (diff.lines.length === 0) {
      return html + '<div class="diff-identical">Prompts are identical</div>';
    }
    // Mark which indices to show
    var show = {};
    for (var i = 0; i < diff.lines.length; i++) {
      if (diff.lines[i].type !== 'context') {
        show[i] = true;
        if (i > 0) show[i - 1] = true;
        if (i < diff.lines.length - 1) show[i + 1] = true;
      }
    }
    var lastShown = -2;
    for (var i = 0; i < diff.lines.length; i++) {
      if (!show[i]) continue;
      if (i > lastShown + 1) {
        html += '<div class="diff-separator">\u22EF</div>';
      }
      html += renderDiffLine(diff.lines[i], stopStrings);
      lastShown = i;
    }
    return html;
  }

  exports.renderComparison = renderComparison;
  exports.renderDifferences = renderDifferences;
  exports.renderSegments = renderSegments;
  exports.renderSegment = renderSegment;
  exports.escHtml = escHtml;

})(typeof module !== 'undefined' ? module.exports : (window.DiffDisplay = {}));
