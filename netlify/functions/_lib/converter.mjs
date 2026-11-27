// Office (DOC/DOCX/PPT/PPTX) → PDF conversion. The resulting PDF is stored as the display
// derivative and the public screen renders it page-by-page with pdf.js (never the raw Office file).
//
// Providers (choose with CONVERTER_PROVIDER):
//   gotenberg    – self-hosted LibreOffice API (https://gotenberg.dev). No per-file cost; you run a container.
//   cloudconvert – managed SaaS (https://cloudconvert.com). Pay-per-conversion; needs CLOUDCONVERT_API_KEY.
import { converterEnv } from './env.mjs';

export class ConversionError extends Error {
  constructor(publicMessage, detail) {
    super(detail || publicMessage);
    this.publicMessage = publicMessage;
  }
}

const TIMEOUT_MS = 8 * 60 * 1000; // background functions may run for 15 minutes

async function fetchWithTimeout(url, options = {}, ms = TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function viaGotenberg(cfg, { sourceUrl, filename }) {
  const source = await fetchWithTimeout(sourceUrl);
  if (!source.ok) throw new ConversionError('The original file could not be read for conversion.', `source ${source.status}`);
  const form = new FormData();
  form.append('files', new Blob([await source.arrayBuffer()]), filename);
  const headers = {};
  if (cfg.gotenbergUser) {
    headers.authorization = `Basic ${Buffer.from(`${cfg.gotenbergUser}:${cfg.gotenbergPass}`).toString('base64')}`;
  }
  const res = await fetchWithTimeout(`${cfg.gotenbergUrl}/forms/libreoffice/convert`, { method: 'POST', body: form, headers });
  if (!res.ok) throw new ConversionError('The document converter could not convert this file.', `gotenberg ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function viaCloudConvert(cfg, { sourceUrl, filename }) {
  const api = cfg.cloudConvertSandbox ? 'https://api.sandbox.cloudconvert.com/v2' : 'https://api.cloudconvert.com/v2';
  const sync = cfg.cloudConvertSandbox ? 'https://sync.api.sandbox.cloudconvert.com/v2' : 'https://sync.api.cloudconvert.com/v2';
  const headers = { authorization: `Bearer ${cfg.cloudConvertKey}`, 'content-type': 'application/json' };
  const create = await fetchWithTimeout(`${api}/jobs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      tag: 'nbte-portal',
      tasks: {
        import: { operation: 'import/url', url: sourceUrl, filename },
        convert: { operation: 'convert', input: 'import', output_format: 'pdf' },
        export: { operation: 'export/url', input: 'convert' },
      },
    }),
  });
  if (!create.ok) throw new ConversionError('The document converter rejected this file.', `cloudconvert create ${create.status}`);
  const job = (await create.json()).data;
  const done = await fetchWithTimeout(`${sync}/jobs/${job.id}`, { headers });
  if (!done.ok) throw new ConversionError('The document converter did not finish.', `cloudconvert wait ${done.status}`);
  const result = (await done.json()).data;
  if (result.status !== 'finished') throw new ConversionError('The document converter could not convert this file.', `cloudconvert ${result.status}`);
  const exportTask = result.tasks.find((t) => t.name === 'export');
  const fileUrl = exportTask?.result?.files?.[0]?.url;
  if (!fileUrl) throw new ConversionError('The converted file was not returned.', 'cloudconvert no export url');
  const pdf = await fetchWithTimeout(fileUrl);
  if (!pdf.ok) throw new ConversionError('The converted file could not be downloaded.', `cloudconvert download ${pdf.status}`);
  return new Uint8Array(await pdf.arrayBuffer());
}

/** Convert an Office document (by signed URL) to PDF bytes. */
export async function convertToPdf(input) {
  const cfg = converterEnv();
  let bytes;
  if (cfg.provider === 'gotenberg' && cfg.gotenbergUrl) bytes = await viaGotenberg(cfg, input);
  else if (cfg.provider === 'cloudconvert' && cfg.cloudConvertKey) bytes = await viaCloudConvert(cfg, input);
  else {
    throw new ConversionError(
      'Document conversion is not configured yet. Ask ICT to set CONVERTER_PROVIDER, or export the file to PDF and upload the PDF instead.',
      'converter not configured',
    );
  }
  if (!(bytes.length > 5 && String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-')) {
    throw new ConversionError('The converter returned an unreadable file.', 'output is not a PDF');
  }
  return bytes;
}

/** Rough page count from PDF bytes (counts /Type /Page objects). Used only for admin display. */
export function estimatePdfPages(bytes) {
  const text = Buffer.from(bytes).toString('latin1');
  const matches = text.match(/\/Type\s*\/Page(?!s)/g);
  return matches ? matches.length : null;
}
