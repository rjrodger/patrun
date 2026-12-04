# Building and testing

patrun is two ports in one repository: the npm package, written in
TypeScript under `src/` and built into `dist/`, and the Go module under
`go/`. The `Makefile` runs both.

```sh
npm install
make build
make test
```

`make test` runs `npm test`, which checks the types and runs the tests
under `test/`, and `go test` in `go/`. The rows in `test/data/` are
shared by both ports, so a change of behaviour is a change to a row
both must pass.

## The definition

`spec/` holds the Lean 4 definition of what a router answers. With Lean
4.24.1 installed, `make spec` checks every proof, checks the shared rows
against the definition, and writes the rows it generates into
`test/data/spec.tsv`.

## The documentation

The site's test, `npm run test-site`, builds the site and runs every
example on it: see [the site](site.md). The prose gates run from the
repository root, before a push that changes a page:

```sh
node admin/scripts/prose-gate.cjs
vale --minAlertLevel=error $(node admin/scripts/prose-gate.cjs --list)
node admin/scripts/vale-counts.cjs
npm run build && npm run test-site
```

`.github/workflows/docs.yml` runs them on every push and pull request.

## Releasing

Releases are made by the Publish workflow,
`.github/workflows/publish.yml`, run by hand from the Actions tab. It
publishes the npm package with npm trusted publishing, so no npm token
is stored anywhere, and tags the Go module. The comments at the top of
the workflow say how to run it and what npmjs.com must be told once.

What each release changed is in `CHANGELOG.md` for the npm package and
`go/CHANGELOG.md` for the Go module. The workflow gives each GitHub
release what its changelog says under the heading of the version, so
write that section before releasing.
