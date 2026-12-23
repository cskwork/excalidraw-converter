# ADR 0004: Draw in the browser when Claude is not available

Status: accepted (2026-12-23)

## Context

The hosted app could not convert anything: every request ended in HTTP 500 because no Claude Code
session exists there (ADR 0001). Visitors could only load a fixed sample. A key, an account or a paid
service must not become necessary.

## Decision

Add a second engine, `src/lib/local-engine`, that runs in the browser and follows explicit notation:
arrows, steps, outlines, Mermaid, CSV, JSON, XML, HTML, and clear pictures of diagrams. It is the only
engine on Vercel (`src/app/page.tsx` checks `VERCEL`) and a choice beside Claude on local runs.
`/api/convert` is unchanged.

Layout uses `@dagrejs/dagre` (MIT, no DOM), loaded with the engine and not with the first paint.

## Consequences

- Input stays on the device, and results are repeatable and immediate.
- The engine does not understand prose. It reads each sentence as a step and says so, and it refuses
  input with nothing to connect rather than inventing structure.
- Image tracing finds shapes and lines but reads no text. Lines are followed straight through a crossing;
  where the picture allows more than one reading, the status asks for a check.

## Alternatives considered

- Routing everything through Mermaid: it brings a layout engine, but text sizes and arrow bindings are
  harder to control, and labels would have to be escaped into its syntax.
- An in-browser language model or OCR: a download of many megabytes for uncertain results.
- Falling back silently when Claude fails: it would hide which engine drew the result.
