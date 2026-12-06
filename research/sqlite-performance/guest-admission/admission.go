// Package admission contains bounded, test-only SQLite Guest admission probes.
// No runtime registration or host fallback is provided.
package admission

const (
	DriverModule  = "modernc.org/sqlite"
	DriverVersion = "v1.61.1"
	LibcVersion   = "v1.79.0"
	SQLiteVersion = "3.54.1"
	GoVersion     = "go1.27.4"
	Schema        = "sqlite-guest-admission/v1"
)
