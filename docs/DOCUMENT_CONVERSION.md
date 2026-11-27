# Word and PowerPoint conversion

Browsers cannot display DOC, DOCX, PPT or PPTX. The portal therefore **converts them to PDF on the server**. The smart screen then renders the PDF one page per slide with pdf.js, sharp at any resolution. The raw Office file is never shown on the public screen.

## Workflow
1. Staff upload the file. It is stored privately in `media/originals/…` with status **Uploading → Processing**.
2. `/api/media-upload` (`complete`) verifies the file's real type, then starts the background function `convert-document-background`. Netlify allows background functions up to 15 minutes.
3. The background function gives the converter a 30-minute signed link to the original and receives a PDF. It stores the PDF in `media/display/<activity>/<file>.pdf` and marks the file **Ready**, recording the page count.
4. On failure the file is marked **Failed** with a plain-language reason. Staff can press **Retry** (`reprocess`). A batch with files still processing is held back from the screen, and failed files are skipped.

Set the provider with `CONVERTER_PROVIDER`.

## Option A: Gotenberg, self-hosted (recommended for cost control)
[Gotenberg](https://gotenberg.dev) is an open-source Docker image wrapping LibreOffice.

| | |
|---|---|
| Variables | `CONVERTER_PROVIDER=gotenberg`, `GOTENBERG_URL=https://convert.example.gov.ng`, and optionally `GOTENBERG_USERNAME` / `GOTENBERG_PASSWORD` (basic auth) |
| Hosting | Any container host reachable over HTTPS: Google Cloud Run, Fly.io, Render, an NBTE server. Example: `docker run -p 3000:3000 gotenberg/gotenberg:8 gotenberg --api-enable-basic-auth`. Put it behind HTTPS and **enable basic auth**. |
| Cost | Hosting only. A scale-to-zero Cloud Run service typically costs a few US dollars a month at NBTE's volumes. No per-file fees. |
| Operations | ICT keeps the container updated (monthly `docker pull`). Fonts: install Microsoft-compatible fonts in the image if layouts must match exactly. |
| Data | Documents never leave infrastructure NBTE controls. |

## Option B: CloudConvert, managed SaaS
| | |
|---|---|
| Variables | `CONVERTER_PROVIDER=cloudconvert`, `CLOUDCONVERT_API_KEY=…` (scopes: `task.read`, `task.write`). Set `CLOUDCONVERT_SANDBOX=true` for testing. |
| Cost | Pay per conversion minute. A free tier exists for low volumes; check current pricing at cloudconvert.com/pricing before approving. |
| Operations | No servers to maintain. |
| Data | Files are processed by a third party (EU/US data centres). Requires NBTE approval for the content involved. |

## No converter configured
Office uploads fail with: *“Document conversion is not configured yet. Export the file to PDF and upload the PDF…”*. PDFs, images and videos work normally. This is a safe default: nothing unsupported ever reaches the screen.

## Verification
`npm test` includes a **real** DOCX→PDF and PPTX→PDF conversion through the converter module, using a local Gotenberg-compatible endpoint powered by LibreOffice. It checks that the output is a valid PDF and that a two-slide deck yields two pages.

## Limits and notes
- Very large or complex presentations may take a minute or more. Animations and embedded video in PPTX are not preserved; slides become static pages.
- Converted PDFs inherit the duration per item for each page.
- Secrets (`CLOUDCONVERT_API_KEY`, `GOTENBERG_PASSWORD`) are read only by Netlify Functions and never sent to the browser.
