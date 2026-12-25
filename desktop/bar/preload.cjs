const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("bar", { onState: (f) => ipcRenderer.on("state", (_e, s) => f(s)) });
