// diff_test.js — Node.js tests for diff.js
// Run: node static/diff_test.js

const diff = require('./diff.js');

let tests = 0, passed = 0, failed = 0;

function assert(cond, msg) {
  tests++;
  if (cond) { passed++; console.log('  \u2713', msg); }
  else { failed++; console.error('  \u2717 FAIL:', msg); }
}

function assertEq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  tests++;
  if (a === e) { passed++; console.log('  \u2713', msg); }
  else { failed++; console.error('  \u2717 FAIL:', msg, '\n    exp:', e, '\n    got:', a); }
}

function hasNoFalseChanges(result) {
  for (const line of result.lines) {
    if (line.type === 'context') {
      for (const seg of line.segments) {
        if (typeof seg !== 'string') return false;
      }
    }
  }
  return true;
}

// =========================================================
console.log('\n=== Identical prompts ===');
{
  const r = diff.computePromptDiff('hello\nworld', 'hello\nworld');
  assert(r.commonPrefixLineCount === 2, 'prefix = 2');
  assert(r.lines.length === 0, 'no diff lines');
}

// =========================================================
console.log('\n=== Empty inputs ===');
{
  const r = diff.computePromptDiff('', '');
  assert(r.lines.length === 0, 'empty strings: no diff');
}
{
  const r = diff.computePromptDiff(null, null);
  assert(r.lines.length === 0, 'null inputs: no diff');
}
{
  const r = diff.computePromptDiff(null, 'hello');
  assert(r.lines.length === 1, 'null→text: 1 diff line');
  assert(r.lines[0].type === 'modified' || r.lines[0].type === 'added', 'null→text: added or modified');
}

// =========================================================
console.log('\n=== Addition at end ===');
{
  const r = diff.computePromptDiff('line1\nline2', 'line1\nline2\nline3');
  assert(r.commonPrefixLineCount === 2, 'prefix = 2');
  assert(r.lines.length === 1, 'one diff line');
  assert(r.lines[0].type === 'added', 'type = added');
  assertEq(r.lines[0].segments, [{added: 'line3'}], 'segments');
}

// =========================================================
console.log('\n=== Removal at end ===');
{
  const r = diff.computePromptDiff('line1\nline2\nline3', 'line1\nline2');
  assert(r.commonPrefixLineCount === 2, 'prefix = 2');
  assert(r.lines.length === 1, 'one diff line');
  assert(r.lines[0].type === 'removed', 'type = removed');
  assertEq(r.lines[0].segments, [{removed: 'line3'}], 'segments');
}

// =========================================================
console.log('\n=== Single-line modification (word diff) ===');
{
  const r = diff.computePromptDiff('hello world', 'hello earth');
  assert(r.commonPrefixLineCount === 0, 'prefix = 0');
  assert(r.lines.length === 1, 'one diff line');
  assert(r.lines[0].type === 'modified', 'type = modified');
  const segs = r.lines[0].segments;
  assert(segs.some(s => typeof s === 'string' && s.includes('hello')), '"hello" is context');
  assert(segs.some(s => typeof s === 'object' && s.removed === 'world' && s.added === 'earth'), 'world\u2192earth');
}

// =========================================================
console.log('\n=== Exactly one word changes — no false positives ===');
{
  const r = diff.computePromptDiff('the cat sat on the mat', 'the dog sat on the mat');
  assert(r.lines.length === 1, 'one changed line');
  const segs = r.lines[0].segments;
  let changeCount = 0;
  for (const s of segs) { if (typeof s === 'object') changeCount++; }
  assert(changeCount === 1, 'exactly 1 change segment');
  const c = segs.find(s => typeof s === 'object');
  assert(c.removed === 'cat' && c.added === 'dog', 'cat\u2192dog');
}

// =========================================================
console.log('\n=== Multiple changes but at threshold — no merge ===');
{
  // 2 changes of 5 chars in 30 total = exactly 1/3 → no merge (threshold is >1/3)
  const r = diff.computePromptDiff('alpha bravo charlie delta echo',
                                    'alpha BRAVO charlie DELTA echo');
  const segs = r.lines[0].segments;
  const textParts = segs.filter(s => typeof s === 'string').join('');
  assert(textParts.includes('alpha'), 'alpha preserved');
  assert(textParts.includes('charlie'), 'charlie preserved');
  assert(textParts.includes('echo'), 'echo preserved');
  const changes = segs.filter(s => typeof s === 'object');
  assert(changes.length === 2, '2 separate changes (at threshold, no merge)');
  assert(changes[0].removed === 'bravo' && changes[0].added === 'BRAVO', 'bravo→BRAVO');
  assert(changes[1].removed === 'delta' && changes[1].added === 'DELTA', 'delta→DELTA');
}

// =========================================================
console.log('\n=== Multi-line with common prefix ===');
{
  const old_ = 'system: you are helpful\nuser: what is 2+2?\nassistant: 4';
  const new_ = 'system: you are helpful\nuser: what is 2+2?\nassistant: 4\nuser: what is 3+3?';
  const r = diff.computePromptDiff(old_, new_);
  assert(r.commonPrefixLineCount === 3, 'prefix = 3');
  assert(r.lines.length === 1, 'one diff line');
  assert(r.lines[0].type === 'added', 'type = added');
}

// =========================================================
console.log('\n=== Middle line changes ===');
{
  const old_ = 'a\nb\nc\nd\ne';
  const new_ = 'a\nb\nx\nd\ne';
  const r = diff.computePromptDiff(old_, new_);
  assert(r.commonPrefixLineCount === 2, 'prefix = 2 (a, b)');
  // Remaining: old=[c,d,e] new=[x,d,e] → sequential: c↔x, d↔d, e↔e
  assert(r.lines.length === 3, '3 diff lines');
  assert(r.lines[0].type === 'modified', 'c\u2192x = modified');
  assert(r.lines[1].type === 'context', 'd = context');
  assert(r.lines[2].type === 'context', 'e = context');
  assert(hasNoFalseChanges(r), 'no false changes in context lines');
}

// =========================================================
console.log('\n=== Completely different prompts ===');
{
  const r = diff.computePromptDiff('abc\ndef', 'xyz\nuvw');
  assert(r.commonPrefixLineCount === 0, 'no prefix');
  assert(r.lines.length === 2, 'two diff lines');
  assert(r.lines[0].type === 'modified', 'first = modified');
  assert(r.lines[1].type === 'modified', 'second = modified');
}

// =========================================================
console.log('\n=== Inline diff: pure insertion ===');
{
  const segs = diff.diffInline('hello world', 'hello beautiful world');
  assert(segs.some(s => typeof s === 'string' && s.includes('hello')), 'hello context');
  assert(segs.some(s => typeof s === 'string' && s.includes('world')), 'world context');
  assert(segs.some(s => typeof s === 'object' && s.added != null && !s.removed), 'has pure add');
}

// =========================================================
console.log('\n=== Inline diff: pure removal ===');
{
  const segs = diff.diffInline('hello beautiful world', 'hello world');
  assert(segs.some(s => typeof s === 'string' && s.includes('hello')), 'hello context');
  assert(segs.some(s => typeof s === 'string' && s.includes('world')), 'world context');
  assert(segs.some(s => typeof s === 'object' && s.removed != null && !s.added), 'has pure remove');
}

// =========================================================
console.log('\n=== Inline diff: identical ===');
{
  const segs = diff.diffInline('same text here', 'same text here');
  assert(segs.length === 1 && segs[0] === 'same text here', 'single unchanged string');
}

// =========================================================
console.log('\n=== Inline diff: empty inputs ===');
{
  assertEq(diff.diffInline('', ''), [''], 'both empty');
  assertEq(diff.diffInline('', 'hello'), [{added: 'hello'}], 'empty\u2192text');
  assertEq(diff.diffInline('hello', ''), [{removed: 'hello'}], 'text\u2192empty');
}

// =========================================================
console.log('\n=== mergeSegments ===');
{
  assertEq(diff.mergeSegments(['a', 'b', '', 'c']), ['abc'], 'merge adjacent strings');
  assertEq(diff.mergeSegments(['a', {removed: 'x'}, 'b']),
           ['a', {removed: 'x'}, 'b'], 'keep objects between strings');
  assertEq(diff.mergeSegments([{removed: '', added: ''}]),
           [], 'drop empty change');
}

// =========================================================
console.log('\n=== Large common prefix ===');
{
  const prefix = Array.from({length: 100}, (_, i) => 'line ' + i).join('\n');
  const old_ = prefix + '\nold tail';
  const new_ = prefix + '\nnew tail';
  const r = diff.computePromptDiff(old_, new_);
  assert(r.commonPrefixLineCount === 100, 'prefix = 100');
  assert(r.lines.length === 1, 'one diff line');
  assert(r.lines[0].type === 'modified', 'type = modified');
}

// =========================================================
console.log('\n=== Delete + Insert unpaired (more deletes) ===');
{
  const r = diff.computePromptDiff('a\nb\nc', 'a\nx');
  assert(r.commonPrefixLineCount === 1, 'prefix = 1');
  // old rem: [b, c], new rem: [x]
  // 1 pair + 1 remaining delete
  assert(r.lines.length === 2, '2 diff lines');
  assert(r.lines[0].type === 'modified', 'pair = modified');
  assert(r.lines[1].type === 'removed', 'extra = removed');
}

// =========================================================
console.log('\n=== Delete + Insert unpaired (more inserts) ===');
{
  const r = diff.computePromptDiff('a\nb', 'a\nx\ny\nz');
  assert(r.commonPrefixLineCount === 1, 'prefix = 1');
  // old rem: [b], new rem: [x, y, z]
  // 1 pair + 2 remaining inserts
  assert(r.lines.length === 3, '3 diff lines');
  assert(r.lines[0].type === 'modified', 'pair = modified');
  assert(r.lines[1].type === 'added', 'extra1 = added');
  assert(r.lines[2].type === 'added', 'extra2 = added');
}

// =========================================================
console.log('\n=== No false positives: identical multi-line ===');
{
  const text = 'The quick brown fox\njumped over\nthe lazy dog\nand went home';
  const r = diff.computePromptDiff(text, text);
  assert(r.commonPrefixLineCount === 4, 'all lines are prefix');
  assert(r.lines.length === 0, 'zero diff lines');
}

// =========================================================
console.log('\n=== Realistic LLM prompt growth ===');
{
  const base = 'System: You are a helpful assistant.\nUser: Tell me about cats.\nAssistant: Cats are wonderful pets.';
  const grown = base + '\nUser: What do they eat?\nAssistant:';
  const r = diff.computePromptDiff(base, grown);
  assert(r.commonPrefixLineCount === 3, 'prefix = 3 (original conversation)');
  assert(r.lines.length === 2, '2 new lines added');
  assert(r.lines[0].type === 'added', 'first new line added');
  assert(r.lines[1].type === 'added', 'second new line added');
  assert(hasNoFalseChanges(r), 'no false changes');
}

// =========================================================
console.log('\n=== tokenize preserves all characters ===');
{
  const input = '  hello   world  ';
  const tokens = diff.tokenize(input);
  assert(tokens.join('') === input, 'round-trip preserves input');
}
{
  const input = 'no-spaces';
  const tokens = diff.tokenize(input);
  assertEq(tokens, ['no', '-', 'spaces'], 'hyphen splits');
  assert(tokens.join('') === input, 'round-trip no-spaces');
}
{
  const input = 'hello, world.';
  const tokens = diff.tokenize(input);
  assert(tokens.join('') === input, 'round-trip with punctuation');
  assert(tokens.includes(','), 'comma is separate token');
  assert(tokens.includes('.'), 'dot is separate token');
  assert(tokens.includes('hello'), 'word without punctuation');
}

// =========================================================
console.log('\n=== Punctuation not part of words ===');
{
  // "word" vs "word," should not flag the word as changed
  const segs = diff.diffInline('hello world', 'hello world,');
  const changes = segs.filter(s => typeof s === 'object');
  assert(changes.length === 1, 'one change');
  assert(changes[0].added === ',', 'only comma added');
  assert(!changes[0].removed, 'nothing removed');
}
{
  // "word." vs "word" — only dot removed
  const segs = diff.diffInline('end.', 'end');
  const changes = segs.filter(s => typeof s === 'object');
  assert(changes.length === 1, 'one change');
  assert(changes[0].removed === '.', 'only dot removed');
  assert(!changes[0].added, 'nothing added');
}

// =========================================================
console.log('\n=== LLM prompt: response fills in + new turn (patience-diff anchoring) ===');
{
  // Old prompt ends with bare "Assistant:" waiting for a response.
  // New prompt has the response filled in plus a new user turn + "Assistant:" again.
  // With patience-diff, "Assistant:" (unique in both) is anchored as context,
  // and the new content lines are shown as insertions before it.
  const prefix = '<|start_of_role|>system<|end_of_role|>\nYou are helpful.\n<|start_of_role|>user<|end_of_role|>\nUser: Tell me a story.\n<|start_of_role|>assistant<|end_of_role|>';
  const old_ = prefix + '\nAssistant:';
  const new_ = prefix + '\nAssistant: There once was a dog named Max.\n\nMax loved treats.\n<|start_of_role|>user<|end_of_role|>\nUser: Describe Max in 3 words.\n<|start_of_role|>assistant<|end_of_role|>\nAssistant:';

  const r = diff.computePromptDiff(old_, new_);
  assert(r.commonPrefixLineCount === 5, 'prefix = 5 (system/user/assistant role tags)');

  // New content lines should be added before the anchor
  const addedLines = r.lines.filter(l => l.type === 'added');
  assert(addedLines.length === 6, '6 new content lines added');
  assert(addedLines[0].segments[0].added === 'Assistant: There once was a dog named Max.',
    'first added line is the response');

  // "Assistant:" is anchored as context (last line)
  const lastLine = r.lines[r.lines.length - 1];
  assert(lastLine.type === 'context', '"Assistant:" anchored as context');
  assert(lastLine.segments[0] === 'Assistant:', '"Assistant:" text preserved');
}

// =========================================================
console.log('\n=== prefixLines returned for comparison mode ===');
{
  const r = diff.computePromptDiff('a\nb\nc', 'a\nb\nx');
  assert(r.prefixLines.length === 2, 'prefixLines has 2 entries');
  assert(r.prefixLines[0].type === 'context', 'prefixLine 0 is context');
  assert(r.prefixLines[0].segments[0] === 'a', 'prefixLine 0 text = "a"');
  assert(r.prefixLines[1].segments[0] === 'b', 'prefixLine 1 text = "b"');
  assert(r.prefixLines[0].oldLineNo === 1, 'prefixLine 0 lineNo = 1');
  assert(r.prefixLines[1].newLineNo === 2, 'prefixLine 1 lineNo = 2');
}

// =========================================================
console.log('\n=== prefixLines empty when no prefix ===');
{
  const r = diff.computePromptDiff('abc', 'xyz');
  assert(r.prefixLines.length === 0, 'no prefix lines');
}

// =========================================================
console.log('\n=== Merge across punctuation/space: green bottle → blue car ===');
{
  const segs = diff.diffInline('He quickly took the green bottle.', 'He carefully took the blue car.');
  // "quickly"→"carefully" is one change, "green bottle"→"blue car" merged (space-separated changes)
  const changes = segs.filter(s => typeof s === 'object');
  assert(changes.length === 2, '2 change blobs (word-separated stay separate)');
  assert(changes[0].removed === 'quickly' && changes[0].added === 'carefully', 'quickly→carefully');
  assert(changes[1].removed === 'green bottle' && changes[1].added === 'blue car', 'green bottle→blue car (merged across space)');
  assert(segs[0] === 'He ', '"He " unchanged');
  assert(segs.includes(' took the '), '" took the " unchanged');
  assert(segs.some(s => typeof s === 'string' && s === '.'), '"." unchanged');
}

// =========================================================
console.log('\n=== Single change stays as-is ===');
{
  const segs = diff.diffInline('the cat sat on the mat', 'the dog sat on the mat');
  const changes = segs.filter(s => typeof s === 'object');
  assert(changes.length === 1, 'still 1 change');
  assert(changes[0].removed === 'cat' && changes[0].added === 'dog', 'cat→dog');
}

// =========================================================
console.log('\n=== Word-separated changes stay separate ===');
{
  const segs = diff.diffInline(
    'xxxx yyyy a zzzz wwww vvvv',
    'xxxx yyyy A zzzz wwww vvvv'
  );
  const changes = segs.filter(s => typeof s === 'object');
  assert(changes.length === 1, 'single change stays');
  assert(changes[0].removed === 'a' && changes[0].added === 'A', 'a→A');
}

// =========================================================
console.log('\n=== All words change → merged across spaces ===');
{
  const segs = diff.diffInline('aaa bbb ccc', 'xxx yyy zzz');
  const changes = segs.filter(s => typeof s === 'object');
  assert(changes.length === 1, 'all merged into 1 block');
  assert(changes[0].removed === 'aaa bbb ccc', 'removed is full old text');
  assert(changes[0].added === 'xxx yyy zzz', 'added is full new text');
}

// =========================================================
// SLIDING CONTEXT WINDOW TESTS
// =========================================================
console.log('\n=== Sliding window: first message removed, new one added ===');
{
  const old_ = 'System: helpful\nUser: Q1\nAssistant: A1\nUser: Q2';
  const new_ = 'User: Q1\nAssistant: A1\nUser: Q2\nAssistant: A2\nUser: Q3';
  const r = diff.computePromptDiff(old_, new_);
  assert(r.commonPrefixLineCount === 0, 'no prefix (first lines differ)');
  // "System: helpful" should be removed, shared lines are context
  assert(r.lines[0].type === 'removed', '"System: helpful" removed');
  assert(r.lines[0].segments[0].removed === 'System: helpful', 'removed text correct');
  const ctx = r.lines.filter(l => l.type === 'context');
  assert(ctx.length === 3, '3 shared lines detected as context');
  assert(ctx[0].segments[0] === 'User: Q1', 'Q1 context');
  assert(ctx[1].segments[0] === 'Assistant: A1', 'A1 context');
  assert(ctx[2].segments[0] === 'User: Q2', 'Q2 context');
  const added = r.lines.filter(l => l.type === 'added');
  assert(added.length === 2, '2 new lines added');
  assert(added[0].segments[0].added === 'Assistant: A2', 'A2 added');
  assert(added[1].segments[0].added === 'User: Q3', 'Q3 added');
}

// =========================================================
console.log('\n=== Sliding window: multiple messages removed from start ===');
{
  const old_ = 'M1\nM2\nM3\nM4\nM5';
  const new_ = 'M3\nM4\nM5\nM6\nM7';
  const r = diff.computePromptDiff(old_, new_);
  const removed = r.lines.filter(l => l.type === 'removed');
  assert(removed.length === 2, '2 messages removed from start');
  assert(removed[0].segments[0].removed === 'M1', 'M1 removed');
  assert(removed[1].segments[0].removed === 'M2', 'M2 removed');
  const ctx = r.lines.filter(l => l.type === 'context');
  assert(ctx.length === 3, '3 shared messages detected as context');
  const added = r.lines.filter(l => l.type === 'added');
  assert(added.length === 2, '2 new messages added at end');
}

// =========================================================
console.log('\n=== Sliding window: message removed from middle ===');
{
  const old_ = 'A\nB\nC\nD\nE';
  const new_ = 'A\nB\nD\nE';
  const r = diff.computePromptDiff(old_, new_);
  assert(r.commonPrefixLineCount === 2, 'prefix = 2 (A, B)');
  assert(r.lines.length === 3, '3 diff lines');
  assert(r.lines[0].type === 'removed', 'C removed');
  assert(r.lines[0].segments[0].removed === 'C', 'removed text is C');
  assert(r.lines[1].type === 'context', 'D is context');
  assert(r.lines[2].type === 'context', 'E is context');
}

// =========================================================
console.log('\n=== Sliding window: message inserted in middle ===');
{
  const old_ = 'A\nB\nD\nE';
  const new_ = 'A\nB\nC\nD\nE';
  const r = diff.computePromptDiff(old_, new_);
  assert(r.commonPrefixLineCount === 2, 'prefix = 2 (A, B)');
  assert(r.lines.length === 3, '3 diff lines');
  assert(r.lines[0].type === 'added', 'C added');
  assert(r.lines[0].segments[0].added === 'C', 'added text is C');
  assert(r.lines[1].type === 'context', 'D context');
  assert(r.lines[2].type === 'context', 'E context');
}

// =========================================================
console.log('\n=== Sliding window: realistic LLM context slide ===');
{
  // Old: system + user1 + assistant1 + user2
  // New: system + user2 + assistant2 + user3
  // system is prefix, rest slides
  const old_ = 'System: Be helpful.\nUser: What is 2+2?\nAssistant: 4\nUser: What is 3+3?';
  const new_ = 'System: Be helpful.\nUser: What is 3+3?\nAssistant: 6\nUser: What is 4+4?';
  const r = diff.computePromptDiff(old_, new_);
  assert(r.commonPrefixLineCount === 1, 'prefix = 1 (System)');
  // "User: What is 3+3?" is the anchor (unique in both)
  const ctx = r.lines.filter(l => l.type === 'context');
  assert(ctx.some(l => l.segments[0] === 'User: What is 3+3?'), '"What is 3+3?" detected as context');
  const removed = r.lines.filter(l => l.type === 'removed');
  assert(removed.length === 2, '2 old messages removed');
  const added = r.lines.filter(l => l.type === 'added');
  assert(added.length === 2, '2 new messages added');
}

// =========================================================
console.log('\n=== Sliding window: no unique lines falls back to sequential ===');
{
  // All lines repeat — no unique anchors, falls back to sequential pairing
  const old_ = 'X\nY\nX\nY';
  const new_ = 'Y\nX\nY\nX';
  const r = diff.computePromptDiff(old_, new_);
  // Without anchors, sequential pairing: X→Y modified, Y→X modified, X→Y modified, Y→X modified
  assert(r.lines.length === 4, '4 lines (sequential fallback)');
  assert(r.lines.every(l => l.type === 'modified'), 'all modified (no anchors to detect shift)');
}

// =========================================================
console.log('\n=== findAnchors: basic ===');
{
  const anchors = diff.findAnchors(['A', 'B', 'C'], ['B', 'C', 'D']);
  assert(anchors.length === 2, '2 anchors found');
  assert(anchors[0].oi === 1 && anchors[0].ni === 0, 'B: old[1]→new[0]');
  assert(anchors[1].oi === 2 && anchors[1].ni === 1, 'C: old[2]→new[1]');
}

// =========================================================
console.log('\n=== findAnchors: duplicate lines excluded ===');
{
  // "X" appears twice in old → not an anchor
  const anchors = diff.findAnchors(['X', 'A', 'X'], ['A', 'X']);
  assert(anchors.length === 1, '1 anchor (only A is unique in both)');
  assert(anchors[0].oi === 1 && anchors[0].ni === 0, 'A: old[1]→new[0]');
}

// =========================================================
console.log('\n=== findAnchors: no shared unique lines ===');
{
  const anchors = diff.findAnchors(['A', 'A'], ['B', 'B']);
  assert(anchors.length === 0, 'no anchors when no shared unique lines');
}

// =========================================================
// SUMMARY
console.log('\n' + '='.repeat(50));
console.log(tests + ' tests, ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) {
  console.error('\nSOME TESTS FAILED');
  process.exit(1);
} else {
  console.log('\nALL TESTS PASSED');
  process.exit(0);
}
