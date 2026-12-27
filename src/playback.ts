import { CHUNK_MS, SAMPLE_RATE, type Clip } from "./timeline";

// Schedule one chunk ahead so IPC and disk latency don't leave gaps.
export function playAudio(id: string, clips: Clip[], from: number, to: number,
  position: (ms: number) => void, finished: (failed: boolean) => void) {
  const context = new AudioContext({ sampleRate: SAMPLE_RATE });
  let stopped = false;
  let frame = 0;
  let timer = 0;
  let next = 0;

  function stop() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    void context.close();
  }

  async function schedule(start: number) {
    try {
      const end = Math.min(start + CHUNK_MS, to);
      const pcm = await window.sermonCleaner.readAudio(id, clips, start, end);
      if (stopped) return;
      const buffer = context.createBuffer(1, pcm.length, SAMPLE_RATE);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i] / 32768;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      next = Math.max(next, context.currentTime);
      if (!frame) {
        const origin = next;
        const update = () => {
          position(Math.min(to, from + Math.round((context.currentTime - origin) * 1000)));
          frame = requestAnimationFrame(update);
        };
        update();
      }
      source.start(next);
      next += buffer.duration;
      if (end < to) {
        timer = window.setTimeout(() => void schedule(end), (next - context.currentTime) * 1000 - CHUNK_MS);
      } else {
        source.onended = () => {
          if (stopped) return;
          position(to);
          stop();
          finished(false);
        };
      }
    } catch {
      if (stopped) return;
      stop();
      finished(true);
    }
  }
  void schedule(from);
  return stop;
}
