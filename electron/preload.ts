import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { JobEvent, SermonCleanerApi } from "../src/types";

const IPC = {
  select: "audio:select",
  registerDrop: "audio:register-drop",
  preview: "audio:preview",
  discardPreview: "audio:discard-preview",
  editor: "audio:editor",
  read: "audio:read",
  start: "audio:start",
  cancel: "audio:cancel",
  open: "audio:open",
  reveal: "audio:reveal",
  event: "audio:event",
} as const;

const api: SermonCleanerApi = {
  selectAudio: () => ipcRenderer.invoke(IPC.select),
  registerDroppedFile: (file) =>
    ipcRenderer.invoke(IPC.registerDrop, webUtils.getPathForFile(file)),
  preparePreview: (sourcePath) => ipcRenderer.invoke(IPC.preview, sourcePath),
  discardPreview: (previewId) => ipcRenderer.invoke(IPC.discardPreview, previewId),
  prepareEditor: (id) => ipcRenderer.invoke(IPC.editor, id),
  readAudio: (id, clips, from, to) => ipcRenderer.invoke(IPC.read, id, clips, from, to),
  startProcessing: (previewId, targetLufs, clips) =>
    ipcRenderer.invoke(IPC.start, previewId, targetLufs, clips),
  cancelProcessing: (jobId) => ipcRenderer.invoke(IPC.cancel, jobId),
  openOutput: (jobId) => ipcRenderer.invoke(IPC.open, jobId),
  revealOutput: (jobId) => ipcRenderer.invoke(IPC.reveal, jobId),
  onJobEvent: (listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: JobEvent) => listener(payload);
    ipcRenderer.on(IPC.event, wrapped);
    return () => ipcRenderer.removeListener(IPC.event, wrapped);
  },
};

contextBridge.exposeInMainWorld("sermonCleaner", api);
