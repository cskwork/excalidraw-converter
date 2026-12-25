# Excalidraw Converter

Turn text, Mermaid, text files, and images into editable Excalidraw diagrams, in the browser or with Claude.
Live interface: [excalidraw-converter.vercel.app](https://excalidraw-converter.vercel.app) (see the hosted-demo note below).

[![CI](https://github.com/cskwork/excalidraw-converter/actions/workflows/ci.yml/badge.svg)](https://github.com/cskwork/excalidraw-converter/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

> **Hosted demo note.** The hosted site draws with the on-device engine: rules that run in your
> browser, with no key, no account and no upload. The Claude engine needs the Claude Code CLI session
> of the machine running the server, so it is offered only when you run the app yourself.

## What each engine does

| Input | On this device (everywhere) | Claude (local run) |
|-------|-----------------------------|--------------------|
| Text | Arrow notation (`A -> B: label`), numbered steps, outlines, one step per sentence with a branch for each condition ("if …", "~하면") | Free-form descriptions |
| Mermaid | Flowchart (databases stay cylinders, subgraphs become areas), sequence, class | Read as text |
| `.csv` | Table, or a graph from `from`/`to` or `parent`/`manager` columns (ids or names) | Free-form |
| `.json`, `.xml` | Linked records; `nodes` + `edges` JSON becomes that graph | Free-form |
| `.md`, `.txt`, `.html` | Same as text | Free-form |
| Image | Traces clear boxes, ellipses, diamonds and the lines between them; text is not read, so you type it box by box beside the matching piece of the picture | Photos, handwriting, text |

Every result can be edited, copied as shapes for Excalidraw or as an image, or downloaded as PNG, SVG
or `.excalidraw`. A canvas that a new diagram replaces can be brought back with **Previous drawing**
or from **Earlier** (the last eight, in this browser).

The interface speaks English and Korean. It follows the browser language; the key beside the theme key
switches it and remembers the choice in a cookie (`excalidraw-converter-lang`), so the page is rendered per request.

## Problem

Drawing a diagram by hand means placing shapes, labelling them, and wiring arrows, even when the
content already exists as notes, a Markdown file, or a whiteboard photo. This app sends that input
to Claude, gets back native Excalidraw elements (shapes, bound text, arrows), checks them on the
server, and drops them into a real Excalidraw editor where every element can still be moved,
restyled, or exported.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["ConverterApp.tsx<br/>Text / File / Image panel"]
    CC["lib/convert-client.ts<br/>upload checks, error mapping"]
    EX["ExcalidrawWrapper.tsx<br/>Excalidraw editor"]
    LS[("localStorage<br/>scene, draft, mode, theme")]
    SM["lib/sample-diagram.ts<br/>offline sample"]
    LE["lib/local-engine<br/>read, lay out, trace"]
  end
  subgraph "Next.js server"
    RT["app/api/convert/route.ts<br/>validate, build prompt"]
    MB["lib/magic-bytes.ts"]
    PR["lib/excalidraw-prompt.ts"]
    AU["lib/assert-oauth-auth.ts"]
    EH["lib/element-helpers.ts<br/>validateElements, autoLayout"]
    TMP[("OS temp dir<br/>uploaded image")]
  end
  SDK["Claude Agent SDK<br/>query(), model sonnet"]
  CLI["Claude Code CLI<br/>OAuth session"]

  UI --> CC -->|"POST multipart /api/convert"| RT
  RT --> MB
  RT --> PR
  RT --> AU
  RT -->|"image only"| TMP
  RT --> SDK --> CLI
  SDK -->|"JSON array text"| RT
  RT --> EH -->|"{ elements, summary }"| UI
  UI --> EX
  UI <--> LS
  SM --> EX
  UI -->|"on this device"| LE --> EX
```

The full component breakdown, data flow, and failure handling are in
[docs/architecture.md](docs/architecture.md).

## Key technical decisions

- **Two engines behind one key.** `src/lib/local-engine` turns input into a drawing with plain rules:
  readers (`read-*.ts`), Dagre layout (`layout.ts`) and a pixel tracer (`trace-image.ts`, `split-crossings.ts`) are pure and
  unit tested; only `index.ts` touches the DOM. It says what it left out instead of guessing.
  [ADR 0004](docs/adr/0004-on-device-engine.md)
- **No API key; the server borrows the local Claude Code session.** `src/lib/assert-oauth-auth.ts`
  refuses to run if `ANTHROPIC_API_KEY` is set, so the Agent SDK always uses Claude Code's OAuth
  login and no key ever exists in the app, the browser, or the deployment.
  Trade-off: the Claude engine is not available on the hosted demo. [ADR 0001](docs/adr/0001-claude-code-oauth-instead-of-api-key.md)
- **The model writes Excalidraw JSON; the server does not trust it.** `src/lib/excalidraw-prompt.ts`
  gives the element schema and layout rules; `src/app/api/convert/route.ts` pulls the JSON array out
  of the reply (fenced or bare), and `src/lib/element-helpers.ts` drops elements without a known
  type, id, x, and y, renames duplicate ids, fills defaults, and re-grids shapes that overlap.
  [ADR 0002](docs/adr/0002-model-emits-excalidraw-json-server-validates.md)
- **Uploads are treated as untrusted.** Image bytes are checked against the declared MIME type
  (`src/lib/magic-bytes.ts`), the temp file name comes from the MIME type rather than the user's file
  name, text is wrapped in `<user_content>` with an instruction not to follow it, and the agent runs
  one turn with only the `Read` tool (images only) and a `maxBudgetUsd: 0.25` cap.
  [ADR 0003](docs/adr/0003-untrusted-input-handling.md)
- **Failures map to messages a user can act on.** `src/lib/convert-client.ts` turns a generic 5xx
  into "the engine isn't reachable" with a key that draws the same input on the device, and separates input errors,
  timeouts, cancellations, and network errors. The client aborts at 130 s, just after the server's
  120 s race in `route.ts`.

## Run locally

Prerequisites: Node.js 18.18+ (CI uses Node 20) and the
[Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code), signed in. Make sure
`ANTHROPIC_API_KEY` is **not** set in the server's environment.

```bash
git clone https://github.com/cskwork/excalidraw-converter.git
cd excalidraw-converter
npm ci
npm run dev        # http://localhost:3000
```

`./start.sh` installs dependencies if needed and starts the dev server; `./start.sh prod` builds and
runs the production server.

Limits enforced by the API route: text up to 100,000 characters (longer text is truncated), files and
images up to 10 MB; images must be PNG, JPEG, GIF, or WebP; documents `.txt .md .json .csv .xml .html`.

## Testing

Run on 2026-12-25 (macOS), same commands as CI:

| Command | Result |
|---------|--------|
| `npx tsc --noEmit` | no errors |
| `npx eslint . --max-warnings 0` | no issues |
| `npm run test:coverage` (Vitest, 15 files) | **384 passed, 0 failed, 0 skipped**; `src/lib` coverage about 92% statements, 88% branches |
| `npx playwright test` (Chromium, 9 specs) | **55 passed, 0 failed, 0 skipped** |
| `npm run build` | succeeds |

Set `E2E_PORT` when port 3000 is taken.

Unit tests cover `src/lib/*` and the `/api/convert` route with the Agent SDK mocked
(`src/app/api/convert/__tests__/route.test.ts`). The Playwright specs start `npm run dev` and stub
`/api/convert` with `page.route`, so neither suite calls Claude.

CI (`.github/workflows/ci.yml`) runs these on every push and pull request to `main`.

## Limitations and next steps

- The on-device engine follows notation; in prose it recognises sentences, order and common English and Korean conditions, and nothing else. It ends a branch
  whose words say that something went wrong, joins the others to the next sentence, and says which it did. Image tracing needs a clear
  picture, closes gaps in an outline up to 2% of the picture's longer side, does not read text, says how many lines
  or words it could not copy, and leaves the arrowhead off when lines touch or
  the direction is unclear. A line is followed straight through a crossing; where lines share a trunk or
  run together the status asks you to check which shapes they join.
- It draws at most 150 boxes and 400 arrows, or a table of 40 rows by 10 columns, and says when it stops.
- Pictures placed on the canvas by hand are not part of the saved session, as before.
- `/api/convert` has no requester authentication or rate limiting; it relies on running locally.
- When `autoLayout` re-grids overlapping shapes it moves shapes and their bound text, but not arrows,
  so arrows can point at old positions until edited.
- No streaming: the user waits for the whole reply (up to 120 s).

## Fixed on this branch

- The upload panel accepts `.xml` and `.html` and upper-case extensions, but the API only accepted
  four lower-case extensions plus a MIME list without `text/xml`, so a `.xml` file or `NOTES.MD`
  sent with an empty MIME type got HTTP 415. The route now reuses the panel's `DOCUMENT_EXTENSIONS`
  case-insensitively and accepts `text/xml`.
- `npm run dev` never hydrated because the Content-Security-Policy blocked the eval that Next.js uses in
  development, which also failed 36 of 41 Playwright tests. Development now allows it; the production
  policy is unchanged.
- The CI lint job had failed on every run because ESLint 9 found no `eslint.config.*`; added the
  Next.js flat config.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start development server |
| `npm run build` | Production build |
| `npm run start` | Start production server |
| `npm run lint` | Run ESLint (`next lint`) |
| `npm test` | Run unit tests (Vitest) |
| `npm run test:watch` | Run tests in watch mode |
| `npm run test:coverage` | Unit tests with coverage (80% thresholds on `src/lib`) |

## More docs

- [docs/architecture.md](docs/architecture.md): components, data flow, failure handling
- [docs/adr/](docs/adr/): architecture decision records
- [PRODUCT.md](PRODUCT.md) and [DESIGN.md](DESIGN.md): product brief and visual design system
- [docs/asset-register.md](docs/asset-register.md): origin of shipped images
- [docs/production-readiness-report-2026-03-31.md](docs/production-readiness-report-2026-03-31.md): earlier review (historical)
- [CONTRIBUTING.md](CONTRIBUTING.md)

## License

MIT, see [LICENSE](LICENSE).
