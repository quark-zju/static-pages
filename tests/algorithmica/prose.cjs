// Export editable prose by source line. Apply edited records to the same source.
const fs = require('node:fs')
const path = require('node:path')
const md = require('markdown-it')({ html: true }).disable('reference')
  .use(require('markdown-it-texmath'), { delimiters: 'dollars' })

function extract(source) {
  const lines = source.split(/\r?\n/)
  const start = lines[0] === '---' ? lines.indexOf('---', 1) + 1 : 0
  const selected = new Set()
  for (let i = 0; i < start; i++) {
    if (lines[i].startsWith('title:')) selected.add(i)
  }
  for (const token of md.parse(lines.slice(start).join('\n'), {})) {
    if (token.type !== 'inline' || !token.map) continue
    for (let i = token.map[0]; i < token.map[1]; i++) {
      if (lines[start + i]?.trim()) selected.add(start + i)
    }
  }
  return [...selected].map(i => ({ line: i + 1, source: lines[i] }))
}

function apply(source, edits) {
  const lines = source.split(/(\r?\n)/)
  const valid = new Map(extract(source).map(row => [row.line, row.source]))
  for (const row of edits) {
    if (!valid.has(row.line) || valid.get(row.line) !== row.source) {
      throw Error('Stale, duplicate or non-prose line: ' + row.line)
    }
    valid.delete(row.line)
    if (row.translation === undefined) continue
    if (typeof row.translation !== 'string' || /[\r\n]/.test(row.translation)) {
      throw Error('Expected one translated line: ' + row.line)
    }
    lines[2 * (row.line - 1)] = row.translation
  }
  return lines.join('')
}

if (require.main === module) {
  const [file, edits] = process.argv.slice(2)
  if (!file) throw Error('Usage: node prose.cjs input.md [edits.json]')
  const input = fs.readFileSync(file, 'utf8')
  if (!edits) console.log(JSON.stringify(extract(input), null, 2))
  else process.stdout.write(apply(input, JSON.parse(fs.readFileSync(path.resolve(edits), 'utf8'))))
}

module.exports = { extract, apply }
