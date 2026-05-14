const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('agent', {
  // Screenshot
  takeScreenshot: () => ipcRenderer.invoke('take-screenshot'),

  // Actions
  executeAction: (action) => ipcRenderer.invoke('execute-action', action),
  executeActions: (actions) => ipcRenderer.invoke('execute-actions', actions),

  // Mouse
  getMousePos: () => ipcRenderer.invoke('get-mouse-pos'),

  // Audio
  startRecording: (path) => ipcRenderer.invoke('start-recording', path),
  stopRecording: () => ipcRenderer.invoke('stop-recording'),
  readFile: (path) => ipcRenderer.invoke('read-file', path),

  // Overlay
  overlayPoint: (x, y, label) => ipcRenderer.send('overlay-point', { x, y, label }),
  overlayHide: () => ipcRenderer.send('overlay-hide'),

  // Window controls
  minimize: () => ipcRenderer.send('window-minimize'),
  close: () => ipcRenderer.send('window-close'),

  // PTT events from main
  onPttToggle: (cb) => ipcRenderer.on('ptt-toggle', cb),

  // Overlay events
  onPointAt: (cb) => ipcRenderer.on('point-at', (_e, data) => cb(data)),
  onHide: (cb) => ipcRenderer.on('hide', cb),
});
