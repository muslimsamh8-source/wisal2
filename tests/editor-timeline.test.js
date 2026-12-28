import test from 'node:test';
import assert from 'node:assert/strict';
import { createTimelineClip, getTimelineDuration, isTextLayerVisible, moveTimelineClip, removeTimelineClip, updateTimelineClipTrim } from '../src/editorTimeline.js';

const file = name => ({ name, type: 'video/mp4' });
const clip = (id, duration) => ({ id, file: file(id), duration, trimStart: 0, trimEnd: duration });

test('creates a clip with a bounded initial trim range', () => {
  const item = createTimelineClip(file('a.mp4'), 8, 'a');
  assert.deepEqual({ id: item.id, duration: item.duration, trimStart: item.trimStart, trimEnd: item.trimEnd }, { id: 'a', duration: 8, trimStart: 0, trimEnd: 8 });
});

test('rejects missing files and invalid durations', () => {
  assert.throws(() => createTimelineClip(null, 8), TypeError);
  assert.throws(() => createTimelineClip(file('a.mp4'), 0), RangeError);
});

test('reorders clips without mutating the original list', () => {
  const original = [clip('a', 3), clip('b', 4), clip('c', 5)];
  const reordered = moveTimelineClip(original, 0, 2);
  assert.deepEqual(reordered.map(item => item.id), ['b', 'c', 'a']);
  assert.deepEqual(original.map(item => item.id), ['a', 'b', 'c']);
});

test('rejects invalid reorder positions', () => {
  assert.throws(() => moveTimelineClip([clip('a', 2)], 0, 1), RangeError);
});

test('removes only the requested clip', () => {
  assert.deepEqual(removeTimelineClip([clip('a', 2), clip('b', 3)], 'a').map(item => item.id), ['b']);
});

test('updates one clip trim and preserves other clips', () => {
  const original = [clip('a', 8), clip('b', 5)];
  const updated = updateTimelineClipTrim(original, 'a', 1, 6);
  assert.deepEqual([updated[0].trimStart, updated[0].trimEnd], [1, 6]);
  assert.equal(updated[1], original[1]);
});

test('rejects trim ranges outside source or shorter than 0.15 seconds', () => {
  assert.throws(() => updateTimelineClipTrim([clip('a', 8)], 'a', -1, 4), RangeError);
  assert.throws(() => updateTimelineClipTrim([clip('a', 8)], 'a', 2, 2.1), RangeError);
  assert.throws(() => updateTimelineClipTrim([clip('a', 8)], 'a', 1, 9), RangeError);
});

test('calculates total timeline duration after individual trims', () => {
  const clips = updateTimelineClipTrim([clip('a', 8), clip('b', 5)], 'a', 1, 6);
  assert.equal(getTimelineDuration(clips), 10);
});

test('shows a text layer only on its assigned clip and within its time range', () => {
  const layer = { text: 'Hello', clipId: 'clip-a', start: 2, end: 4 };
  assert.equal(isTextLayerVisible(layer, 'clip-a', 3), true);
  assert.equal(isTextLayerVisible(layer, 'clip-b', 3), false);
  assert.equal(isTextLayerVisible(layer, 'clip-a', 4.1), false);
});

test('keeps legacy text layers without a clip id visible on every clip', () => {
  const layer = { text: 'Legacy', start: 0, end: 2 };
  assert.equal(isTextLayerVisible(layer, 'clip-a', 1), true);
  assert.equal(isTextLayerVisible(layer, 'clip-b', 1), true);
  assert.equal(isTextLayerVisible({ ...layer, text: '  ' }, 'clip-a', 1), false);
});

import { buildEditorFilter } from '../src/editorTimeline.js';

test('builds the same composable filter string for preview and export', () => {
  assert.equal(
    buildEditorFilter({ none: 'none', vivid: 'saturate(1.35)' }, 'vivid', { brightness: 1.1, contrast: 1.2, saturation: 0.8, warmth: 0.25 }),
    'saturate(1.35) brightness(1.1) contrast(1.2) saturate(0.8) sepia(0.25)'
  );
});

test('uses safe neutral defaults for missing or invalid adjustments', () => {
  assert.equal(buildEditorFilter({ none: 'none' }, 'missing', { brightness: NaN }), 'none brightness(1) contrast(1) saturate(1) sepia(0)');
});


import { getTextKeyframeValues, upsertTextKeyframe } from '../src/editorTimeline.js';

test('interpolates text keyframe properties between animation points', () => {
  const layer = { keyframes: [
    { time: 0, x: 0, y: 0, scale: 1, opacity: 1 },
    { time: 2, x: 40, y: -20, scale: 2, opacity: 0.5 }
  ] };
  assert.deepEqual(getTextKeyframeValues(layer, 1), { x: 20, y: -10, scale: 1.5, opacity: 0.75 });
  assert.deepEqual(getTextKeyframeValues(layer, 3), { x: 40, y: -20, scale: 2, opacity: 0.5 });
});

test('adds or replaces a text keyframe at the selected tenth of a second', () => {
  const layer = { keyframes: [{ time: 1, x: 0, y: 0, scale: 1, opacity: 1 }] };
  const updated = upsertTextKeyframe(layer, 1.04, { x: 25 });
  assert.equal(updated.length, 1);
  assert.equal(updated[0].time, 1);
  assert.equal(updated[0].x, 25);
  assert.equal(getTextKeyframeValues({ keyframes: updated }, 1).x, 25);
});


import { isOverlayVisible } from '../src/editorTimeline.js';

test('shows sticker overlays only on their assigned clip and active time range', () => {
  const sticker = { emoji: '⭐', clipId: 'clip-a', start: 1, end: 3 };
  assert.equal(isOverlayVisible(sticker, 'clip-a', 2), true);
  assert.equal(isOverlayVisible(sticker, 'clip-b', 2), false);
  assert.equal(isOverlayVisible(sticker, 'clip-a', 3.1), false);
});


import { getAudioFadeGain } from '../src/editorTimeline.js';

test('calculates audio fade-in and fade-out envelopes', () => {
  assert.equal(getAudioFadeGain(0, 10, 2, 2, 0.8), 0);
  assert.equal(getAudioFadeGain(1, 10, 2, 2, 0.8), 0.4);
  assert.equal(getAudioFadeGain(5, 10, 2, 2, 0.8), 0.8);
  assert.equal(getAudioFadeGain(9, 10, 2, 2, 0.8), 0.4);
  assert.equal(getAudioFadeGain(10, 10, 2, 2, 0.8), 0);
});

test('uses constant gain when fades are disabled and handles invalid input safely', () => {
  assert.equal(getAudioFadeGain(4, 10, 0, 0, 0.6), 0.6);
  assert.equal(getAudioFadeGain(4, 0, 1, 1, 0.6), 0);
});


import { getStickerKeyframeValues, upsertStickerKeyframe } from '../src/editorTimeline.js';

test('interpolates sticker position, size, rotation and opacity between keyframes', () => {
  const layer = { x: 50, y: 50, size: 76, rotation: 0, keyframes: [
    { time: 0, x: 10, y: 20, size: 40, rotation: 0, opacity: 1 },
    { time: 2, x: 90, y: 80, size: 120, rotation: 180, opacity: 0.2 }
  ] };
  assert.deepEqual(getStickerKeyframeValues(layer, 1), {
    x: 50, y: 50, size: 80, rotation: 90, opacity: 0.6
  });
  assert.equal(getStickerKeyframeValues(layer, 3).rotation, 180);
});

test('uses sticker base values before keyframes and upserts at tenths of a second', () => {
  const layer = { x: 35, y: 60, size: 80, rotation: 15 };
  assert.deepEqual(getStickerKeyframeValues(layer, 0), {
    x: 35, y: 60, size: 80, rotation: 15, opacity: 1
  });
  const frames = upsertStickerKeyframe(layer, 1.04, { x: 70, opacity: 0.5 });
  assert.equal(frames.length, 1);
  assert.equal(frames[0].time, 1);
  assert.equal(frames[0].x, 70);
  assert.equal(frames[0].opacity, 0.5);
});
