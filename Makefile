.PHONY: test assets build browser-test web

test:
	cd experiments/go-errgroup-cancellation && go test -mod=vendor -race -count=100 ./solution
	cd web && npm test

assets:
	bash scripts/build-browser-assets.sh

build: assets
	cd web && npm run build

browser-test: build
	cd web && npm run test:browser

web: assets
	cd web && npm run dev
