export function createTimelineClip(file, duration, id = globalThis.crypto?.randomUUID?.() || `clip-${Date.now()}-${Math.random().toString(36).slice(2)}`) {
  if (!file) throw new TypeError('A video file is required.');
  if (!Number.isFinite(duration) || duration <= 0) throw new RangeError('Clip duration must be greater than zero.');
  return { id, file, duration, trimStart: 0, trimEnd: duration };
}

export function moveTimelineClip(clips, fromIndex, toIndex) {
  if (!Array.isArray(clips)) throw new TypeError('Clips must be an array.');
  if (![fromIndex, toIndex].every(Number.isInteger) || fromIndex < 0 || toIndex < 0 || fromIndex >= clips.length || toIndex >= clips.length) {
    throw new RangeError('Clip position is outside the timeline.');
  }
  const next = [...clips];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function removeTimelineClip(clips, clipId) {
  if (!Array.isArray(clips)) throw new TypeError('Clips must be an array.');
  return clips.filter(clip => clip.id !== clipId);
}

export function updateTimelineClipTrim(clips, clipId, trimStart, trimEnd) {
  if (!Array.isArray(clips)) throw new TypeError('Clips must be an array.');
  return clips.map(clip => {
    if (clip.id !== clipId) return clip;
    if (!Number.isFinite(trimStart) || !Number.isFinite(trimEnd) || trimStart < 0 || trimEnd > clip.duration || trimEnd - trimStart < 0.15) {
      throw new RangeError('Trim range must remain inside the source clip and be at least 0.15 seconds.');
    }
    return { ...clip, trimStart, trimEnd };
  });
}

export function getTimelineDuration(clips) {
  if (!Array.isArray(clips)) throw new TypeError('Clips must be an array.');
  return clips.reduce((total, clip) => total + Math.max(0, clip.trimEnd - clip.trimStart), 0);
}

export function isTextLayerVisible(layer, clipId, currentTime) {
  if (!layer || typeof layer.text !== 'string' || !layer.text.trim()) return false;
  if (layer.clipId != null && layer.clipId !== clipId) return false;
  return Number.isFinite(currentTime) && currentTime >= layer.start && currentTime <= layer.end;
}

export function buildEditorFilter(filters, selectedFilter, adjustments = {}) {
  const preset = filters?.[selectedFilter] || 'none';
  const brightness = Number.isFinite(adjustments.brightness) ? adjustments.brightness : 1;
  const contrast = Number.isFinite(adjustments.contrast) ? adjustments.contrast : 1;
  const saturation = Number.isFinite(adjustments.saturation) ? adjustments.saturation : 1;
  const warmth = Number.isFinite(adjustments.warmth) ? adjustments.warmth : 0;
  return [preset, `brightness(${brightness})`, `contrast(${contrast})`, `saturate(${saturation})`, `sepia(${warmth})`].join(' ');
}


export function getTextKeyframeValues(layer, time) {
  const defaults = { x: 0, y: 0, scale: 1, opacity: 1 };
  const frames = Array.isArray(layer?.keyframes)
    ? [...layer.keyframes].filter(frame => Number.isFinite(frame.time)).sort((a, b) => a.time - b.time)
    : [];
  if (!frames.length) return defaults;
  const read = frame => ({
    x: Number.isFinite(frame.x) ? frame.x : defaults.x,
    y: Number.isFinite(frame.y) ? frame.y : defaults.y,
    scale: Number.isFinite(frame.scale) ? frame.scale : defaults.scale,
    opacity: Number.isFinite(frame.opacity) ? frame.opacity : defaults.opacity
  });
  if (time <= frames[0].time) return read(frames[0]);
  if (time >= frames[frames.length - 1].time) return read(frames[frames.length - 1]);
  const rightIndex = frames.findIndex(frame => frame.time >= time);
  const left = frames[rightIndex - 1], right = frames[rightIndex];
  const from = read(left), to = read(right);
  const progress = (time - left.time) / Math.max(0.0001, right.time - left.time);
  return Object.fromEntries(Object.keys(defaults).map(key => [key, from[key] + (to[key] - from[key]) * progress]));
}

export function upsertTextKeyframe(layer, time, values) {
  if (!layer || !Number.isFinite(time)) throw new TypeError('A text layer and valid keyframe time are required.');
  const key = Math.max(0, Math.round(time * 10) / 10);
  const current = getTextKeyframeValues(layer, key);
  const frame = { time: key, ...current, ...values };
  const frames = (Array.isArray(layer.keyframes) ? layer.keyframes : []).filter(item => Math.abs(item.time - key) > 0.001);
  return [...frames, frame].sort((a, b) => a.time - b.time);
}


export function isOverlayVisible(layer, clipId, currentTime) {
  return Boolean(layer && layer.clipId != null ? layer.clipId === clipId : true)
    && Number.isFinite(currentTime)
    && Number.isFinite(layer?.start)
    && Number.isFinite(layer?.end)
    && currentTime >= layer.start
    && currentTime <= layer.end;
}


export function getAudioFadeGain(time, duration, fadeIn = 0, fadeOut = 0, baseGain = 1) {
  if (![time, duration, fadeIn, fadeOut, baseGain].every(Number.isFinite) || duration <= 0) return 0;
  const fadeInGain = fadeIn > 0 ? Math.max(0, Math.min(1, time / fadeIn)) : 1;
  const remaining = duration - time;
  const fadeOutGain = fadeOut > 0 ? Math.max(0, Math.min(1, remaining / fadeOut)) : 1;
  return Math.max(0, baseGain) * Math.min(fadeInGain, fadeOutGain);
}


export function getStickerKeyframeValues(layer, time) {
  const defaults = {
    x: Number.isFinite(layer?.x) ? layer.x : 50,
    y: Number.isFinite(layer?.y) ? layer.y : 50,
    size: Number.isFinite(layer?.size) ? layer.size : 76,
    rotation: Number.isFinite(layer?.rotation) ? layer.rotation : 0,
    opacity: 1
  };
  const frames = Array.isArray(layer?.keyframes)
    ? [...layer.keyframes].filter(frame => Number.isFinite(frame.time)).sort((a, b) => a.time - b.time)
    : [];
  if (!frames.length) return defaults;
  const read = frame => Object.fromEntries(Object.keys(defaults).map(key => [
    key, Number.isFinite(frame[key]) ? frame[key] : defaults[key]
  ]));
  if (!Number.isFinite(time) || time <= frames[0].time) return read(frames[0]);
  if (time >= frames[frames.length - 1].time) return read(frames[frames.length - 1]);
  const rightIndex = frames.findIndex(frame => frame.time >= time);
  const left = frames[rightIndex - 1], right = frames[rightIndex];
  const from = read(left), to = read(right);
  const progress = (time - left.time) / Math.max(0.0001, right.time - left.time);
  return Object.fromEntries(Object.keys(defaults).map(key => [
    key, from[key] + (to[key] - from[key]) * progress
  ]));
}

export function upsertStickerKeyframe(layer, time, values) {
  if (!layer || !Number.isFinite(time)) throw new TypeError('A sticker layer and valid keyframe time are required.');
  const key = Math.max(0, Math.round(time * 10) / 10);
  const frame = { time: key, ...getStickerKeyframeValues(layer, key), ...values };
  const frames = (Array.isArray(layer.keyframes) ? layer.keyframes : [])
    .filter(item => Number.isFinite(item.time) && Math.abs(item.time - key) > 0.001);
  return [...frames, frame].sort((a, b) => a.time - b.time);
}
