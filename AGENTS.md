# Agents guide: patrun

`CLAUDE.md` is a link to this file.

patrun matches an object's properties against a set of patterns, and
gives the data of the most specific pattern that matches. It ships as
the npm package `patrun`, written in TypeScript, and as the Go module
`github.com/rjrodger/patrun/go`, which give the same answers. The
documentation site is `https://rjrodger.github.io/patrun`.

## Layout

| Path | What it is |
|---|---|
| `src/` | the TypeScript source of the npm package |
| `dist/` | the package as `tsc` builds it, committed |
| `go/` | the Go module |
| `test/` | the npm package's tests, and `test/data/`, the rows both ports run |
| `test/types/` | the type tests, compiled by `npm run test-types` |
| `test/site.js` | the site's build and checks |
| `spec/` | the Lean 4 definition of what a router answers |
| `docs/` | the documentation site, and `docs/contributing/`, the contributor pages it does not publish |
| `DEV-PROCESS.md`, `STYLE-GUIDE.md` | how work and documentation are done, copied from rjrodger/agent-info |
| `ADR.md` | the decision record, which only the maintainer adds to |
| `admin/` | administration notes and scripts, the documentation gates among them (`admin/scripts/`) |
| `sketch/` | working files, to be ignored; the prompt log, `sketch/PROMPT-LOG.md` |

## How work is done

[`DEV-PROCESS.md`](DEV-PROCESS.md) is how work is done here. Two rules
from it bind every session:

- **The prompt log.** Every prompt is appended to
  `sketch/PROMPT-LOG.md`, under its rules, before its work starts.
- **Documentation stays true.** A change that makes a page under
  `docs/` untrue corrects the page in the same change.

The comment gate `DEV-PROCESS.md` describes is not yet adopted here.

Both ports change together: a change of behaviour in one is made in the
other in the same change, with a row in `test/data/` that both run.

## Build and test

```sh
npm install
make build
make test
```

[`docs/contributing/building.md`](docs/contributing/building.md) says
what each runs, and how a release is made.

## The documentation site

The site is the Markdown under `docs/`, built by `test/site.js` and
published from `master` by `.github/workflows/pages.yml`.
[`docs/contributing/site.md`](docs/contributing/site.md) says how the
build works. Every page follows [`STYLE-GUIDE.md`](STYLE-GUIDE.md).

A page's kind is its directory: `docs/tutorials/` tutorials,
`docs/how-to/` how-to guides, `docs/reference/` reference, and
`docs/explanation/` explanation. Each `index.md`, `docs/index.md` and
`docs/404.md` are navigation. The tutorials are
`docs/tutorials/first-router.md` and `docs/tutorials/first-router-go.md`.
The pages under `docs/contributing/` are contributor pages. `README.md`
and `go/README.md` are published pages, which npm and the Go module's
documentation show.

`test/site.js` is the harness for the pages' examples: it runs every
`js` and `go` fence on the site and in the two READMEs against the
package in this checkout, and fails on any other fence that no
`<!-- test: skip REASON -->` excuses. `docs/contributing/site.md`
states the directives and the assertions.

The documentation gates, from the repository root, before a push that
changes a page:

```sh
node admin/scripts/prose-gate.cjs
vale --minAlertLevel=error $(node admin/scripts/prose-gate.cjs --list)
node admin/scripts/vale-counts.cjs
npm run build && npm run test-site
```

`.github/workflows/docs.yml` runs them on every push and pull request.

### Terms

| Term | Means | Never swapped with |
|------|-------|--------------------|
| router | what `patrun()` and `patrun.New()` make | matcher, on a published page |
| pattern | a map of keys to values that holds data | rule, in reference |
| query | what `find` is asked about | subject, except in the deprecated type name |
| matcher | the glob or interval support a router is given | router |
| port | the npm package or the Go module | build |
| customiser | the function given to `patrun` in place of options | plugin |
