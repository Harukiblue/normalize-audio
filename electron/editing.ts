import { open, stat } from "node:fs/promises";
import { CHUNK_MS, PEAK_MS, SAMPLE_RATE, type Clip, type Waveform } from "../src/timeline";
import { MAX_DURATION_SECONDS } from "../src/types";

const samplesPerMs = SAMPLE_RATE / 1000;
const bytesPerMs = samplesPerMs * 2;
const fade = 5 * samplesPerMs;

export interface Edit {
  path: string;
  durationMs: number;
  clips: Clip[];
}

export async function waveform(path: string, cancelled: () => void): Promise<Waveform> {
  const durationMs = Math.floor((await stat(path)).size / bytesPerMs);
  if (!durationMs || durationMs > MAX_DURATION_SECONDS * 1000 + 50) {
    throw new Error("Invalid decoded duration.");
  }
  const peaks = new Uint8Array(Math.ceil(durationMs / PEAK_MS));
  const file = await open(path);
  try {
    const buffer = Buffer.alloc(CHUNK_MS * bytesPerMs);
    for (let ms = 0; ms < durationMs; ms += CHUNK_MS) {
      cancelled();
      const size = Math.min(CHUNK_MS, durationMs - ms) * bytesPerMs;
      await readFully(file, buffer, size, ms * bytesPerMs);
      for (let i = 0; i < size; i += PEAK_MS * bytesPerMs) {
        let peak = 0;
        const end = Math.min(size, i + PEAK_MS * bytesPerMs);
        for (let j = i; j < end; j += 2) peak = Math.max(peak, Math.abs(buffer.readInt16LE(j)));
        peaks[(ms + i / bytesPerMs) / PEAK_MS] = Math.min(255, Math.round(peak / 128));
      }
    }
  } finally {
    await file.close();
  }
  return { durationMs, peaks };
}

async function readFully(file: Awaited<ReturnType<typeof open>>, buffer: Buffer, size: number, position: number) {
  let offset = 0;
  while (offset < size) {
    const { bytesRead } = await file.read(buffer, offset, size - offset, position + offset);
    if (!bytesRead) throw new Error("Incomplete editing audio.");
    offset += bytesRead;
  }
}

// Both audition and export read the same samples. Fades are anchored to the
// actual cut edges, never to playback seeks or chunk boundaries.
export async function* editedAudio(edit: Edit, from = 0, to = Infinity) {
  const file = await open(edit.path);
  try {
    let time = 0;
    for (const { start, end } of edit.clips) {
      const limit = Math.min(end, start + to - time);
      for (let ms = start + Math.max(0, from - time); ms < limit; ms += CHUNK_MS) {
        const size = Math.min(limit - ms, CHUNK_MS);
        const chunk = Buffer.alloc(size * bytesPerMs);
        await readFully(file, chunk, chunk.length, ms * bytesPerMs);
        function ramp(index: number, distance: number) {
          const gain = distance / fade;
          chunk.writeInt16LE(Math.round(chunk.readInt16LE(index * 2) * gain), index * 2);
        }
        const samples = size * samplesPerMs;
        for (let i = 0; i < Math.min(fade, samples); i++) {
          const left = (ms - start) * samplesPerMs + i;
          const right = (end - ms - size) * samplesPerMs + i;
          if (start > 0 && left < fade) ramp(i, left);
          if (end < edit.durationMs && right < fade) ramp(samples - 1 - i, right);
        }
        yield chunk;
      }
      time += end - start;
      if (time >= to) break;
    }
  } finally {
    await file.close();
  }
}
