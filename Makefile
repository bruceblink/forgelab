.PHONY: test api web

test:
	cd api && go test ./...

api:
	cd api && go run ./cmd/server

web:
	cd web && npm install && npm run dev
