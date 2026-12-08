# The documentation site

The site at `https://rjrodger.github.io/patrun` is the Markdown under
`docs/`. That address is the `homepage` of `ts/package.json`. A Node
test, `ts/test/site.js`, builds the site: it renders each page with the
`@tabnas/markdown` package into `docs/layout.html`, then checks the
result. With `PATRUN_SITE_OUT=DIR` set, the test also writes the site
into `DIR`. From `master`, `.github/workflows/pages.yml` publishes what
the test writes.

```sh
make build-ts
cd ts && PATRUN_SITE_OUT=/tmp/patrun-site npm run test-site
```

The built site reads from a directory on disk as it reads from its
address, so open `/tmp/patrun-site/index.html` in a browser to view it.
After an edit, run the test again to rebuild.

## Pages and their kinds

A page's kind is its directory, one for each of the four kinds Diátaxis
defines: `docs/tutorials/`, `docs/how-to/`, `docs/reference/`, and
`docs/explanation/`. Each directory's `index.md` is navigation, and so
are `docs/index.md` and `docs/404.md`. The section index lists its
pages, which the build adds below the index's own text.

The pages under `docs/contributing/` are for someone working on patrun,
not with it. The build does not publish them.

A how-to guide shows the JavaScript first, then the Go under a heading
of its own, `## In Go`, where the Go port does the same.

## Front matter

A page starts with `title` and `description`, each on one line. The
description is one sentence. A page in its section's list also gives
`order`, its place in the list. The how-to guides are listed by group,
so each guide also names its `group`. The groups, and the sentence under
each, are `SECTIONS` in `ts/test/site.js`. The layout writes the page's one
`h1`, so the Markdown starts at `##`.

`{{version}}` in a page is the npm package's version, and
`{{go_version}}` the Go module's, read from `go/patrun.go`.

`{{release}}` names what the site describes. The build reads it from the
two changelogs. While neither has an `## Unreleased` part, the site
describes the published versions, and `{{release}}` names them. While
either has one, `master` holds changes that no release has. The site
then describes the next release: `{{release}}` says so, and a notice at
the head of every page says that the release is not yet published, with
a link to the changes of each port that has some. `release` in
`ts/test/site.js` writes each form.

## Links

A link between pages runs from the site's root, as
`/how-to/install.html` does. A link to a section's index names its
directory, as `/how-to/` does, and a link to the home page is `/`. The
build makes each link relative, so the site reads the same under
`/patrun/` as from a directory on disk. The test checks every link and
every `#anchor` against the files the build writes.

## Examples

Every `js` and `go` fence on a page, and in `README.md`,
`ts/README.md` and `go/README.md`, is run by the test against the package in this
checkout:

- `EXPR // → VALUE` asserts that `EXPR` gives `VALUE`, and `// → VALUE`
  on a line of its own asserts it of the statement before it. Text after two
  spaces is a note for the reader, unless the spaces are inside a quoted
  string, where they are part of the value.
- `// throws TypeError` asserts that the statement throws that error.
  Nothing in the Go module panics, so a Go fence that says `// throws`
  or `// panics` fails the test.
- `<!-- test: after -->` before a fence runs it on from the fence
  before, so a tutorial's steps build on each other.
- `<!-- test: skip REASON -->` before a fence leaves it out of the run, with a
  reason. Any other fence fails the test.

A JavaScript fence runs with `require('patrun')` giving the package
built in `ts/dist/`, so run `make build-ts` first.

A Go fragment runs as the body of a function. It has `patrun` in scope,
and the standard packages `encoding/json`, `errors`, `fmt`, `os`,
`sort`, `strconv`, `strings`, and `sync`. A statement that is one call of a router's method
shows by what the method gives:

| Method | Shows as |
|---|---|
| `Find`, `FindExact` | the data, or `not found` |
| `Get` | the data, `not found`, or `error:` and the error's text |
| `Collect`, `CollectExact` | a list of the data, as `["A", "B"]` |
| `Matches`, `List`, `ListExact` | the JSON of the entries, or `error:` and the error's text |
| `Remove` | `true` or `false`, or `error:` and the error's text |

Data that is a string shows in quotes. Any other expression shows as
`fmt.Sprint` gives it, so an error that is `nil` shows as `<nil>`.

A Go fence that is a whole program runs on its own, and each
`fmt.Println` line's comment is what it prints. Every Go fence is held
to `gofmt`'s layout.
