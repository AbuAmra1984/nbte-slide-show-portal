// Real DOCX/PPTX → PDF conversion through the converter module, using a local Gotenberg-compatible
// endpoint backed by LibreOffice. Skipped automatically when LibreOffice is not installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync, execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { convertToPdf, estimatePdfPages, ConversionError } from '../../netlify/functions/_lib/converter.mjs';

let hasSoffice = true;
try { execFileSync('soffice', ['--version'], { stdio: 'ignore' }); } catch { hasSoffice = false; }

function makeFixtures(dir) {
  execFileSync('python3', ['-I', join(import.meta.dirname, '../fixtures/make-fixtures.py'), dir], { stdio: 'ignore' });
}

function gotenbergLike() {
  return http.createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/forms/libreoffice/convert') return res.writeHead(404).end();
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const form = await new Response(Buffer.concat(chunks), { headers: { 'content-type': req.headers['content-type'] } }).formData();
    const file = form.get('files');
    const dir = mkdtempSync(join(tmpdir(), 'gb-'));
    const input = join(dir, file.name);
    writeFileSync(input, Buffer.from(await file.arrayBuffer()));
    execFile('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', dir, input], (err) => {
      const out = input.replace(/\.[^.]+$/, '.pdf');
      if (err || !existsSync(out)) return res.writeHead(500).end();
      res.writeHead(200, { 'content-type': 'application/pdf' }).end(readFileSync(out));
    });
  });
}

test('DOCX and PPTX convert to readable PDF via the Gotenberg provider', { skip: !hasSoffice && 'LibreOffice not installed', timeout: 180000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fx-'));
  makeFixtures(dir);
  const files = http.createServer((req, res) => res.end(readFileSync(join(dir, req.url.slice(1)))));
  const gb = gotenbergLike();
  await new Promise((r) => files.listen(0, r));
  await new Promise((r) => gb.listen(0, r));
  process.env.CONVERTER_PROVIDER = 'gotenberg';
  process.env.GOTENBERG_URL = `http://127.0.0.1:${gb.address().port}`;
  try {
    for (const name of ['memo.docx', 'deck.pptx']) {
      const pdf = await convertToPdf({ sourceUrl: `http://127.0.0.1:${files.address().port}/${name}`, filename: name });
      assert.equal(Buffer.from(pdf.subarray(0, 5)).toString(), '%PDF-', name);
      assert.ok(estimatePdfPages(pdf) >= 1, `${name} has pages`);
      if (name === 'deck.pptx') assert.equal(estimatePdfPages(pdf), 2, 'one PDF page per slide');
    }
  } finally {
    files.close();
    gb.close();
  }
});

test('unconfigured converter raises a staff-friendly error', async () => {
  delete process.env.CONVERTER_PROVIDER;
  await assert.rejects(convertToPdf({ sourceUrl: 'http://x', filename: 'a.docx' }), (e) => e instanceof ConversionError && /not configured/.test(e.publicMessage));
});
