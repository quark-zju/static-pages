const test = require('node:test')
const assert = require('node:assert/strict')
const { extract, apply } = require('./prose.cjs')

const article = [
  '---', 'title: Test', 'draft: true', '---', '', '## Intro', '',
  'Text with $x$ and [link](url).', '', '<!-- hidden -->', '',
  '~~~cpp', 'int a;', '~~~', '', '$$', 'x = y', '$$', '', '- List item', ''
].join('\r\n')

test('extract headings and prose, preserve unedited source exactly', () => {
  const rows = extract(article)
  assert.deepEqual(rows.map(row => row.line), [2, 6, 8, 20])
  assert.equal(apply(article, rows), article)
  rows[2].translation = '含 $x$ 和[链接](url)的正文。'
  assert.equal(apply(article, rows), article.replace(rows[2].source, rows[2].translation))
})

test('reject stale edits, protected lines and duplicate edits', () => {
  const [row] = extract(article)
  assert.throws(() => apply(article, [{ ...row, source: 'other' }]))
  assert.throws(() => apply(article, [{ line: 13, source: 'int a;' }]))
  assert.throws(() => apply(article, [row, row]))
})
