.PHONY: all install build test clean install-ts build-ts build-go test-ts test-go test-site clean-ts clean-go publish-go tags-go reset spec

all: build test

install: install-ts

build: build-ts build-go

test: test-ts test-go

clean: clean-ts clean-go

# TypeScript, the npm package, in ts/
install-ts:
	cd ts && npm ci

build-ts:
	cd ts && npm run build

test-ts:
	cd ts && npm test

# The documentation site, built and its examples run against both ports.
test-site: build-ts
	cd ts && npm run test-site

clean-ts:
	rm -rf ts/dist

# Go, the module in go/
build-go:
	cd go && go build ./...

test-go:
	cd go && go test -v ./...

clean-go:
	cd go && go clean

# The definition (spec/), with Lean 4.36.0: check every proof, check the
# shared rows against the definition, and write the rows it generates.
# The build fails on a warning, and so on a proof left as `sorry`.
spec:
	cd spec && lake build --wfail
	cd spec && lake exe oracle rows > ../test/data/spec.tsv
	cd spec && lake exe oracle check ../test/data

# Releases are made by the Publish workflow, .github/workflows/publish.yml,
# which publishes the npm package without a token and tags the Go module.
# This is the local equivalent for the Go module: make publish-go V=0.1.7
publish-go: test-go
	@test -n "$(V)" || (echo "Usage: make publish-go V=x.y.z" && exit 1)
	sed -i '' 's/^const Version = ".*"/const Version = "$(V)"/' go/patrun.go
	git add go/patrun.go
	git commit -m "go: v$(V)"
	git tag go/v$(V)
	git push origin master go/v$(V)
	if command -v gh >/dev/null 2>&1; then gh release create go/v$(V) --title "go/v$(V)" --notes "Go module release v$(V)"; fi

tags-go:
	git tag -l 'go/v*' --sort=-version:refname

reset:
	cd ts && npm run reset
	cd go && go clean -cache
	cd go && go build ./...
	cd go && go test -v ./...
