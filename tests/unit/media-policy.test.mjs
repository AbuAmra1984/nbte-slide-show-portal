import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyFile, sniffBytes, signatureMatches, ALLOWED_MIME_TYPES } from '../../shared/media-policy.js';

const MB = 1024 * 1024;

test('accepts every required format', () => {
  for (const name of ['a.jpg', 'a.jpeg', 'a.png', 'a.webp', 'a.pdf', 'a.mp4', 'a.mov', 'a.webm', 'a.doc', 'a.docx', 'a.ppt', 'a.pptx']) {
    assert.equal(classifyFile({ name, mime: '', size: 1000 }).ok, true, name);
  }
});

test('rejects unsupported, oversized, empty and mismatched files', () => {
  assert.equal(classifyFile({ name: 'virus.exe', mime: 'application/x-msdownload', size: 10 }).ok, false);
  assert.equal(classifyFile({ name: 'page.html', mime: 'text/html', size: 10 }).ok, false);
  assert.equal(classifyFile({ name: 'icon.svg', mime: 'image/svg+xml', size: 10 }).ok, false, 'SVG can carry script — not allowed');
  assert.equal(classifyFile({ name: 'big.mp4', mime: 'video/mp4', size: 51 * MB }, { uploadMb: 50 }).ok, false);
  assert.equal(classifyFile({ name: 'empty.png', mime: 'image/png', size: 0 }).ok, false);
  assert.equal(classifyFile({ name: 'photo.png', mime: 'video/mp4', size: 100 }).ok, false);
});

test('normalises browser MIME aliases and generic types', () => {
  assert.equal(classifyFile({ name: 'a.jpg', mime: 'image/jpg', size: 1 }).mime, 'image/jpeg');
  assert.equal(classifyFile({ name: 'deck.pptx', mime: 'application/octet-stream', size: 1 }).kind, 'office');
});

test('sniffs magic bytes', () => {
  assert.equal(sniffBytes([0xff, 0xd8, 0xff, 0xe0]), 'jpeg');
  assert.equal(sniffBytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'png');
  assert.equal(sniffBytes(new TextEncoder().encode('%PDF-1.7')), 'pdf');
  assert.equal(sniffBytes(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')), 'webp');
  assert.equal(sniffBytes([0, 0, 0, 0x20, ...new TextEncoder().encode('ftypisom')]), 'isobmff');
  assert.equal(sniffBytes([0x50, 0x4b, 0x03, 0x04]), 'zip');
  assert.equal(signatureMatches('image/png', new TextEncoder().encode('this is not really a png')), false);
  assert.equal(signatureMatches('application/pdf', new TextEncoder().encode('%PDF-1.4')), true);
});

test('bucket allow-list covers exactly the canonical types', () => {
  assert.equal(ALLOWED_MIME_TYPES.length, 11);
});
