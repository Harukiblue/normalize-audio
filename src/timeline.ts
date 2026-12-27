// Kept intervals are half-open, in original recording milliseconds.
// All user-facing positions are on the shorter, edited timeline.
export interface Clip { start: number; end: number }
export interface Waveform { durationMs: number; peaks: Uint8Array }
export const PEAK_MS = 10;
export const SAMPLE_RATE = 48_000;
export const CHUNK_MS = 2000;

export function lengthMs(clips: Clip[]) {
  return clips.reduce((sum, clip) => sum + clip.end - clip.start, 0);
}

export function validClips(clips: Clip[], duration: number) {
  let previous = -1;
  return Array.isArray(clips) && clips.length > 0 && clips.every(clip => {
    if (!clip || !Number.isInteger(clip.start) || !Number.isInteger(clip.end) ||
        clip.start <= previous || clip.end <= clip.start || clip.end > duration) return false;
    previous = clip.end;
    return true;
  });
}

export function sliceTimeline(clips: Clip[], from: number, to: number): Clip[] {
  const result: Clip[] = [];
  let time = 0;
  for (const { start, end } of clips) {
    const left = start + Math.max(0, from - time);
    const right = Math.min(end, start + to - time);
    if (right > left) result.push({ start: left, end: right });
    time += end - start;
    if (time >= to) break;
  }
  return result;
}

export function cut(clips: Clip[], start: number, end: number): Clip[] {
  return [...sliceTimeline(clips, 0, start), ...sliceTimeline(clips, end, lengthMs(clips))];
}
