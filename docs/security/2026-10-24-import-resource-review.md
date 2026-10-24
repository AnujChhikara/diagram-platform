# Import and preview resource review — 2026-10-24

This is a focused source and local runtime review, not a penetration test, dependency audit or production certification. It follows the separate auth review. Changes are in `344860f` and `7b1f9af`.

## Findings corrected locally

Unbounded Node draw.io/PNG inflation and browser embedded-source decompression could expand small compressed inputs into large allocations. The new readers bound output before collecting it, apply decoded-size limits to plain inputs too, and give actionable limit errors. Node metadata writers reject oversized source payloads instead of creating an image the reader cannot recover. Browser file size is checked before reading its bytes.

PNG readers reject truncated chunk lengths, malformed source headers and unknown compression methods. Source JSON rejects null/array maps and requires an own entry key; inherited names no longer satisfy validation. Out-of-range numeric entities in draw.io labels remain literal rather than throwing a RangeError. Shared request sources/imports now count UTF-8 bytes; inherited request entry names are rejected before compilation.

Preview limits previously counted only entry declarations. A valid imported model with 501 services had zero entry declarations and bypassed that check. Both preview paths now count entry plus imported declarations before layout. This is conservative: a small view of a larger model can be rejected. It is an explicit resource bound, not a semantic or rendering defect.

| Boundary | Limit |
|---|---|
| Shared render source | 256 KiB UTF-8 per file; existing file-count/body guards remain |
| Shared generic import text | 2 MiB UTF-8 |
| Decoded draw.io XML | 2 MiB; percent-encoded inflate intermediate bounded to 6 MiB |
| Decoded embedded-source JSON | 8 MiB |
| Embedded image input | 32 MiB |
| Candidate/destination preview declarations | 500 across entry and imported models |
| Preview scene items | 5,000 before quality evaluation |

## Runtime evidence

The full local suite passed **89 files, 1,166 tests, 23 skipped**. Root/web/cloud typechecks, web build and a production Worker dry-run passed. After minor error-copy edits, seven focused files passed 87 tests.

A fresh headless Brave context exercised the actual browser metadata reader using the native Blob, DecompressionStream and Web Streams APIs. A normal source-bearing PNG recovered its entry; compressed source just beyond 8 MiB was refused with the limit message. Focused tests also cover multibyte boundaries, cancellation rejection, lock cleanup and malformed metadata. This is reader-level browser evidence, not a full mobile drop-flow certification.

The isolated local application accepted a small compressed draw.io diagram, rejected oversized plain input at the shared text guard, and rejected an over-limit compressed intermediate with the decoded-model limit message. No huge bomb was allocated: fixtures stayed at their configured boundary plus a small amount.

An isolated Miniflare/workerd probe used an output cap of only 100 bytes: 90 bytes succeeded; 101 bytes raised a code-less `RangeError("Memory limit exceeded")`. Node uses `ERR_BUFFER_TOO_LARGE` instead. The importers recognize both exact limit-error shapes while preserving corruption errors. The installed workerd supported compatibility date 2026-10-13; this temporary probe used that date without changing project configuration or deploying anything. It verifies local native behavior, not production behavior.

The browser imports source limits through a declared portable package subpath. The workspace-only lockfile change is three lines; no external dependency or privacy setting changed. An initial offline install lacked cached registry metadata, so only the local link entry was updated; subsequent checks validated the lockfile and built successfully.

## Limits of this review

No production OAuth, deployment, remote migration, real credential or external host was exercised. The CLI still reads an image before the library checks its 32 MiB buffer size; a pre-read filesystem check is separate follow-up. General renderer/transport abuse, dependency risk, restore procedures, accessibility and actual host insertion remain separate release checks. Passing this suite does not prove arbitrary diagrams legible or every input safe.
