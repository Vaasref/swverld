// diff.js — Prompt diff algorithm
// Separated from display for testability. Works in Node.js and browser.

(function(exports) {
  'use strict';

  /**
   * LCS (Longest Common Subsequence) of two arrays.
   * Returns array of {ai, bi} index pairs.
   */
  function lcs(a, b) {
    const m = a.length, n = b.length;
    if (m === 0 || n === 0) return [];
    // Safety cap: skip LCS for very large inputs
    if (m * n > 1000000) return [];

    const dp = [];
    for (let i = 0; i <= m; i++) dp[i] = new Uint16Array(n + 1);
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        if (a[i - 1] === b[j - 1]) dp[i][j] = dp[i - 1][j - 1] + 1;
        else dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
    const result = [];
    let i = m, j = n;
    while (i > 0 && j > 0) {
      if (a[i - 1] === b[j - 1]) {
        result.unshift({ai: i - 1, bi: j - 1});
        i--; j--;
      } else if (dp[i - 1][j] >= dp[i][j - 1]) {
        i--;
      } else {
        j--;
      }
    }

    // Shift each match to the earliest valid position in b.
    // The standard backtrack can match duplicates at late positions;
    // this post-pass pulls them leftward for more intuitive diffs.
    for (let k = 0; k < result.length; k++) {
      const minBi = k === 0 ? 0 : result[k - 1].bi + 1;
      const val = a[result[k].ai];
      for (let bj = minBi; bj < result[k].bi; bj++) {
        if (b[bj] === val) { result[k].bi = bj; break; }
      }
    }

    return result;
  }

  /**
   * Split a string into words and whitespace tokens, preserving everything.
   */
  function tokenize(str) {
    return str.match(/[\w]+|[^\w\s]+|\s+/g) || [];
  }

  /**
   * Merge adjacent string segments and drop empty segments.
   */
  function mergeSegments(segments) {
    const result = [];
    for (const seg of segments) {
      if (typeof seg === 'string') {
        if (seg === '') continue;
        if (result.length > 0 && typeof result[result.length - 1] === 'string') {
          result[result.length - 1] += seg;
        } else {
          result.push(seg);
        }
      } else {
        const hasR = seg.removed != null && seg.removed !== '';
        const hasA = seg.added != null && seg.added !== '';
        if (!hasR && !hasA) continue;
        const clean = {};
        if (hasR) clean.removed = seg.removed;
        if (hasA) clean.added = seg.added;
        result.push(clean);
      }
    }
    return result;
  }

  /**
   * Compute inline word-level diff between two strings.
   * Returns array of segments:
   *   "text"                           — unchanged
   *   {removed: "old"}                 — pure deletion
   *   {added: "new"}                   — pure insertion
   *   {removed: "old", added: "new"}   — replacement
   */
  function diffInline(oldStr, newStr) {
    if (oldStr === newStr) return [oldStr];
    if (!oldStr) return [{added: newStr}];
    if (!newStr) return [{removed: oldStr}];

    const oldToks = tokenize(oldStr);
    const newToks = tokenize(newStr);

    // Guard against very long lines
    if (oldToks.length * newToks.length > 50000) {
      return [{removed: oldStr, added: newStr}];
    }

    const matches = lcs(oldToks, newToks);
    const segments = [];
    let oi = 0, ni = 0;

    for (const {ai, bi} of matches) {
      const rem = oldToks.slice(oi, ai).join('');
      const add = newToks.slice(ni, bi).join('');
      if (rem && add) segments.push({removed: rem, added: add});
      else if (rem) segments.push({removed: rem});
      else if (add) segments.push({added: add});
      segments.push(oldToks[ai]);
      oi = ai + 1;
      ni = bi + 1;
    }
    const rem = oldToks.slice(oi).join('');
    const add = newToks.slice(ni).join('');
    if (rem && add) segments.push({removed: rem, added: add});
    else if (rem) segments.push({removed: rem});
    else if (add) segments.push({added: add});

    return mergeHeavyChanges(mergeSegments(segments));
  }

  /**
   * Merge adjacent change segments that are only separated by
   * whitespace or punctuation (no word characters between them).
   */
  function mergeHeavyChanges(segments) {
    if (segments.length <= 1) return segments;
    const result = [];
    let i = 0;
    while (i < segments.length) {
      if (typeof segments[i] === 'string') {
        result.push(segments[i]);
        i++;
        continue;
      }
      // Start accumulating a change run
      let mergedOld = segments[i].removed || '';
      let mergedNew = segments[i].added || '';
      i++;
      // Keep merging if only spaces/punctuation separate the next change
      while (i < segments.length) {
        if (typeof segments[i] === 'string') {
          // Check if this separator is only whitespace/punctuation
          if (/^[^\w]*$/.test(segments[i]) && i + 1 < segments.length && typeof segments[i + 1] !== 'string') {
            // Absorb separator into both sides, then absorb next change
            mergedOld += segments[i];
            mergedNew += segments[i];
            i++;
            mergedOld += segments[i].removed || '';
            mergedNew += segments[i].added || '';
            i++;
          } else {
            break;
          }
        } else {
          // Two changes back-to-back (no separator)
          mergedOld += segments[i].removed || '';
          mergedNew += segments[i].added || '';
          i++;
        }
      }
      const merged = {};
      if (mergedOld) merged.removed = mergedOld;
      if (mergedNew) merged.added = mergedNew;
      result.push(merged);
    }
    return result;
  }

  /**
   * Find anchor lines using patience-diff strategy.
   * Lines that appear exactly once in both arrays are reliable
   * structural markers for detecting sliding context windows.
   * Returns array of {oi, ni} pairs in sequence order.
   */
  function findAnchors(oldArr, newArr) {
    const oldCounts = new Map();
    const newCounts = new Map();
    for (var line of oldArr) oldCounts.set(line, (oldCounts.get(line) || 0) + 1);
    for (var line of newArr) newCounts.set(line, (newCounts.get(line) || 0) + 1);

    // Build filtered arrays of unique-in-both lines, preserving order
    var fOld = [], fNew = [];
    for (var i = 0; i < oldArr.length; i++) {
      if (oldCounts.get(oldArr[i]) === 1 && newCounts.get(oldArr[i]) === 1) {
        fOld.push({val: oldArr[i], idx: i});
      }
    }
    for (var i = 0; i < newArr.length; i++) {
      if (newCounts.get(newArr[i]) === 1 && oldCounts.get(newArr[i]) === 1) {
        fNew.push({val: newArr[i], idx: i});
      }
    }

    if (fOld.length === 0) return [];

    // LCS on filtered arrays to find the longest matching subsequence
    var matches = lcs(fOld.map(function(f) { return f.val; }),
                      fNew.map(function(f) { return f.val; }));

    return matches.map(function(m) {
      return {oi: fOld[m.ai].idx, ni: fNew[m.bi].idx};
    });
  }

  /**
   * Process a gap between anchors using sequential pairing.
   * Old lines pair with new lines at the same offset; extras are removed/added.
   */
  function processGap(oldArr, newArr, oldStart, oldEnd, newStart, newEnd, prefixLen, lines) {
    var oldGap = oldEnd - oldStart;
    var newGap = newEnd - newStart;
    var pairCount = Math.min(oldGap, newGap);

    for (var i = 0; i < pairCount; i++) {
      var oi = oldStart + i;
      var ni = newStart + i;
      if (oldArr[oi] === newArr[ni]) {
        lines.push({
          type: 'context',
          oldLineNo: prefixLen + oi + 1,
          newLineNo: prefixLen + ni + 1,
          segments: [oldArr[oi]]
        });
      } else {
        lines.push({
          type: 'modified',
          oldLineNo: prefixLen + oi + 1,
          newLineNo: prefixLen + ni + 1,
          segments: diffInline(oldArr[oi], newArr[ni])
        });
      }
    }

    for (var i = pairCount; i < oldGap; i++) {
      lines.push({
        type: 'removed',
        oldLineNo: prefixLen + oldStart + i + 1,
        segments: [{removed: oldArr[oldStart + i]}]
      });
    }

    for (var i = pairCount; i < newGap; i++) {
      lines.push({
        type: 'added',
        newLineNo: prefixLen + newStart + i + 1,
        segments: [{added: newArr[newStart + i]}]
      });
    }
  }

  /**
   * Compute a diff between two prompts.
   * Uses patience-diff anchoring to detect sliding context windows:
   * lines unique in both old and new act as structural anchors,
   * correctly handling full lines removed/added that shift everything.
   * Between anchors, sequential pairing handles word-level modifications.
   *
   * Returns {
   *   commonPrefixLineCount: number,
   *   prefixLines: Array<{type,oldLineNo,newLineNo,segments}>,
   *   lines: Array<{
   *     type: 'context'|'modified'|'removed'|'added',
   *     oldLineNo?: number,   // 1-based line number in old text
   *     newLineNo?: number,   // 1-based line number in new text
   *     segments: Array<string | {removed?, added?}>
   *   }>
   * }
   */
  function computePromptDiff(oldPrompt, newPrompt) {
    if (oldPrompt == null) oldPrompt = '';
    if (newPrompt == null) newPrompt = '';

    const oldLines = oldPrompt.split('\n');
    const newLines = newPrompt.split('\n');

    // Find common prefix at line boundary
    let prefixLen = 0;
    const minLen = Math.min(oldLines.length, newLines.length);
    while (prefixLen < minLen && oldLines[prefixLen] === newLines[prefixLen]) {
      prefixLen++;
    }

    // Build prefix context lines (for comparison mode)
    const prefixLines = [];
    for (let i = 0; i < prefixLen; i++) {
      prefixLines.push({
        type: 'context',
        oldLineNo: i + 1,
        newLineNo: i + 1,
        segments: [oldLines[i]]
      });
    }

    const oldRem = oldLines.slice(prefixLen);
    const newRem = newLines.slice(prefixLen);

    if (oldRem.length === 0 && newRem.length === 0) {
      return {commonPrefixLineCount: prefixLen, prefixLines, lines: []};
    }

    // Patience-diff: use unique-in-both lines as structural anchors
    const anchors = findAnchors(oldRem, newRem);

    const lines = [];
    let oi = 0, ni = 0;

    for (const a of anchors) {
      processGap(oldRem, newRem, oi, a.oi, ni, a.ni, prefixLen, lines);
      lines.push({
        type: 'context',
        oldLineNo: prefixLen + a.oi + 1,
        newLineNo: prefixLen + a.ni + 1,
        segments: [oldRem[a.oi]]
      });
      oi = a.oi + 1;
      ni = a.ni + 1;
    }

    // Process trailing gap after last anchor
    processGap(oldRem, newRem, oi, oldRem.length, ni, newRem.length, prefixLen, lines);

    return {commonPrefixLineCount: prefixLen, prefixLines, lines};
  }

  exports.computePromptDiff = computePromptDiff;
  exports.diffInline = diffInline;
  exports.mergeHeavyChanges = mergeHeavyChanges;
  exports.lcs = lcs;
  exports.findAnchors = findAnchors;
  exports.mergeSegments = mergeSegments;
  exports.tokenize = tokenize;

})(typeof module !== 'undefined' ? module.exports : (window.PromptDiff = {}));
