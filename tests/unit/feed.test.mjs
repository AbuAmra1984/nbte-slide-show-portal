import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFeed } from '../../netlify/functions/screen-feed.mjs';

const sign = async (paths) => new Map(paths.map((p) => [p, `signed:${p}`]));
const now = new Date('2026-11-27T12:00:00Z');
const f = (id, pos, status = 'ready') => ({ id, position: pos, processing_status: status, display_path: `display/${id}`, kind: 'image', mime_type: 'image/webp' });

test('orders batches by position and files within each batch', async () => {
  const feed = await buildFeed({
    now, sign, ttl: 600,
    activities: [
      { id: 'b', title: 'B', state: 'published', position: 20, activity_files: [f('b2', 20), f('b1', 10)] },
      { id: 'a', title: 'A', state: 'published', position: 10, activity_files: [f('a1', 10)] },
    ],
  });
  assert.deepEqual(feed.activities.map((a) => a.id), ['a', 'b']);
  assert.deepEqual(feed.activities[1].items.map((i) => i.id), ['b1', 'b2']);
});

test('excludes expired, future, draft, processing batches and failed files', async () => {
  const feed = await buildFeed({
    now, sign, ttl: 600,
    activities: [
      { id: 'exp', state: 'published', position: 1, expires_at: '2026-11-26T00:00:00Z', activity_files: [f('x', 1)] },
      { id: 'fut', state: 'published', position: 2, starts_at: '2026-11-28T00:00:00Z', activity_files: [f('y', 1)] },
      { id: 'dr', state: 'draft', position: 3, activity_files: [f('z', 1)] },
      { id: 'proc', state: 'published', position: 4, activity_files: [f('p1', 1), f('p2', 2, 'processing')] },
      { id: 'ok', state: 'published', position: 5, activity_files: [f('ok1', 1), f('bad', 2, 'failed')] },
      { id: 'allfailed', state: 'published', position: 6, activity_files: [f('bad2', 1, 'failed')] },
    ],
  });
  assert.deepEqual(feed.activities.map((a) => a.id), ['ok']);
  assert.deepEqual(feed.activities[0].items.map((i) => i.id), ['ok1']);
});

test('permanent slides are always present, in fixed order, even with no rows', async () => {
  const feed = await buildFeed({ now, sign, ttl: 600, slides: [{ id: 2, image_path: 'permanent/slide-2/x.webp' }] });
  assert.deepEqual(feed.permanent.map((s) => s.id), [1, 2]);
  assert.equal(feed.permanent[1].image_url, 'signed:permanent/slide-2/x.webp');
  assert.equal(feed.permanent[1].title, 'Promoting Quality Technical Education');
});
