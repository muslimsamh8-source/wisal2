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
