import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLive, scheduleStatus, lagosParts, lagosLocalToIso, isoToLagosLocal, isBatchReady, playableFiles } from '../../shared/schedule.js';

const now = new Date('2026-11-27T12:00:00Z');

test('only published activities inside their window are live', () => {
  assert.equal(isLive({ state: 'draft' }, now), false);
  assert.equal(isLive({ state: 'unpublished' }, now), false);
  assert.equal(isLive({ state: 'published' }, now), true);
  assert.equal(isLive({ state: 'published', starts_at: '2026-11-28T00:00:00Z' }, now), false);
  assert.equal(isLive({ state: 'published', expires_at: '2026-11-27T11:59:59Z' }, now), false);
  assert.equal(isLive({ state: 'published', starts_at: '2026-11-27T11:00:00Z', expires_at: '2026-11-27T13:00:00Z' }, now), true);
});

test('schedule status labels', () => {
  assert.equal(scheduleStatus({ state: 'published', starts_at: '2026-12-01T00:00:00Z' }, now), 'scheduled');
  assert.equal(scheduleStatus({ state: 'published', expires_at: '2026-11-01T00:00:00Z' }, now), 'expired');
});

test('Lagos clock is UTC+1 regardless of the device timezone', () => {
  const p = lagosParts(new Date('2026-11-27T23:30:00Z'), 'en-GB');
  assert.equal(p.weekday, 'Saturday'); // 00:30 next day in Lagos
  assert.match(p.time, /12:30/);
});

test('datetime-local values are interpreted as West Africa Time', () => {
  assert.equal(lagosLocalToIso('2026-11-27T09:00'), '2026-11-27T08:00:00.000Z');
  assert.equal(isoToLagosLocal('2026-11-27T08:00:00.000Z'), '2026-11-27T09:00');
});

test('half-processed batches are held back; failed files are skipped', () => {
  assert.equal(isBatchReady([{ processing_status: 'ready' }, { processing_status: 'processing' }]), false);
  assert.equal(isBatchReady([{ processing_status: 'ready' }, { processing_status: 'failed' }]), true);
  const files = playableFiles([
    { id: 'b', position: 20, processing_status: 'ready', display_path: 'x' },
    { id: 'a', position: 10, processing_status: 'ready', display_path: 'y' },
    { id: 'c', position: 5, processing_status: 'failed', display_path: 'z' },
  ]);
  assert.deepEqual(files.map((f) => f.id), ['a', 'b']);
});
