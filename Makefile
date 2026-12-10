.PHONY: test assets build browser-test web

test:
	cd experiments/go-errgroup-cancellation && go test -mod=vendor -race -count=100 ./solution
	cd web && pnpm test

assets:
	bash scripts/build-browser-assets.sh

build: assets
	cd web && pnpm run build

browser-test: build
	cd web && pnpm run test:browser

web: assets
	cd web && pnpm run dev
