const { contextBridge, ipcRenderer } = require("electron");

// The one thing the page may ask of the app. See web/src/lib/desktop.ts.
contextBridge.exposeInMainWorld("harmonyDesktop", {
  version: "2",
  connectSpotify: () => ipcRenderer.invoke("connect-spotify"),
});
