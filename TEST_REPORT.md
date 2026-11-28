# Verification report

Date: 2026-11-28. Development host: macOS, Node.js 26.10. This checkout implements the original Korean mobile workflow, student folders, and the original-solution reel addendum.

The hosting update adds two tests. The Supabase migration runs in an embedded PostgreSQL instance and verifies private storage, role restrictions, stale-writer rejection, and the shared cost limit. The hosted workflow test uses the actual server and persistence adapter, with local PostgreSQL and simulated Supabase HTTP and queue delivery. It checks login, photo retrieval, continuation across separate function invocations, approval, PDF export, and demo isolation. These tests use no hosted credentials or API credits.

## Automated results

`npm test`: **28 tests passed, 0 failed**. The command builds the trusted frontend player before running tests.

- A valid cubic shift has three distinct roots exactly for `2 < k < 6`, producing three integer values. Exact arithmetic, endpoint substitution/factorization, and choice uniqueness are checked.
- Strictly increasing `x³+3x=k`, a closed critical endpoint, duplicate correct choices, and wrong generated answers are rejected. Unsupported symbolic cases require tutor review.
- Source confirmation performs zero AI calls. A mocked uncached question uses recognition, analysis, reel, variant, and blind verification exactly once each. Images appear only in recognition; the blind solver receives no original analysis or generated answer/solution.
- Cached reel retrieval and repeated processing produce no additional model calls. A failed reel stage resumes without repeating completed original analysis.
- A **20-question batch** completes with at most **two concurrent model workers**. Individual reels become available before the entire batch finishes. This is a mocked integration run, not a live OpenAI throughput/cost benchmark.
- A low API budget flags a failed stage and leaves verification/approval incomplete; it never bypasses verification. Usage arithmetic counts uncached/cached input and total output separately, without adding reasoning tokens a second time.
- Source edits invalidate analysis, reels, review questions, and approval. Review-only edits preserve original reels and clear approval.
- The actual React/Remotion bundle is mounted in JSDOM: 20 feed slots mount only one active player. Play/pause, insight seek, replay, source/full-solution opening, mute activation, scrolling, offscreen unmount, and remount are exercised. The playback test observes **zero fetch/API calls**. Speed controls are wired to the official Player playback-rate prop; device timing is not benchmarked.
- Reel schemas reject stale revisions, wrong answers, invalid LaTeX/executable macros, timeline overlap/overflow, oversized math, invalid graph ranges/points/function identity, omitted domain/endpoints/cases, and unsupported scene types. Trusted geometry coordinates/segment indices are validated. Hand-checked easy derivative, average cubic/graph, and harder composed-cubic/case-split fixtures preserve the stored solution steps; these are not live-model accuracy benchmarks.
- The actual Korean UI handlers complete gallery upload, confirmation, analysis, generation, explicit tutor review, approval, PDF retrieval, folder navigation/renaming, and edit invalidation.
- Server restart restores folders, names, photos, questions, and approvals. Trash hides folders and their sessions; restoring recovers access.
- Authentication blocks unauthenticated private APIs. Operator and demo data stores are isolated; demo sessions cannot call live AI. Logout revokes access, and credentials are not returned in API/config/client-bundle responses. Environment-file precedence and Git ignore rules are checked.
- The fixed-test download reports a missing file and serves a configured PDF unchanged. The real level-test PDF has not been supplied.

## PDF verification

The approved student worksheet was generated through the real HTTP export endpoint, opened with PyMuPDF, rendered to PNG, and visually inspected. Korean text, the cubic equation/superscript, all five choices, and working space are visible without overlap. Extraction/bounds checks pass. Answers, explanations, reels, tutor/student/session labels, branding, and administrative markings are absent.

Artifact: `output/pdf/verified-worksheet.pdf` (generated/ignored, not committed). Reproduce with `npm test`, then run `scripts/check-pdf.py` using Python with `pymupdf` installed.

## Browser/device limits

The earlier workflow was inspected in Chrome's 390 × 844 responsive viewport, including photo zoom and source confirmation. On the current reel build, the browser access host remained unavailable and native Chrome snapshots stalled at a blank viewport. The local server independently returned HTTP 200 for `/`, `/app.js`, and `/api/config`, but the fresh phone visual walkthrough could not be completed. No new browser/physical-device visual pass is claimed.

A physical iOS/Android device, native Korean speech quality/synchronization, autoplay-policy behavior on hardware, real scrolling/graph/formula legibility in the new reel layout, and saving a PDF through a phone's OS viewer remain unverified. The Player is covered by actual-component DOM tests, not a hardware rendering test.

## Live API, costs, licensing, and billing

The default `gpt-6-luna` identifier, image input, structured output, reasoning options, and published standard rates were verified against official documentation. Local model-access checking reported that `OPENAI_API_KEY` was not configured. No live generation, live accuracy/p95 cost benchmark, paid TTS, fallback, payment, or credit-ledger test is claimed. Cost figures in mocked tests are synthetic, not measured operating costs.

The reported team size is two people. Current Remotion licensing was checked for that team size; no license purchase or payment integration occurred. Eligibility must be revisited if the organization grows.

## Run

`npm ci`, then `npm start`; open `http://localhost:3100`. On the same Wi-Fi, use `http://<Mac-IP>:3100`. Paste the API key only into the ignored local `.env.local` line `OPENAI_API_KEY=` and set `APP_PASSWORD` for the operator workspace. GitHub Actions Secrets do not automatically populate local files. See `README.md` for exact paths, phone instructions, retention/deletion behavior, environment limits, and the optional metadata-only model access check.
