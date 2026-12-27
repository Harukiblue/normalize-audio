import { expect, it } from "vitest";
import { cut, lengthMs, sliceTimeline, validClips } from "../src/timeline";

it("maps successive cuts across a previous join to the original audio", () => {
  const source = [{ start: 0, end: 12000 }];
  const first = cut(source, 3000, 5000);
  const second = cut(first, 2500, 4500);
  expect(second).toEqual([{ start: 0, end: 2500 }, { start: 6500, end: 12000 }]);
  expect(sliceTimeline(second, 2000, 3000)).toEqual([
    { start: 2000, end: 2500 }, { start: 6500, end: 7000 },
  ]);
  expect(lengthMs(cut(cut(second, 0, 1000), 6000, 7000))).toBe(6000);
  expect(lengthMs(first)).toBe(10000);
  expect(lengthMs(source)).toBe(12000);
});

it("rejects unsafe or empty playback and export ranges", () => {
  for (const clips of [[], [{ start: -1, end: 200 }], [{ start: 0, end: 1001 }],
    [{ start: 0, end: 1.2 }], [{ start: 0, end: 0 }], [{ start: NaN, end: 999 }],
    [{ start: 0, end: 750 }, { start: 500, end: 800 }]]) {
    expect(validClips(clips, 1000)).toBe(false);
  }
});
