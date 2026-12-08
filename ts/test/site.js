// The documentation site: the Markdown under docs/ built into the pages
// published at the package's homepage, and the checks that hold the pages
// to the code. Run with `npm run test-site`; with PATRUN_SITE_OUT set, the
// built site is written to that directory.
//
// Every `js` and `go` example on a page is run. A line `EXPR // → VALUE`
// asserts that EXPR gives VALUE, and `// → VALUE` on a line of its own
// asserts it of the statement above it. Text after two spaces is a note
// for the reader. A fence under `<!-- test: skip REASON -->` is not run,
// and one under `<!-- test: after -->` runs on from the fence before it.

'use strict'

const Fs = require('node:fs')
const Path = require('node:path')
const ChildProcess = require('node:child_process')
const { test } = require('node:test')
const assert = require('node:assert')
const { toHtml } = require('@tabnas/markdown')

// The repository's root, above the npm package's directory, ts/.
const ROOT = Path.join(__dirname, '..', '..')
const SOURCES = Path.join(ROOT, 'docs')
const PACKAGE = require('../package.json')
const HOMEPAGE = PACKAGE.homepage
const BASE = new URL(HOMEPAGE + '/').pathname
const REPOSITORY = 'https://github.com/rjrodger/patrun'
const BRANCH = 'master'
const VERSION = PACKAGE.version
const GO_VERSION = /const Version = "([^"]+)"/.exec(
  Fs.readFileSync(Path.join(ROOT, 'go', 'patrun.go'), 'utf8'),
)[1]
// The ports whose changelog has an `## Unreleased` part, which holds
// changes that no release has. While there is one, the pages describe the
// next release, which follows VERSION and GO_VERSION.
const UNRELEASED = [
  { dir: 'ts', name: 'the npm package' },
  { dir: 'go', name: 'the Go module' },
].filter((port) =>
  /^## Unreleased$/m.test(Fs.readFileSync(Path.join(ROOT, port.dir, 'CHANGELOG.md'), 'utf8')),
)
const RELEASE = release(UNRELEASED)
const TAGLINE = 'Match JavaScript objects and Go maps against patterns, most specific first'

const SECTIONS = [
  { dir: 'tutorials', label: 'Tutorials', groups: [] },
  {
    dir: 'how-to',
    label: 'How-to guides',
    groups: [
      { name: 'Choosing the match', blurb: 'Decide which pattern answers a query, and how strictly.' },
      { name: 'Matching values', blurb: 'Patterns whose values take more than one value.' },
      { name: 'Managing patterns', blurb: 'Read back, list, change and remove what a router holds.' },
      { name: 'Using it in a program', blurb: 'Fit a router into the code around it.' },
    ],
  },
  { dir: 'reference', label: 'Reference', groups: [] },
  { dir: 'explanation', label: 'Explanation', groups: [] },
]

const FRONT_MATTER_KEYS = ['title', 'description', 'order', 'group']

function read(path) {
  return Fs.readFileSync(path, 'utf8')
}

let built = null
function site() {
  if (!built) built = build()
  return built
}

function build() {
  const pages = markdownPages()
  for (const page of pages) page.body = markdownHtml(page.markdown)
  listSections(pages)
  for (const page of pages) {
    const [body, headings] = anchorHeadings(page.body)
    page.body = wrapTables(body)
    page.headings = headings
  }
  const layout = read(Path.join(SOURCES, 'layout.html'))
  const files = new Map()
  for (const page of pages) {
    files.set(page.path, Buffer.from(render(layout, page, pages)))
    files.set(twinPath(page), Buffer.from(twin(page, pages)))
  }
  for (const name of ['style.css', 'favicon.svg']) {
    files.set(name, Fs.readFileSync(Path.join(SOURCES, name)))
  }
  for (const name of Fs.readdirSync(Path.join(SOURCES, 'fonts')).sort()) {
    files.set('fonts/' + name, Fs.readFileSync(Path.join(SOURCES, 'fonts', name)))
  }
  files.set('llms.txt', Buffer.from(llms(pages)))
  files.set('sitemap.xml', Buffer.from(sitemap(pages)))
  return { pages, files }
}

function markdownPages() {
  const dirs = [['', null], ...SECTIONS.map((s, i) => [s.dir, i])]
  const pages = []
  for (const [dir, section] of dirs) {
    const names = Fs.readdirSync(Path.join(SOURCES, dir))
      .filter((n) => n.endsWith('.md'))
      .sort()
    for (const name of names) {
      const origin = dir ? `docs/${dir}/${name}` : `docs/${name}`
      const [meta, markdown, offset] = frontMatter(read(Path.join(ROOT, origin)), origin)
      const stem = name.slice(0, -3)
      const field = (key) => {
        if (meta[key] === undefined) throw new Error(`${origin}: no ${key} in its front matter`)
        return meta[key]
      }
      const listed = section !== null && stem !== 'index'
      let order = 0
      if (listed) {
        order = Number(field('order'))
        if (!Number.isFinite(order)) throw new Error(`${origin}: order is not a number`)
      } else if (meta.order !== undefined) {
        throw new Error(`${origin}: only a listed page takes an order`)
      }
      let group = null
      if (listed && SECTIONS[section].groups.length) {
        group = SECTIONS[section].groups.findIndex((g) => g.name === field('group'))
        if (group < 0) throw new Error(`${origin}: group ${meta.group} is not a group of ${SECTIONS[section].label}`)
      } else if (meta.group !== undefined) {
        throw new Error(`${origin}: no group is taken here`)
      }
      pages.push({
        path: dir ? `${dir}/${stem}.html` : `${stem}.html`,
        title: field('title'),
        description: field('description'),
        order,
        section,
        group,
        markdown,
        origin,
        offset,
        body: '',
        headings: [],
        isIndex: stem === 'index',
      })
    }
  }
  for (const section of SECTIONS) {
    if (!pages.some((p) => p.path === `${section.dir}/index.html`)) {
      throw new Error(`docs/${section.dir}/index.md is missing`)
    }
  }
  return pages
}

function frontMatter(text, origin) {
  text = text.replace(/\r\n/g, '\n')
  if (!text.startsWith('---\n')) throw new Error(`${origin} does not start with front matter`)
  const end = text.indexOf('\n---\n', 4)
  if (end < 0) throw new Error(`${origin}: its front matter does not end`)
  const meta = {}
  for (const line of text.slice(4, end).split('\n')) {
    const at = line.indexOf(':')
    if (at < 0) throw new Error(`${origin}: ${line} is not key: value`)
    const key = line.slice(0, at)
    if (!FRONT_MATTER_KEYS.includes(key)) throw new Error(`${origin}: unknown front matter key ${key}`)
    meta[key] = line.slice(at + 1).trim()
  }
  const body = text.slice(end + 5)
  const trimmed = body.trimStart()
  const skipped = body.slice(0, body.length - trimmed.length).split('\n').length - 1
  return [meta, trimmed, text.slice(0, end + 5).split('\n').length - 1 + skipped]
}

function fill(markdown) {
  return markdown
    .replaceAll('{{version}}', VERSION)
    .replaceAll('{{go_version}}', GO_VERSION)
    .replaceAll('{{release}}', RELEASE.label)
    .replaceAll('{{tagline}}', TAGLINE)
}

// How the site names what it describes: as a label, as the sentence under
// a page, as a notice at the head of a page, which is HTML, and as the
// start of the sentence that opens llms.txt. With no unreleased changes,
// that is the published versions, and there is no notice. With some, it is
// the next release, which follows those versions: the notice says that it
// is not yet published, and links to its changes.
function release(unreleased) {
  const versions = `${VERSION} for JavaScript and ${GO_VERSION} for Go`
  if (!unreleased.length) {
    return {
      label: `patrun ${VERSION} for JavaScript, ${GO_VERSION} for Go`,
      page: `This page describes patrun ${versions}.`,
      notice: '',
      site: `The documentation of patrun ${versions} is`,
    }
  }
  const logs = unreleased
    .map((port) => `<a href="${REPOSITORY}/blob/${BRANCH}/${port.dir}/CHANGELOG.md#unreleased">${port.name}</a>`)
    .join(' and of ')
  return {
    label: `The next release of patrun, after ${versions}`,
    page: `This page describes the next release of patrun, which follows ${versions}.`,
    notice: `This page describes the next release of patrun, which is not yet published. The published versions are ${versions}. What the next release changes is in the changelog of ${logs}.`,
    site: `The documentation of the next release of patrun, which follows ${versions} and is not yet published, is`,
  }
}

function directiveOf(line) {
  const m = /^\s*<!-- test:(.*)-->\s*$/.exec(line)
  return m ? m[1].trim() : null
}

function stripDirectives(markdown) {
  return markdown
    .split('\n')
    .filter((line) => directiveOf(line) === null)
    .join('\n')
}

function markdownHtml(markdown) {
  return commandBoxes(toHtml(fill(stripDirectives(markdown))))
}

function replaceSpans(html, open, close, f) {
  let out = ''
  let rest = html
  for (;;) {
    const at = rest.indexOf(open)
    if (at < 0) break
    const len = rest.indexOf(close, at)
    if (len < 0) break
    const end = len + close.length
    out += rest.slice(0, at) + f(rest.slice(at, end))
    rest = rest.slice(end)
  }
  return out + rest
}

function commandBoxes(html) {
  for (const lang of ['sh', 'console']) {
    html = replaceSpans(html, `<pre><code class="language-${lang}">`, '</code></pre>', (block) => `<div class="code-box">${block}</div>`)
  }
  return html
}

function wrapTables(html) {
  return replaceSpans(html, '<table>', '</table>', (t) => `<div class="table-wrap">${t}</div>`)
}

function stripTags(html) {
  return html.replace(/<[^>]*>/g, '')
}

function escape(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function members(pages, section) {
  return pages
    .filter((p) => p.section === section && !p.isIndex)
    .sort((a, b) => (a.group ?? 0) - (b.group ?? 0) || a.order - b.order || a.title.localeCompare(b.title))
}

function row(page) {
  return `<li><a class="row" href="${href(page.path)}"><span class="row-title">${escape(page.title)}</span><span class="row-desc">${escape(page.description)}</span></a></li>\n`
}

function listSections(pages) {
  SECTIONS.forEach((section, i) => {
    const list = members(pages, i)
    let out = ''
    if (list.length && !section.groups.length) {
      out += '<ul class="list">\n' + list.map(row).join('') + '</ul>\n'
    }
    section.groups.forEach((group, g) => {
      out += `<h2>${escape(group.name)}</h2>\n<p class="group-blurb">${escape(group.blurb)}</p>\n<ul class="list">\n`
      out += list.filter((p) => p.group === g).map(row).join('')
      out += '</ul>\n'
    })
    pages.find((p) => p.section === i && p.isIndex).body += out
  })
}

function render(layout, page, pages) {
  const depth = page.path.split('/').length - 1
  // The 404 page is served for a missing path at any depth.
  const root = page.path === '404.html' ? BASE : '../'.repeat(depth)
  const home = page.path === 'index.html'
  const head =
    page.section !== null
      ? `<h1>${escape(page.title)}</h1>\n<p class="lede">${escape(page.description)}</p>\n`
      : home
        ? ''
        : `<h1>${escape(page.title)}</h1>\n`
  const source = `${REPOSITORY}/blob/${BRANCH}/${page.origin}`
  let nav = ''
  let toc = ''
  let tocInline = ''
  let pagerHtml = ''
  let describes = ''
  let unreleased = ''
  if (page.section !== null) {
    const items = tocItems(page)
    nav = sideNav(page, pages)
    if (items) {
      toc = `<nav class="toc" aria-label="On this page">\n<p class="toc-head">On this page</p>\n${items}</nav>\n`
      tocInline = `<nav class="toc-inline" aria-label="On this page">\n<details>\n<summary>On this page</summary>\n${items}</details>\n</nav>\n`
    }
    pagerHtml = pager(page, pages)
    if (RELEASE.notice) unreleased = `<p class="unreleased">${RELEASE.notice}</p>\n`
    describes = `<p class="describes">${RELEASE.page} <a href="${source}">Edit this page</a> · <a href="/${twinPath(page)}">This page as Markdown</a></p>\n`
  }
  const headTitle = home ? `patrun: ${page.title}` : `${page.title} · patrun`
  const bodyClass = page.section !== null ? `doc section-${SECTIONS[page.section].dir}` : home ? 'home' : 'plain'
  let html = layout
    .replaceAll('{{head_title}}', escape(headTitle))
    .replaceAll('{{description}}', escape(page.description))
    .replaceAll('{{canonical}}', url(page.path))
    .replaceAll('{{twin}}', '/' + twinPath(page))
    .replaceAll('{{body_class}}', bodyClass)
    .replaceAll('{{sections}}', sections(page, pages))
    .replaceAll('{{page_head}}', head)
    .replaceAll('{{toc_inline}}', tocInline)
    .replaceAll('{{nav}}', nav)
    .replaceAll('{{toc}}', toc)
    .replaceAll('{{pager}}', pagerHtml)
    .replaceAll('{{describes}}', describes)
    .replaceAll('{{unreleased}}', unreleased)
    .replaceAll('{{version}}', VERSION)
    .replaceAll('{{go_version}}', GO_VERSION)
    .replaceAll('{{release}}', escape(RELEASE.label))
    .replaceAll('{{tagline}}', escape(TAGLINE))
    .replaceAll('{{source}}', source)
    .replaceAll('{{root}}', '/')
  if (html.replace('{{content}}', '').includes('{{')) {
    throw new Error('layout.html names a value the build does not fill')
  }
  return relative(html.replace('{{content}}', () => page.body), root)
}

function sections(page, pages) {
  let out = ''
  SECTIONS.forEach((section, i) => {
    const index = `${section.dir}/index.html`
    const current = page.section === i ? (page.path === index ? ' aria-current="page"' : ' aria-current="true"') : ''
    out += `<a class="nav-link" href="${href(index)}"${current}>${section.label}</a>\n`
    const list = members(pages, i)
    if (page.section !== i || !list.length) return
    out += `<ul class="menu-pages" aria-label="${section.label}">\n`
    for (const m of list) {
      out += `<li><a href="${href(m.path)}"${m.path === page.path ? ' aria-current="page"' : ''}>${escape(m.title)}</a></li>\n`
    }
    out += '<li class="menu-all"><a href="#site-pages">Every page</a></li>\n</ul>\n'
  })
  return out
}

function sideNav(page, pages) {
  const current = (path) => (path === page.path ? ' aria-current="page"' : '')
  const link = (m) => `<li><a class="side-link" href="${href(m.path)}"${current(m.path)}>${escape(m.title)}</a></li>\n`
  let out = '<nav class="sidebar" id="site-pages" aria-label="Documentation">\n'
  SECTIONS.forEach((section, i) => {
    const index = `${section.dir}/index.html`
    out += `<div class="group">\n<p class="group-head"><a href="${href(index)}"${current(index)}>${section.label}</a></p>\n`
    const list = members(pages, i)
    if (!section.groups.length && list.length) out += '<ul>\n' + list.map(link).join('') + '</ul>\n'
    section.groups.forEach((group, g) => {
      out += `<p class="subgroup">${escape(group.name)}</p>\n<ul>\n`
      out += list.filter((p) => p.group === g).map(link).join('')
      out += '</ul>\n'
    })
    out += '</div>\n'
  })
  return out + '</nav>\n'
}

// A page's h2 and h3 headings as links, or its h2 headings alone where
// both would make a list longer than a screen.
function tocItems(page) {
  if (page.headings.length < 2) return null
  const deep = page.headings.length <= 24
  let out = '<ul>\n'
  for (const h of page.headings.filter((h) => deep || h.level === 2)) {
    out += `<li${h.level === 3 ? ' class="sub"' : ''}><a href="#${h.id}">${h.text}</a></li>\n`
  }
  return out + '</ul>\n'
}

function pager(page, pages) {
  const index = pages.find((p) => p.section === page.section && p.isIndex)
  const sequence = [index, ...members(pages, page.section)]
  if (sequence.length === 1) return ''
  const at = sequence.findIndex((p) => p.path === page.path)
  const link = (p, cls, label) => `<a class="pg ${cls}" href="${href(p.path)}"><span>${label}</span>${escape(p.title)}</a>`
  const prev = at === 0 ? '<span></span>' : link(sequence[at - 1], 'prev', '← Previous')
  const next = sequence[at + 1] ? link(sequence[at + 1], 'next', 'Next →') : '<span></span>'
  return `<nav class="pager" aria-label="Previous and next">\n${prev}\n${next}\n</nav>\n`
}

// Links from the site's root made relative to a page `root` above it, so
// the site reads the same from a directory on disk as from its address.
function relative(html, root) {
  return html.replace(/(href|src)="\/(?!\/)([^"]*)"/g, (_, attr, path) => {
    let target = root + path
    // An empty link would name the address the page was opened at.
    if (target === '' || target.startsWith('#')) target = './' + target
    return `${attr}="${target}"`
  })
}

// Every h2 to h4 given an id and a link to itself, and the h2 and h3
// headings listed for the page's contents.
function anchorHeadings(html) {
  const seen = new Set()
  const headings = []
  const out = html.replace(/<h([234])>([\s\S]*?)<\/h\1>/g, (_, level, text) => {
    const base = slug(text)
    let id = base
    for (let n = 2; seen.has(id); n++) id = `${base}-${n}`
    seen.add(id)
    const plain = stripTags(text)
    if (level !== '4') headings.push({ level: Number(level), id, text: plain })
    return `<h${level} id="${id}" aria-labelledby="${id}--text"><span id="${id}--text">${text}</span> <a class="heading-anchor" href="#${id}" aria-label="Link to ${plain.replaceAll('"', '&quot;')}">#</a></h${level}>`
  })
  return [out, headings]
}

// A heading's id, as GitHub makes one: lower case, punctuation gone, each
// space a `-`.
function slug(html) {
  const text = stripTags(html).replace(/&(amp|quot|lt|gt|#39);/g, '').toLowerCase()
  let out = ''
  for (const c of text) {
    if (/[\p{L}\p{N}_-]/u.test(c)) out += c
    else if (c === ' ') out += '-'
  }
  return out
}

function href(path) {
  return '/' + (path.endsWith('index.html') ? path.slice(0, -'index.html'.length) : path)
}

function url(path) {
  return HOMEPAGE + href(path)
}

function twinPath(page) {
  return page.path.replace(/\.html$/, '.md')
}

// A page as Markdown, at its address with `.md` for `.html`, the site's
// links made absolute.
function twin(page, pages) {
  const body = fill(stripDirectives(page.markdown)).replaceAll('](/', `](${HOMEPAGE}/`)
  let out = `# ${page.title}\n\n${page.description}\n\n${body}`
  if (page.section !== null && page.isIndex) out += listing(pages, page.section)
  return out
}

function listing(pages, section) {
  const groups = SECTIONS[section].groups
  const list = members(pages, section)
  const line = (p) => `- [${p.title}](${url(p.path)}): ${p.description}\n`
  let out = ''
  if (!groups.length && list.length) out += '\n' + list.map(line).join('')
  groups.forEach((group, g) => {
    out += `\n## ${group.name}\n\n${group.blurb}\n\n`
    out += list.filter((p) => p.group === g).map(line).join('')
  })
  return out
}

function llms(pages) {
  let out = `# patrun\n\n> ${TAGLINE}.\n\n${RELEASE.site} in four kinds of page: tutorials, how-to guides, reference, and explanation. Every page has a Markdown version at its address, with \`.md\` in place of \`.html\`.\n`
  SECTIONS.forEach((section, i) => {
    out += `\n## ${section.label}\n\n`
    for (const p of members(pages, i)) out += `- [${p.title}](${HOMEPAGE}/${twinPath(p)}): ${p.description}\n`
  })
  out += `\n## Optional\n\n- [Repository](${REPOSITORY}): The code of both ports, the definition, and their releases.\n`
  return out
}

function sitemap(pages) {
  let out = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
  for (const p of pages.filter((p) => p.path !== '404.html')) out += `<url><loc>${url(p.path)}</loc></url>\n`
  return out + '</urlset>\n'
}

// The fenced blocks of a page's Markdown: info string, lines, the line it
// starts on, and the `<!-- test: ... -->` directive on the line before.
function fences(markdown) {
  const blocks = []
  let open = null
  let last = ''
  markdown.split('\n').forEach((line, i) => {
    const trimmed = line.trimStart()
    if (open) {
      if (trimmed.startsWith(open.marker) && trimmed.replace(/^`+/, '').trim() === '') {
        blocks.push(open.fence)
        open = null
      } else {
        open.fence.lines.push(line)
      }
    } else if (trimmed.startsWith('```')) {
      const marker = /^`+/.exec(trimmed)[0]
      open = {
        marker,
        fence: { info: trimmed.slice(marker.length).trim(), lines: [], line: i + 1, directive: directiveOf(last) },
      }
    }
    if (line.trim() !== '') last = line
  })
  return blocks
}

function resolve(dir, path) {
  const parts = dir.split('/').filter(Boolean)
  for (const part of path.split('/')) {
    if (part === '.' || part === '') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  let out = parts.join('/')
  if (path.endsWith('/') || path === '') out += '/'
  return out.replace(/^\/+/, '')
}

// The pages whose examples are run: every page of the site, and the two
// READMEs: the repository's, and the two ports', which npm and the Go
// module's documentation show.
function checkedPages() {
  const readmes = ['README.md', 'ts/README.md', 'go/README.md'].map((origin) => ({
    origin,
    offset: 0,
    markdown: read(Path.join(ROOT, origin)),
  }))
  return [...site().pages.filter((p) => p.path !== '404.html'), ...readmes]
}

// One example as runnable steps: each step the code before an assertion
// (`prefix`), the statement the assertion is about (`expr`), and what it
// asserts. A statement runs on over the lines below its first that are
// indented, or that start with `.` or a closing bracket.
function assertions(lines) {
  const out = []
  let code = []
  const split = (kind, value) => {
    let at = code.length - 1
    while (at > 0 && /^(\s|\.|\)|\]|\})/.test(code[at])) at--
    out.push({ prefix: code.slice(0, at).join('\n'), expr: code.slice(at).join('\n'), kind, want: want(value) })
    code = []
  }
  for (const line of lines) {
    const own = /^\s*\/\/ (→|throws|panics)\s*(.*)$/.exec(line)
    const inline = /^(.*\S)\s+\/\/ (→|throws|panics)\s*(.*)$/.exec(line)
    if (own) {
      split(own[1], own[2])
    } else if (inline && !/^\s*\/\//.test(inline[1])) {
      out.push({ prefix: code.join('\n'), expr: inline[1], kind: inline[2], want: want(inline[3]) })
      code = []
    } else {
      code.push(line)
    }
  }
  out.push({ prefix: code.join('\n'), expr: '', kind: null })
  return out
}

// The value an assertion names, without the note after two spaces. Two
// spaces inside a quoted string are part of the value.
function want(text) {
  let quote = null
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = null
    } else if (c === "'" || c === '"' || c === '`') {
      quote = c
    } else if (/\s/.test(c) && /\s/.test(text[i + 1] || '')) {
      return text.slice(0, i).trim()
    }
  }
  return text.trim()
}

test('the site builds and its links hold', () => {
  const { pages, files } = site()
  const broken = []
  for (const page of pages) {
    const html = files.get(page.path).toString()
    assert.ok(!html.includes('{{'), `${page.path}: a value is not filled`)
    assert.ok(!html.includes('<!-- test:'), `${page.path}: a test directive reached the page`)
    const dir = page.path.includes('/') ? page.path.slice(0, page.path.lastIndexOf('/') + 1) : ''
    for (const m of html.matchAll(/(?:href|src)="([^"]*)"/g)) {
      const link = m[1]
      if (/^(https?:|mailto:)/.test(link)) continue
      assert.ok(!link.includes('index.html'), `${page.path}: ${link} names index.html`)
      const [file, anchor] = link.split('#')
      let target
      if (file === '') target = page.path
      else if (page.path === '404.html') target = resolve('', file.slice(BASE.length))
      else target = resolve(dir, file)
      if (target === '' || target.endsWith('/')) target += 'index.html'
      const bytes = files.get(target)
      if (!bytes) {
        broken.push(`${page.path}: ${link}`)
        continue
      }
      if (anchor !== undefined && !bytes.toString().includes(`id="${anchor}"`)) {
        broken.push(`${page.path}: ${link}`)
      }
    }
  }
  assert.deepStrictEqual(broken, [], 'broken links')
  const out = process.env.PATRUN_SITE_OUT
  if (out) {
    for (const [path, bytes] of files) {
      const file = Path.join(out, path)
      Fs.mkdirSync(Path.dirname(file), { recursive: true })
      Fs.writeFileSync(file, bytes)
    }
    console.log(`site: ${files.size} files written to ${out}`)
  }
})

test('the gates read every section', () => {
  const gate = JSON.parse(read(Path.join(ROOT, 'admin/scripts/prose-gate.json')))
  for (const section of SECTIONS) {
    assert.ok(gate.pages.includes(`docs/${section.dir}/*.md`), `prose-gate.json does not gate docs/${section.dir}`)
  }
  const tutorials = Fs.readdirSync(Path.join(SOURCES, 'tutorials'))
    .filter((n) => n.endsWith('.md') && n !== 'index.md')
    .map((n) => `docs/tutorials/${n}`)
  assert.deepStrictEqual([...gate.tutorials].sort(), tutorials.sort(), 'prose-gate.json lists the tutorials')
})

test('every example is run or says why not', () => {
  const unchecked = []
  for (const page of checkedPages()) {
    for (const fence of fences(fill(page.markdown))) {
      const lang = fence.info.split(/\s/)[0]
      const d = fence.directive || ''
      if (lang === 'js' || lang === 'go') continue
      if (d.startsWith('skip ') && d.length > 5) continue
      unchecked.push(`${page.origin}:${fence.line + page.offset} (${fence.info || 'no language'})`)
    }
  }
  assert.deepStrictEqual(unchecked, [], 'examples neither run nor skipped with a reason')
})

// The JavaScript examples of a page, each one run as a module that has
// `patrun` in scope.
test('the JavaScript examples give what the pages say', () => {
  const failures = []
  const patrun = require('..')
  for (const page of checkedPages()) {
    let previous = null
    for (const fence of fences(fill(page.markdown))) {
      if (fence.info.split(/\s/)[0] !== 'js') continue
      if ((fence.directive || '').startsWith('skip ')) continue
      const after = fence.directive === 'after' && previous
      const lines = after ? [...previous, ...fence.lines] : fence.lines
      // The assertions of the fences this one runs on from, already
      // reported where they stand.
      const before = after ? assertions(previous).length - 1 : 0
      previous = lines
      const where = `${page.origin}:${fence.line + page.offset}`
      const steps = assertions(lines)
      let src = ''
      steps.forEach((step, i) => {
        src += step.prefix + '\n'
        if (step.kind === '→') src += `__check(${i}, () => (\n${step.expr.replace(/;\s*$/, '')}\n))\n`
        else if (step.kind === 'throws') src += `__throws(${i}, () => {\n${step.expr}\n})\n`
      })
      const check = (i, f) => {
        const got = f()
        if (i < before) return
        const expected = new Function(`return (${steps[i].want})`)()
        try {
          assert.deepStrictEqual(normal(got), normal(expected))
        } catch {
          failures.push(`${where}: ${steps[i].expr.trim()} gave ${JSON.stringify(got)}, the page says ${steps[i].want}`)
        }
      }
      const throws = (i, f) => {
        if (i < before) {
          try {
            f()
          } catch {}
          return
        }
        try {
          f()
          failures.push(`${where}: ${steps[i].expr.trim()} did not throw`)
        } catch (e) {
          if (e.constructor.name !== steps[i].want) {
            failures.push(`${where}: ${steps[i].expr.trim()} threw ${e.constructor.name}, the page says ${steps[i].want}`)
          }
        }
      }
      try {
        const load = (name) => (name === 'patrun' ? patrun : require(name))
        new Function('require', '__check', '__throws', 'console', src)(load, check, throws, { log() {} })
      } catch (e) {
        failures.push(`${where}: ${e.message}`)
      }
    }
  }
  assert.deepStrictEqual(failures, [], 'JavaScript examples')
})

// Arrays and plain objects compared as values, a function as its text.
function normal(v) {
  if (typeof v === 'function') return '[Function]'
  if (Array.isArray(v)) return v.map(normal)
  if (v && typeof v === 'object') {
    const out = {}
    for (const k of Object.keys(v)) if (v[k] !== undefined) out[k] = normal(v[k])
    return out
  }
  return v
}

// The Go examples of every page, run as one program inside the Go module:
// each example a function of its own. `show` says how the value of an
// assertion is written. Nothing in the Go module panics, so an example
// that says a statement throws or panics fails.
test('the Go examples give what the pages say', { skip: !hasGo() && 'go is not installed' }, () => {
  const bodies = []
  const main = []
  const refused = []
  for (const page of checkedPages()) {
    let previous = null
    for (const fence of fences(fill(page.markdown))) {
      if (fence.info.split(/\s/)[0] !== 'go') continue
      if ((fence.directive || '').startsWith('skip ')) continue
      const lines = fence.directive === 'after' && previous ? [...previous, ...fence.lines] : fence.lines
      previous = lines
      const where = `${page.origin}:${fence.line + page.offset}`
      if (lines.some((l) => /^package main/.test(l))) {
        main.push({ where, lines })
        continue
      }
      let body = ''
      for (const step of assertions(lines)) {
        body += step.prefix + '\n'
        const expr = step.expr.trim()
        if (step.kind === '→') body += `check(${JSON.stringify(where)}, ${JSON.stringify(expr)}, ${show(expr)}, ${JSON.stringify(step.want)})\n`
        else if (step.kind) refused.push(`${where}: ${expr} is said to ${step.kind === 'throws' ? 'throw' : 'panic'}`)
      }
      bodies.push(`func example${bodies.length}() {\n${body}\n}\n`)
    }
  }
  assert.deepStrictEqual(refused, [], 'Go examples that say a statement throws or panics')
  const dir = Fs.mkdtempSync(Path.join(ROOT, 'go', 'sitecheck-'))
  try {
    const program = `package main

import (
\t"encoding/json"
\t"errors"
\t"fmt"
\t"os"
\t"sort"
\t"strconv"
\t"strings"
\t"sync"

\tpatrun "github.com/rjrodger/patrun/go"
)

var _ = errors.Is
var _ = sort.Strings
var _ sync.Mutex
var _ = patrun.Version

var failed = 0

func datum(d any) string {
\tif s, ok := d.(string); ok {
\t\treturn strconv.Quote(s)
\t}
\treturn fmt.Sprint(d)
}

func found[T any](d T, ok bool) string {
\tif !ok {
\t\treturn "not found"
\t}
\treturn datum(d)
}

func got[T any](d T, ok bool, err error) string {
\tif err != nil {
\t\treturn "error: " + err.Error()
\t}
\treturn found(d, ok)
}

func data[T any](list []T) string {
\tq := make([]string, len(list))
\tfor i, v := range list {
\t\tq[i] = datum(v)
\t}
\treturn "[" + strings.Join(q, ", ") + "]"
}

func entries[T any](list []patrun.Entry[T], err error) string {
\tif err != nil {
\t\treturn "error: " + err.Error()
\t}
\tif len(list) == 0 {
\t\treturn "[]"
\t}
\tb, err := json.Marshal(list)
\tif err != nil {
\t\treturn "error: " + err.Error()
\t}
\treturn string(b)
}

func cleared(ok bool, err error) string {
\tif err != nil {
\t\treturn "error: " + err.Error()
\t}
\treturn strconv.FormatBool(ok)
}

func check(where, expr, got, want string) {
\tif got != want {
\t\tfmt.Printf("%s: %s gave %s, the page says %s\\n", where, expr, got, want)
\t\tfailed++
\t}
}

${bodies.join('\n')}
func main() {
${bodies.map((_, i) => `\texample${i}()`).join('\n')}
\tif failed > 0 {
\t\tos.Exit(1)
\t}
}
`
    Fs.writeFileSync(Path.join(dir, 'main.go'), program)
    const run = ChildProcess.spawnSync('go', ['run', '.'], { cwd: dir, encoding: 'utf8', env: { ...process.env, GOWORK: 'off' } })
    assert.strictEqual(run.status, 0, `the Go examples:\n${run.stdout}${run.stderr}`)
    for (const { where, lines } of main) {
      const pdir = Fs.mkdtempSync(Path.join(ROOT, 'go', 'sitecheck-'))
      try {
        const src = lines.join('\n')
        Fs.writeFileSync(Path.join(pdir, 'main.go'), src)
        const ran = ChildProcess.spawnSync('go', ['run', '.'], { cwd: pdir, encoding: 'utf8', env: { ...process.env, GOWORK: 'off' } })
        assert.strictEqual(ran.status, 0, `${where}:\n${ran.stderr}`)
        const said = lines.flatMap((l) => {
          const m = /fmt\.Println\([^)]*\)\s*\/\/ (?:prints )?(.*)$/.exec(l)
          return m ? [want(m[1])] : []
        })
        assert.deepStrictEqual(ran.stdout.trimEnd().split('\n'), said, `${where}: what the program prints`)
      } finally {
        Fs.rmSync(pdir, { recursive: true, force: true })
      }
    }
  } finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
})

// Every Go example as gofmt lays it out, a fragment as the body of a
// function.
test('every Go example is laid out as gofmt lays it out', { skip: !hasGo() && 'go is not installed' }, () => {
  const unformatted = []
  for (const page of checkedPages()) {
    for (const fence of fences(page.markdown)) {
      if (fence.info.split(/\s/)[0] !== 'go') continue
      const whole = fence.lines.some((l) => /^package /.test(l))
      const top = /^(import|type|func|var|const) /.test(fence.lines[0] || '')
      const body = fence.lines.map((l) => (l && !whole && !top ? '\t' + l : l)).join('\n')
      const src = whole ? body + '\n' : top ? `package p\n\n${body}\n` : `package p\n\nfunc _() {\n${body}\n}\n`
      const ran = ChildProcess.spawnSync('gofmt', [], { input: src, encoding: 'utf8' })
      if (ran.status !== 0 || ran.stdout !== src) {
        unformatted.push(`${page.origin}:${fence.line + page.offset}`)
      }
    }
  }
  assert.deepStrictEqual(unformatted, [], 'Go examples gofmt would change')
})

// How the Go program writes the value of an assertion. A statement that
// is one call of a router's method is written by what the method gives:
// Find and FindExact as the data, or `not found`; Get the same, or `error:`
// and the error's text; Collect and CollectExact as a list of the data;
// Matches, List and ListExact as the JSON of the entries, or `error:` and
// the text; Remove as true or false, or `error:` and the text. Data that
// is a string is quoted. Anything else is written as fmt prints it.
function show(expr) {
  const call = /^[\w.]+\.(\w+)\([^]*\)$/.exec(expr)
  const method = call ? call[1] : ''
  if (method === 'Find' || method === 'FindExact') return `found(${expr})`
  if (method === 'Get') return `got(${expr})`
  if (method === 'Collect' || method === 'CollectExact') return `data(${expr})`
  if (method === 'Matches') return `entries(${expr}, nil)`
  if (method === 'List' || method === 'ListExact') return `entries(${expr})`
  if (method === 'Remove') return `cleared(${expr})`
  return `fmt.Sprint(${expr})`
}

function hasGo() {
  return ChildProcess.spawnSync('go', ['version']).status === 0
}

test('the site says which release it describes', () => {
  const { pages, files } = site()
  for (const page of pages) {
    const html = files.get(page.path).toString()
    assert.ok(html.includes(RELEASE.label), `${page.path}: its footer does not name the release`)
    if (page.section !== null) {
      assert.ok(html.includes(RELEASE.page), `${page.path}: the release it describes`)
      assert.strictEqual(html.includes('<p class="unreleased">'), UNRELEASED.length > 0, `${page.path}: its notice`)
      assert.ok(html.includes(RELEASE.notice), `${page.path}: what its notice says`)
    }
  }
  assert.ok(files.get('llms.txt').toString().includes(RELEASE.site), 'llms.txt: the release it describes')

  // With no unreleased changes, the site describes the published versions.
  const published = release([])
  assert.strictEqual(published.label, `patrun ${VERSION} for JavaScript, ${GO_VERSION} for Go`)
  assert.strictEqual(published.page, `This page describes patrun ${VERSION} for JavaScript and ${GO_VERSION} for Go.`)
  assert.strictEqual(published.notice, '')
  assert.ok(!/next release|not yet published/.test(JSON.stringify(published)))

  // With some, it describes the release that follows them, and links to
  // the changes of each port that has some.
  const one = release([{ dir: 'go', name: 'the Go module' }])
  assert.match(one.label, /^The next release of patrun, after /)
  assert.match(one.page, /^This page describes the next release of patrun, which follows /)
  assert.match(one.notice, /which is not yet published\./)
  assert.ok(one.notice.includes(`${REPOSITORY}/blob/${BRANCH}/go/CHANGELOG.md#unreleased`))
  assert.ok(!one.notice.includes('ts/CHANGELOG.md'))
  assert.match(one.site, /is not yet published, is$/)
  for (const text of Object.values(one)) {
    assert.ok(text.includes(VERSION) && text.includes(GO_VERSION), 'the versions it follows')
  }
})

test('the package homepage is the site', () => {
  assert.match(HOMEPAGE, /^https:\/\/[^/]+(\/[^/]+)?$/, 'package.json homepage, with no trailing slash')
})

module.exports = { site, fences }
