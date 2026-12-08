# Building and testing

patrun is two ports in one repository: the npm package in `ts/`,
written in TypeScript under `ts/src/` and built into `ts/dist/`, and the
Go module in `go/`. The `Makefile` runs both, from the repository root.

```sh
make install
make build
make test
```

`make install` runs `npm ci` in `ts/`. `make build` runs `tsc` in
`ts/`, which writes `ts/dist/`, and `go build` in `go/`. `make test`
runs `npm test` in `ts/`, which compiles the type tests in
`ts/test/types/` and runs the tests `ts/test/*.test.js`, and `go test`
in `go/`. The rows in the top-level `test/data/` are shared by
both ports, so a change of behaviour is a change to a row both must
pass.

## The definition

`spec/` holds the Lean 4 definition of what a router answers. With Lean
4.36.0 installed, `make spec` checks every proof, checks the shared rows
against the definition, and writes the rows it generates into
`test/data/spec.tsv`.

## The documentation

The site's test, `make test-site`, builds the site and runs every
example on it: see [the site](site.md). The prose gates run from the
repository root, before a push that changes a page:

```sh
node admin/scripts/prose-gate.cjs
vale --minAlertLevel=error $(node admin/scripts/prose-gate.cjs --list)
node admin/scripts/vale-counts.cjs
make test-site
```

`.github/workflows/docs.yml` runs them on every push and pull request.

## Releasing

Releases are made by the Publish workflow,
`.github/workflows/publish.yml`, run by hand from the Actions tab. It
publishes the npm package with npm trusted publishing, so no npm token
is stored anywhere, and tags the Go module. The comments at the top of
the workflow say how to run it and what npmjs.com must be told once.

What each release changed is in `ts/CHANGELOG.md` for the npm package and
`go/CHANGELOG.md` for the Go module. The workflow gives each GitHub
release what its changelog says under the heading of the version, so
write that section before releasing.

A change that no release has yet goes under `## Unreleased` in the
changelog of its port. While either changelog has that part, every page
of the site says that it describes the next release, which is not yet
published: see [the site](site.md). To release, name the version in
place of `Unreleased`, and in `ts/package.json` or `go/patrun.go`.
