# 다음 문제 — Korean KSAT tutor workspace

A single Node.js web project: Korean mobile UI, named student folders, photo recognition, stored original solutions, browser-rendered Remotion reels, independently checked review questions, and student-only worksheet PDFs. Reels explain the original question. No MP4 files are generated.

## Start locally

Use Node.js 24+ (tested with 26.10).

```sh
npm ci
npm start
```

Open http://localhost:3100. Choose **샘플 작업실 체험** for a complete keyless demo: create a student folder, start a homework session, load the sample photo, confirm it, select **확인한 문항 한 번에 준비**, view reels, review/approve questions, and open the worksheet PDF. Demo workspaces are isolated in memory and expire after 12 hours. Only the bundled image and its unchanged source use demo answers; arbitrary uploads never receive example answers.

The former `tutoring-mobile` folder is an earlier workspace copy. This Git checkout is the canonical project.

## Local secrets — exact location

Edit `.env.local` in the root of this checkout, alongside `package.json`.

This file was created with mode `0600` and is excluded from Git. Paste your API key only after `OPENAI_API_KEY=`. Set `APP_PASSWORD=` to a private workspace password of your choosing. Neither value belongs in chat, a frontend file, a Git commit, or a log. Restart the server after editing. On another checkout, copy `.env.example` to `.env.local` first.

- The server loads `.env.local`, then `.env`; an existing process/deployment environment takes precedence.
- The one operator workspace is protected with the configured password and an HttpOnly, SameSite=Strict cookie. Login attempts are rate limited. Use HTTPS and `COOKIE_SECURE=true` for a hosted deployment. This is a single-operator installation, not a complete multi-tenant SaaS account system.
- GitHub Actions Secrets are available only to Actions runners. They do not automatically populate local development or a hosted server. CI tests are keyless. A manually dispatched workflow can optionally verify model access using `secrets.OPENAI_API_KEY`, without generating content.
- Run `node scripts/check-model.mjs` to check project access without printing the key. It performs a model metadata request, not a generation request.

## Models, calls, and cost controls

The default API identifier is `gpt-6-luna`, verified against the [official model documentation](https://developers.openai.com/api/docs/models/gpt-6-luna). It supports image input, structured output, and the Responses API. The app uses the official `openai` Node SDK and `responses.parse()` with Zod schemas. Actual project access still requires the operator key and has not been verified locally.

A normal uncached live question uses five calls: recognition → original analysis → reel scene JSON → review candidate → independent verification. Source confirmation itself makes no AI call. Images are sent only for recognition. Student aliases and filenames are not included in downstream prompts. Crop or cover names/contact details visible in photos before uploading.

Each completed artifact is associated with question ID and source revision, model/prompt/schema version, and generation time. Original edits clear downstream analysis/reel/review/approval; review-only edits preserve the original reel and clear review verification/approval. Retrieval and playback do not call OpenAI. Batch processing resumes unfinished stages and uses two workers by default. The default session limit is 100 questions, so a 20-question session is supported.

`.env.example` documents configurable per-stage output-token limits, retry limits, worker count, question/session/daily budgets, and model pricing. Defaults reserve verification capacity, cap a question at 100 KRW estimated API spend, a session at 2,000 KRW, and a server day at 10,000 KRW. These are application guards, not guaranteed provider billing caps. Failed/uncertain calls retain a conservative budget reservation. Retries are bounded; budget exhaustion flags the item instead of skipping verification. A question job also stops after five minutes between stages and can be resumed. Paid fallback and paid TTS are not implemented or enabled.

`data/usage.jsonl` records opaque question ID, stage, actual model, source revision, input/cached/output/reasoning-token counts, and estimated KRW cost. Reasoning tokens are included in total output and are not charged twice. Logs exclude keys, photos, prompts, full questions, and student names. The default standard rates are USD 0.10 input / 0.01 cached input / 0.50 output per million tokens, with configurable KRW conversion. Different models require explicit rate configuration. No real-model cost, p95 latency, or accuracy benchmark is claimed from mocked tests.

The displayed launch-price reference is **150 KRW per original question**. No payment provider, checkout, credit deduction, or webhook integration is implemented. Bundle/regeneration/refund commercial policy remains a launch decision; the current app limits explicit review regeneration to three after the initial result and applies API spending/call guards.

## Reels

A trusted React/Remotion composition plays schema-validated JSON at 1080 × 1920 / 30 fps. It uses Korean captions, KaTeX equations, SVG polynomial/coordinate geometry templates, meaningful highlights, and case splits. AI-generated JavaScript, HTML, or expressions are never executed. Timeline bounds, math syntax, original equations/answer, source-step coverage, domain, boundaries, cases, graph coordinates, and supported graph identity are checked. Unsupported live graphs are rejected in favor of equation scenes; the built-in sample includes a checked cubic graph.

The vertically snapping feed mounts only the active player. It supports silent autoplay with manual start, pause/resume, seek/progress, replay, insight jump, 1×/1.5×/2× speed, original/full-solution access, and optional Korean browser speech. Offscreen playback and old speech are cancelled. Live narration requires tutor review first; visual content remains complete without audio. Voice availability and synchronization depend on the device.

The user reported a two-person team. Remotion's current [license terms](https://www.remotion.dev/pricing) allow free commercial use for qualifying individuals/companies of up to three people. Recheck eligibility if the organization grows; no paid license was purchased.

## Student folders, PDF, retention

Names, photos, source text, analyses, reels, review questions, and approvals are saved to the local `data/` directory (`DATA_DIR` can override it). Metadata uses atomic file replacement and photos are separate; back up the directory and run only one server process against it. Operator and demo stores are separate.

Moving a folder to the trash hides its sessions and blocks their retrieval. It can be restored from the home page. Data remains until explicit operator deletion. To permanently remove folders that have been in the trash for at least 30 days, stop the server and run `npm run purge-trash -- --confirm`. There is no automatic permanent purge or backup deletion. Usage records contain no student content and are retained locally for cost auditing until the operator removes them.

The worksheet embeds Korean Noto CJK and vector math, includes approved questions with working space, and omits answers, solutions, reels, student/session labels, branding, and administrative markings. The fixed level-test download section from the earlier request is preserved; put the supplied PDF at `data/level-test.pdf` or set `LEVEL_TEST_PDF`. No actual level-test PDF was supplied. Personalized level testing and desktop-specific screens remain out of scope.

## Phone access

Keep the server running, connect the phone and Mac to the same Wi-Fi, and open `http://<Mac-Wi-Fi-IP>:3100` in Safari or Chrome. Find the Mac's Wi-Fi IPv4 address in System Settings or with `ipconfig getifaddr en0`; it can change. Allow Node incoming connections if macOS asks. Campus/guest Wi-Fi can isolate devices; a shared personal hotspot is an alternative. Log in using the configured workspace password or use the isolated sample demo. Select gallery images, one complete problem per photo. JPG/PNG/WebP are supported; convert HEIC if necessary.

After **학습지 PDF 열기**, use Share → Save to Files on iOS or Download/Save on Android. Physical-phone saving and native Korean speech remain unverified in this environment.

## Vercel and Supabase

1. In the Supabase project for `https://yvaqykivhydixrnkjppp.supabase.co`, enable **Deploy to production** in the GitHub integration for `main` and check that `20261128060000_tutor_hosting.sql` has been applied. If applying the migration manually, use `supabase db push` against the linked project so Supabase records the migration. [Supabase GitHub integration](https://supabase.com/docs/guides/deployment/branching/github-integration)
2. In Vercel, link the GitHub repository with `main` as the production branch. Use the **Other** framework preset and Node.js 24. `vercel.json` defines the build command, static output, API, and queue consumer. The project needs Fluid Compute and OIDC enabled for Vercel Queues. [Vercel Queues](https://vercel.com/docs/queues)
3. Set `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `APP_PASSWORD`, and `OPENAI_API_KEY` in the Vercel **Production** environment, then deploy from `main`. Set them for **Preview** too if testing a preview deployment. The Supabase integration's `NEXT_PUBLIC_SUPABASE_URL` and legacy `SUPABASE_SERVICE_ROLE_KEY` can also supply the URL and server key. Supabase and OpenAI keys are read only in server functions. The demo works without OpenAI. Hosted authentication always uses secure cookies.
4. Open `/api/health` on the deployment and expect `{"ok":true,"storage":"supabase"}`. Open the site on a phone, choose **샘플 작업실 체험**, and check the bundled photo through approval and PDF export.

If the health check returns 503, filter Vercel runtime logs for `tutor.supabase`. The logs show configuration presence, upstream status, and checks for the required database tables and private bucket. The health check verifies the schema created by the migration. Supabase's deployment history records whether the migration itself ran.

Hosted folders and approvals use Supabase, and photos use the private `tutor-private` bucket. Preview and production use separate workspaces. Existing local folders stay on the local server. Hosted trash supports restore from the app. The local purge command only works on local data. To enable the fixed download in production, upload the real `level-test.pdf` to the root of the private `tutor-private` bucket.

## Tests

```sh
npm run build
npm test
```

See `TEST_REPORT.md` for actual outcomes and verification limits. Tests use temporary/memory stores and mocked OpenAI responses; they never consume the real key. They cover a 20-question batch, partial completion, failure recovery, cache reuse, the actual Remotion component, authentication/demo isolation, secret exposure guards, variant correctness, approval invalidation, persistence, recoverable deletion, and PDF export.

Tests write `output/pdf/verified-worksheet.pdf`. Optional extraction/render QA requires `pymupdf`:

```sh
python3 -m venv .venv
.venv/bin/pip install pymupdf
.venv/bin/python scripts/check-pdf.py
```

`public/assets/OFL.txt` contains the Noto font license. `frontend/` contains trusted reel components, `lib/ai-runtime.js` the server-only provider/budget boundary, `lib/pipeline.js` resumable processing, and `lib/store.js` local persistence.
