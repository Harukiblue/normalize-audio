import { _electron as electron, expect, test } from "@playwright/test";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";

const run = promisify(execFile);
let temporaryDirectory: string;
let recordingPath: string;

test.beforeAll(async () => {
  if (!ffmpegPath) throw new Error("Bundled FFmpeg is unavailable.");
  temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "sermon-cleaner-e2e-"));
  recordingPath = path.join(temporaryDirectory, "Preview sermon.wav");
  await run(ffmpegPath, [
    "-hide_banner",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=220:duration=8:sample_rate=48000",
    "-c:a",
    "pcm_s16le",
    recordingPath,
  ]);
});

test.afterAll(async () => {
  if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
});

function launchOptions() {
  const executablePath = process.env.PACKAGED_ELECTRON_PATH;
  const linuxCiArgs = process.platform === "linux" ? ["--no-sandbox"] : [];
  return executablePath
    ? { executablePath, args: linuxCiArgs }
    : { args: [...linuxCiArgs, "."] };
}

test("launches the packaged UI with its private, upload-only workflow", async () => {
  const electronApp = await electron.launch(launchOptions());
  const window = await electronApp.firstWindow();

  await expect(window).toHaveTitle("Sermon Audio Cleaner");
  await expect(window.getByRole("heading", { name: /make every word easier to hear/i })).toBeVisible();
  await expect(window.getByRole("button", { name: /choose recording/i })).toBeVisible();
  await expect(window.getByText("No AI", { exact: true })).toBeVisible();
  await expect(window.getByText("Private & offline", { exact: true })).toBeVisible();

  await electronApp.close();
});

test("previews a selected recording and supports keyboard loudness adjustment", async () => {
  const electronApp = await electron.launch(launchOptions());
  const window = await electronApp.firstWindow();
  await electronApp.evaluate(async ({ dialog }, selectedPath) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [selectedPath],
      bookmarks: [],
    });
  }, recordingPath);

  await window.getByRole("button", { name: /choose recording/i }).click();
  const slider = window.getByRole("slider", { name: /output volume/i });
  await expect(slider).toBeVisible({ timeout: 30_000 });
  await expect(slider).toHaveValue("-16");
  await slider.press("ArrowLeft");
  await expect(slider).toHaveValue("-17");
  await expect(window.getByText("Quieter (-17 LUFS)")).toBeVisible();
  await window.getByRole("button", { name: /choose another recording/i }).click();
  await expect(window.getByRole("button", { name: /choose recording/i })).toBeVisible();
  await electronApp.close();
});

test("selects, auditions, revises and exports manual cuts", async () => {
  test.setTimeout(60000);
  const app = await electron.launch(launchOptions());
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file], bookmarks: [] });
    }, recordingPath);
    const button = (name: RegExp) => page.getByRole("button", { name });
    await button(/choose recording/i).click();
    await button(/cut audio/i).click();
    const wave = page.locator(".wave");
    await expect(wave).toBeVisible();
    const box = (await wave.boundingBox())!;
    await page.mouse.move(box.x + box.width / 4, box.y + 30);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + 30);
    await page.mouse.up();
    await expect(button(/remove selection/i)).toBeEnabled();
    const handle = (await page.locator('[data-edge="end"]').boundingBox())!;
    const endField = page.getByLabel("End", { exact: true });
    const previous = await endField.inputValue();
    await page.mouse.move(handle.x + 5, handle.y + 5);
    await page.mouse.down();
    await page.mouse.move(handle.x + 50, handle.y + 5);
    await page.mouse.up();
    await expect(endField).not.toHaveValue(previous);
    await button(/zoom in/i).click();
    await expect(page.getByRole("slider", { name: /scroll waveform/i })).toBeVisible();
    await page.getByLabel("Start", { exact: true }).fill("0:02");
    await endField.fill("0:09");
    await expect(button(/remove selection/i)).toBeDisabled();
    await endField.fill("0:04.000");
    await button(/play selection/i).click();
    await expect(button(/stop/i)).toBeVisible();
    await expect(button(/play selection/i)).toBeVisible();
    await button(/preview cut/i).click();
    await expect(button(/stop/i)).toBeVisible();
    await expect(button(/preview cut/i)).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole("alert")).toHaveCount(0);
    await button(/remove selection/i).click();
    await expect(page.getByText("0:06 · 0:02 removed")).toBeVisible();
    await button(/undo/i).click();
    await expect(button(/clean full recording/i)).toBeVisible();
    await button(/redo/i).click();
    await page.getByLabel("Start", { exact: true }).fill("0:00");
    await page.getByLabel("End", { exact: true }).fill("0:01");
    await button(/remove selection/i).click();
    await button(/clean edited recording/i).click();
    await expect(page.getByText("Your sermon is ready.")).toBeVisible({ timeout: 15000 });
    await expect(page.locator(".result-target")).toContainText("0:05");
  } finally {
    await app.close();
  }
});
