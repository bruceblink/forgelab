# ForgeLab UI Design Context

## Product surface

ForgeLab is a browser-native, Local-first systems engineering lab. The primary user is an experienced programmer who wants to resume an experiment, edit authorized source files in a fixed Go module, compile and run it inside an Unkernel Guest, and inspect local evidence. The product has three connected surfaces.

- Personal space organizes experiments, local progress, the current run, and the path into the debug workspace.
- Experiment workspace keeps runtime controls, source editing, test evidence, output, and structured results together.
- Administrator space presents catalog integrity, static release checks, access roles, and license/source obligations.

The browser is the execution boundary. The target design is the [Unified Runner Contract](runner/contract/contract.md); it is not yet implemented. Fixed and editable experiments use one complete-module pipeline, and the UI must not offer a legacy execution mode. UI copy must describe local state and evidence without implying a trusted server result.

## Visual direction

ForgeLab uses the calm, instrument-like language of the Unkernel website while keeping its own structure and wording. The page uses graphite surfaces, thin blue-gray dividers, precise cyan and green status colors, and monospaced system facts. The one expressive element is the live status signal. Layout and typography carry the hierarchy.

## Token mapping

The source of truth for the current token mapping is `web/src/style.css`.

| Token | Runtime value | Use |
|---|---|---|
| `--bg` | `#090e15` | page background |
| `--surface` | `#101823` | primary panels |
| `--surface-raised` | `#151f2c` | selected navigation and controls |
| `--line` | `#2a3a4b` | separators and quiet borders |
| `--accent` | `#6ddbd0` | local and success state |
| `--accent-strong` | `#54c4ff` | primary action and focus |
| `--amber` | `#f3c56d` | active or in-progress state |
| `--danger` | `#ff8585` | failure, timeout, and cancellation |

Interface text uses Instrument Sans with a system fallback. Runtime facts, source code, hashes, and command output use IBM Plex Mono with a system fallback. Body copy uses relative units and unitless line heights so browser text scaling can reflow the layout.

## Behavior contracts

- The top-level space switch changes between Personal and Administrator without starting a run.
- The Personal space keeps the current experiment and its run controls visible. “打开详情调试区” opens the source editor in place.
- A valid run exposes `queued`, `running`, and one terminal state through `#state`. Runtime phases are announced through `#phase`.
- The source editor keeps each authorized file's entered value after validation failure. Errors are associated with the relevant file and do not replace source text. Fixed experiments are read-only. Historical drafts may be exported; no legacy runner fallback is allowed.
- Output regions scroll independently and reserve scrollbar space. Long logs never widen the page.
- The Administrator surface is a static UI gated by current Keystone capabilities (or configured Auth0 fallback claims). This is not server-side authorization; production login, refresh/logout and privileged entitlement tests remain open. Offline preview must not cache authentication or entitlement responses.
- Spatial motion is opt-in for users without reduced-motion preference. Reduced-motion users receive the same final states without smooth scrolling or spatial transitions.

## Responsive contract

At wide widths, the page uses a side experiment rail and a two-column primary workspace. At medium widths, the rail becomes a horizontal experiment shelf. At narrow widths, cards, output, and administrator panels stack into one column. The DOM order follows the visual reading order and the controls remain keyboard reachable.
