const { describe, test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const Patrun = require('../dist/patrun')

// The rows both ports run, in the repository's test/data.
//
// A row has at most four columns, separated by tabs:
//   1. the operation
//   2. the pattern, query or part, as JSON, each value a string, a number
//      or a boolean, read in its type: 1 is not "1". A refuse row may give
//      any JSON value, such as null, an array or an object.
//   3. for add and refuse, the data; for every other operation, the
//      answer expected: the data or null for find, findexact and get; a
//      JSON array of data for collect and collectexact; a JSON array of
//      {"pattern":{...},"data":"..."} for list, listexact and matches; a
//      JSON array of the lines of toString() for string; and for remove,
//      if it is there, true or false, the result
//   4. only on a clear row: the options of the router, as JSON
//
// A clear row starts a section, which runs on a new router. Anything this
// harness does not know is an error, so that a row is never left
// unchecked: an operation it does not know, an add with no data or with
// null, a fourth column on any row but clear, and JSON that does not
// parse.
const DATA_DIR = path.join(__dirname, '..', '..', 'test', 'data')

const OPERATIONS = [
  'add',
  'refuse',
  'remove',
  'find',
  'findexact',
  'get',
  'collect',
  'collectexact',
  'list',
  'listexact',
  'matches',
  'string',
  'clear',
]

function parseTSV(filepath) {
  const content = fs.readFileSync(filepath, 'utf8')
  const lines = content.split('\n')
  const ops = []

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    const at = `${path.basename(filepath)}:${i + 1}`
    const parts = trimmed.split('\t')
    const op = parts[0]

    if (!OPERATIONS.includes(op)) {
      throw new Error(`${at}: unknown operation ${JSON.stringify(op)}`)
    }

    if (4 < parts.length) {
      throw new Error(`${at}: a row has at most four columns`)
    }

    const third = parts[2]
    const fourth = parts[3]

    if ('clear' !== op && undefined !== fourth && '' !== fourth) {
      throw new Error(
        `${at}: only a clear row has a fourth column, the options: ${op} has ${JSON.stringify(fourth)}`,
      )
    }

    if (('add' === op || 'refuse' === op) && (undefined === third || '' === third || 'null' === third)) {
      throw new Error(`${at}: an ${op} row must have data, which is not null`)
    }

    if ('remove' === op && undefined !== third && !['', 'true', 'false'].includes(third)) {
      throw new Error(`${at}: the result of remove is true or false, not ${JSON.stringify(third)}`)
    }

    let pat
    try {
      pat = JSON.parse(parts[1] || '{}')
    } catch (e) {
      throw new Error(`${at}: the second column is not JSON: ${parts[1]}`)
    }

    // A value in a row is a JSON string, number or boolean, read in its
    // type, as the definition's oracle reads it. Only a refuse row may give
    // another JSON value, such as null, an array or an object, to show that
    // it is refused.
    if (null === pat || 'object' !== typeof pat || Array.isArray(pat) ||
      ('refuse' !== op && Object.values(pat).some((val) =>
        !['string', 'number', 'boolean'].includes(typeof val)))) {
      throw new Error(`${at}: the second column must be a map of strings, numbers and booleans: ${parts[1]}`)
    }

    let opts = {}
    if ('clear' === op && undefined !== fourth && '' !== fourth) {
      try {
        opts = JSON.parse(fourth)
      } catch (e) {
        throw new Error(`${at}: the options are not JSON: ${fourth}`)
      }
    }

    let expected = third
    if (['collect', 'collectexact', 'list', 'listexact', 'matches', 'string'].includes(op)) {
      try {
        expected = JSON.parse(third)
      } catch (e) {
        throw new Error(`${at}: the expected answer of ${op} is not JSON: ${third}`)
      }
      if (!Array.isArray(expected)) {
        throw new Error(`${at}: the expected answer of ${op} is a JSON array`)
      }
    }

    ops.push({ op, pat, data: third, expected, opts, line: i + 1 })
  }

  return ops
}

// Group operations into sections separated by "clear".
// Each section becomes one test that runs all ops sequentially.
function groupSections(ops) {
  const sections = []
  let current = { opts: {}, ops: [] }

  for (const op of ops) {
    if (op.op === 'clear') {
      if (current.ops.length > 0) {
        sections.push(current)
      }
      current = { opts: op.opts, ops: [] }
    } else {
      current.ops.push(op)
    }
  }

  if (current.ops.length > 0) {
    sections.push(current)
  }

  return sections
}

const entries = (list) => list.map((r) => ({ pattern: r.pattern, data: r.data }))

function runTSVFile(filepath) {
  const filename = path.basename(filepath, '.tsv')
  const ops = parseTSV(filepath)
  const sections = groupSections(ops)

  describe(`tsv: ${filename}`, () => {
    for (let si = 0; si < sections.length; si++) {
      const section = sections[si]
      const asked = section.ops.filter((o) => !['add', 'refuse'].includes(o.op))
      const label = `section ${si + 1}: ` +
        (0 < asked.length
          ? asked.map((a) => `${a.op}@L${a.line}`).join(', ')
          : `add@L${section.ops[0].line}`)

      test(label, () => {
        const pr = Patrun(section.opts)

        for (const { op, pat, data, expected, line } of section.ops) {
          const at = `L${line}: ${op}(${JSON.stringify(pat)})`

          switch (op) {
            case 'add':
              pr.add(pat, data)
              break

            // An add that must be refused, leaving the router as it was.
            case 'refuse': {
              const before = pr.toTree()
              assert.throws(() => pr.add(pat, data), TypeError, `${at} should be refused`)
              assert.equal(pr.toTree(), before, `${at} changed the router`)
              break
            }

            // The result is checked when the row gives it.
            case 'remove': {
              const result = pr.remove(pat)
              if ('true' === data || 'false' === data) {
                assert.strictEqual(result, 'true' === data, `${at} expected ${data} got ${result}`)
              }
              break
            }

            case 'find':
            case 'findexact':
            case 'get': {
              const result = 'find' === op ? pr.find(pat)
                : 'findexact' === op ? pr.findExact(pat)
                  : pr.get(pat)
              const want = data === 'null' ? null : data
              assert.strictEqual(result, want,
                `${at} expected ${JSON.stringify(want)} got ${JSON.stringify(result)}`)
              break
            }

            case 'collect':
            case 'collectexact': {
              const result = 'collectexact' === op ? pr.collectExact(pat) : pr.collect(pat)
              assert.deepStrictEqual(result, expected,
                `${at} expected ${JSON.stringify(expected)} got ${JSON.stringify(result)}`)
              break
            }

            case 'list':
            case 'listexact':
            case 'matches': {
              const result = entries(
                'list' === op ? pr.list(pat)
                  : 'listexact' === op ? pr.listExact(pat)
                    : pr.matches(pat))
              assert.deepStrictEqual(result, expected,
                `${at} expected ${JSON.stringify(expected)} got ${JSON.stringify(result)}`)

              // What matches gives agrees with collect and find.
              if ('matches' === op) {
                assert.deepStrictEqual(
                  result.map((e) => e.data).sort(),
                  pr.collect(pat).slice().sort(),
                  `${at} has the data of collect`)
                assert.strictEqual(pr.find(pat), 0 < result.length ? result[0].data : null,
                  `${at} begins with find`)
              }
              break
            }

            // The lines of toString. An empty router has none.
            case 'string': {
              const text = pr.toString()
              const result = '' === text ? [] : text.split('\n')
              assert.deepStrictEqual(result, expected,
                `${at} expected ${JSON.stringify(expected)} got ${JSON.stringify(result)}`)
              break
            }

            default:
              assert.fail(`${at}: unknown operation`)
          }
        }
      })
    }
  })
}

// Discover and run all TSV files
const tsvFiles = fs.readdirSync(DATA_DIR).filter(f => f.endsWith('.tsv')).sort()

for (const file of tsvFiles) {
  runTSVFile(path.join(DATA_DIR, file))
}

// The harness refuses what it does not know, so that no row goes
// unchecked.
describe('tsv: the harness', () => {
  const scratch = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'patrun-tsv-'))
  const refused = (rows) => {
    const file = path.join(scratch, 'rows.tsv')
    fs.writeFileSync(file, rows.join('\n') + '\n')
    return () => parseTSV(file)
  }

  test('refuses what it does not know', () => {
    assert.throws(refused(['frobnicate\t{}\tX']), /unknown operation "frobnicate"/)
    assert.throws(refused(['add\t{"a":"1"}\tnull']), /must have data/)
    assert.throws(refused(['add\t{"a":"1"}']), /must have data/)
    assert.throws(refused(['add\t{"a":"1"}\t']), /must have data/)
    assert.throws(refused(['find\t{"a":"1"}\t\tA']), /only a clear row has a fourth column/)
    assert.throws(refused(['remove\t{"a":"1"}\t\ttrue']), /only a clear row has a fourth column/)
    assert.throws(refused(['remove\t{"a":"1"}\tyes']), /true or false/)
    assert.throws(refused(['list\t{}\tnot json']), /not JSON/)
    assert.throws(refused(['list\t{}\t{}']), /JSON array/)
    assert.throws(refused(['add\t{"a":null}\tA']), /map of strings, numbers and booleans/)
    assert.throws(refused(['find\t{"a":[1]}\tA']), /map of strings, numbers and booleans/)
    assert.throws(refused(['get\t{"a":{}}\tA']), /map of strings, numbers and booleans/)
    assert.throws(refused(['add\t{a}\tA']), /not JSON/)
  })

  test('takes what it knows', () => {
    const ops = refused([
      'clear\t{}\t\t{"gex":["a"]}',
      'add\t{"a":"x*","b":1,"c":true}\tG',
      'refuse\t{"a":null,"b":[1],"c":{}}\tR',
      'remove\t{"a":"x*"}\ttrue',
      'remove\t{"a":"x*"}',
      'string\t{}\t[]',
    ])()
    assert.deepStrictEqual(ops.map((o) => o.op), ['clear', 'add', 'refuse', 'remove', 'remove', 'string'])
    assert.deepStrictEqual(ops[0].opts, { gex: ['a'] })
    assert.deepStrictEqual(ops[1].pat, { a: 'x*', b: 1, c: true })
    assert.deepStrictEqual(ops[2].pat, { a: null, b: [1], c: {} })
  })
})
