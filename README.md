# patrun

[![npm](https://img.shields.io/npm/v/patrun)](https://www.npmjs.com/package/patrun)
[![CI](https://github.com/rjrodger/patrun/actions/workflows/build.yml/badge.svg)](https://github.com/rjrodger/patrun/actions/workflows/build.yml)
[![go](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fproxy.golang.org%2Fgithub.com%2Frjrodger%2Fpatrun%2Fgo%2F%40latest&query=%24.Version&label=go)](https://pkg.go.dev/github.com/rjrodger/patrun/go)

patrun matches an object's properties against a set of patterns, and
gives the data of the pattern that matches most specifically. It is
built twice, for JavaScript and TypeScript and for Go, and the two
ports give the same answers. The documentation of both is at
[rjrodger.github.io/patrun](https://rjrodger.github.io/patrun/).

## Install

| Language | Command |
|---|---|
| JavaScript or TypeScript, Node.js 24 or later | `npm install patrun` |
| Go 1.24 or later | `go get github.com/rjrodger/patrun/go` |

## Layout

| Path | What it is |
|---|---|
| `ts/` | the npm package `patrun`, written in TypeScript, and its tests |
| `go/` | the Go module `github.com/rjrodger/patrun/go`, and its tests |
| `test/data/` | the test rows both ports run |
| `spec/` | the Lean 4 definition of what a router answers, which checks and writes the shared rows |
| `docs/` | the documentation site, and `docs/contributing/` for contributors |

## Contributing

A clone builds and tests both ports with `make`:

<!-- test: skip runs the builds and the test suites -->
```sh
make install
make build
make test
```

[`docs/contributing/building.md`](docs/contributing/building.md) says
what each runs and how a release is made, and
[`docs/contributing/site.md`](docs/contributing/site.md) how the site is
built. [`AGENTS.md`](AGENTS.md) is the guide for coding agents, and
[`DEV-PROCESS.md`](DEV-PROCESS.md) and
[`STYLE-GUIDE.md`](STYLE-GUIDE.md) say how work and documentation are
done.

## Licence

Copyright (c) 2013-2025, Richard Rodger and other contributors. MIT:
see [`LICENSE`](LICENSE).
