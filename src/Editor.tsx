import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { cut, lengthMs, PEAK_MS, sliceTimeline, type Clip, type Waveform } from "./timeline";
import { playAudio } from "./playback";

export function Scissors() {
  return <svg aria-hidden="true" className="scissors" viewBox="0 0 24 24">
    <circle cx="6" cy="6" r="3" />
    <circle cx="6" cy="18" r="3" />
    <path d="M8 8 20 20M8 16 20 4" />
  </svg>;
}

function clock(ms: number) {
  const seconds = String(Math.floor(ms / 1000) % 60).padStart(2, "0");
  const fraction = String(ms % 1000).padStart(3, "0").replace(/0+$/, "");
  return Math.floor(ms / 60000) + ":" + seconds + (fraction ? "." + fraction : "");
}

function parse(value: string) {
  const match = /^(\d{1,2}):([0-5]\d)(?:\.(\d{1,3}))?$/.exec(value);
  return match ? (+match[1] * 60 + +match[2]) * 1000 + +(match[3] ?? "").padEnd(3, "0") : NaN;
}

function wavePath(peaks: Uint8Array, clips: Clip[], offset: number, span: number) {
  const bars = new Uint8Array(1000);
  let time = 0;
  for (const clip of sliceTimeline(clips, offset, offset + span)) {
    for (let ms = clip.start; ms < clip.end;) {
      const bin = Math.floor(ms / PEAK_MS);
      const end = Math.min(clip.end, (bin + 1) * PEAK_MS);
      for (let i = Math.floor(time * bars.length / span); i < (time + end - ms) * bars.length / span; i++) {
        bars[i] = Math.max(bars[i], peaks[bin]);
      }
      time += end - ms;
      ms = end;
    }
  }
  const max = Math.max(12, ...bars);
  return Array.from(bars, (bar, i) => {
    const h = Math.max(0.6, Math.sqrt(bar / max) * 57);
    return 'M' + i + ',' + (60 - h) + 'v' + (2 * h);
  }).join("");
}

interface Props {
  id: string;
  data: Waveform;
  onEdit: (clips: Clip[] | undefined) => void;
  volumeAudio: React.RefObject<HTMLAudioElement | null>;
}

export default function Editor({ id, data, onEdit, volumeAudio }: Props) {
  const [history, setHistory] = useState<Clip[][]>([[{ start: 0, end: data.durationMs }]]);
  const [index, setIndex] = useState(0);
  const clips = history[index];
  const duration = lengthMs(clips);
  const [startText, setStart] = useState("0:00");
  const [endText, setEnd] = useState("0:00");
  const start = parse(startText);
  const end = parse(endText);
  const valid = start <= end && end <= duration;
  const selected = valid && end > start;
  const canCut = selected && duration - (end - start) >= 400;
  const [cursor, setCursor] = useState(0);
  const [span, setSpan] = useState(duration);
  const [offset, setOffset] = useState(0);
  const [playing, setPlaying] = useState("");
  const [error, setError] = useState(false);
  const player = useRef<(() => void) | null>(null);
  const anchor = useRef<number | null>(null);
  const path = useMemo(() => wavePath(data.peaks, clips, offset, span), [data, clips, offset, span]);
  const percent = (ms: number) => ((ms - offset) * 100 / span) + "%";

  function stop() {
    player.current?.();
    player.current = null;
    setPlaying("");
  }

  useEffect(() => {
    const audio = volumeAudio.current;
    audio?.addEventListener("play", stop);
    return () => {
      audio?.removeEventListener("play", stop);
      player.current?.();
    };
  }, [volumeAudio]);

  function play(mode: string) {
    if (playing) return stop();
    volumeAudio.current?.pause();
    setError(false);
    const preview = mode === "Preview cut";
    const ranges = preview ? cut(clips, start, end) : clips;
    const from = preview ? Math.max(0, start - 3000) :
      mode === "Play selection" ? start : cursor === duration ? 0 : cursor;
    const to = preview ? Math.min(lengthMs(ranges), start + 3000) :
      mode === "Play selection" ? end : duration;
    setPlaying(mode);
    player.current = playAudio(id, ranges, from, to, ms => {
      const time = preview && ms >= start ? ms + end - start : ms;
      setCursor(time);
      setOffset(current => time < current || time > current + span
        ? Math.min(duration - span, Math.max(0, time - Math.floor(span / 5))) : current);
    }, failed => {
      stop();
      setError(failed);
    });
  }

  function select(a: number, b: number) {
    setStart(clock(Math.min(a, b)));
    setEnd(clock(Math.max(a, b)));
    setCursor(Math.min(a, b));
  }

  function pointerTime(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return offset + Math.round(span * Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)));
  }

  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary) return;
    stop();
    const edge = (event.target as HTMLElement).dataset.edge;
    const time = pointerTime(event);
    anchor.current = edge === "start" ? end : edge === "end" ? start : time;
    if (!edge) select(time, time);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function zoom(size: number) {
    stop();
    const center = selected ? (start + end) / 2 : cursor;
    const focus = center >= offset && center <= offset + span ? center : offset + span / 2;
    setOffset(Math.max(0, Math.min(duration - size, Math.round(focus - size / 2))));
    setSpan(size);
  }

  function change(next: number, updated = history) {
    stop();
    const ranges = updated[next];
    const size = lengthMs(ranges);
    const focus = Math.min(size, valid ? start : cursor);
    const width = span === duration ? size : Math.min(span, size);
    setSpan(width);
    setOffset(Math.max(0, Math.min(size - width, Math.round(focus - width / 2))));
    select(focus, focus);
    setHistory(updated);
    setIndex(next);
    onEdit(next ? ranges : undefined);
  }

  function playbackButton(mode: string, disabled = false) {
    return <button disabled={disabled || (!!playing && playing !== mode)} onClick={() => play(mode)}>
      {playing === mode ? "■ Stop" : mode === "Play" ? <><span className="play-icon" />Play</> : mode}
    </button>;
  }

  return <section className="editor" aria-label="Cut audio" aria-live="off">
    <div className="edit-row">
      <h3>Cut audio</h3>
      <span>{clock(duration)}{index > 0 && " · " + clock(data.durationMs - duration) + " removed"}</span>
      <div className="edit-row right">
        <button aria-label="Zoom out" disabled={span === duration} onClick={() => zoom(Math.min(duration, span * 2))}>−</button>
        <button aria-label="Zoom in" disabled={span <= 1000} onClick={() => zoom(Math.max(1000, Math.round(span / 2)))}>+</button>
        <button disabled={!index} onClick={() => change(index - 1)}>↶ Undo</button>
        <button disabled={index === history.length - 1} onClick={() => change(index + 1)}>↷ Redo</button>
      </div>
    </div>
    <p>Click to seek or drag to select audio. Drag either handle to refine the cut.</p>
    <div className="wave" onPointerDown={beginDrag} onPointerMove={event => {
      if (anchor.current !== null && event.isPrimary) select(anchor.current, pointerTime(event));
    }} onLostPointerCapture={() => { anchor.current = null; }}>
      <svg viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true">
        <path d={path} stroke="currentColor" strokeWidth="1.1" />
      </svg>
      {selected && <div className="highlight" style={{ left: percent(start), width: (end - start) * 100 / span + "%" }}>
        <i data-edge="start" /><i data-edge="end" />
      </div>}
      <div className="playhead" style={{ left: percent(cursor) }} />
    </div>
    <div className="ruler">{Array.from({ length: 6 }, (_, i) =>
      <span key={i}>{clock(offset + Math.round(i * span / 5))}</span>)}</div>
    {span < duration && <input aria-label="Scroll waveform" type="range" min={0} max={duration - span}
      value={offset} onChange={e => { stop(); setOffset(+e.target.value); }} />}
    <div className="edit-row">
      {playbackButton("Play")}
      <span>{clock(cursor)}</span>
      <label>Start <input value={startText} onChange={e => {
        stop();
        setStart(e.target.value);
        const time = parse(e.target.value);
        if (time <= duration) setCursor(time);
      }} /></label>
      <label>End <input value={endText} onChange={e => { stop(); setEnd(e.target.value); }} /></label>
      <strong className="right">{selected && clock(end - start) + " selected"}</strong>
    </div>
    <div className="edit-row">
      {playbackButton("Play selection", !selected)}
      {playbackButton("Preview cut", !canCut)}
      <button className="remove right" disabled={!canCut}
        onClick={() => change(index + 1, [...history.slice(0, index + 1), cut(clips, start, end)])}>
        <Scissors />Remove selection
      </button>
    </div>
    {!valid && <p role="alert">Use m:ss or m:ss.sss. Start must precede End within the recording.</p>}
    {selected && !canCut && <p role="alert">Keep at least 0.4 seconds for volume measurement.</p>}
    {error && <p role="alert">Couldn’t play the audio. Try again.</p>}
  </section>;
}
