const { app, BrowserWindow, ipcMain, globalShortcut, screen, desktopCapturer } = require('electron');
const path = require('path');
const { exec } = require('child_process');

let mainWindow = null;
let overlayWindow = null;
const isDev = process.argv.includes('--dev');

// ─── Window Creation ──────────────────────────────────────────────────────────

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 420, height: 680, minWidth: 360, minHeight: 480,
    frame: false, alwaysOnTop: true, resizable: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true, nodeIntegration: false,
    },
    backgroundColor: '#fff0f5', show: false,
  });

  // Allow microphone
  mainWindow.webContents.session.setPermissionRequestHandler((_wc, perm, cb) => {
    cb(['media', 'microphone', 'audioCapture'].includes(perm));
  });

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.openDevTools({ mode: 'detach' }); // temp: always open for debugging
}

function createOverlay() {
  const { width, height } = screen.getPrimaryDisplay().bounds;
  overlayWindow = new BrowserWindow({
    width, height, x: 0, y: 0,
    frame: false, transparent: true, alwaysOnTop: true,
    skipTaskbar: true, focusable: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true, nodeIntegration: false,
    },
  });
  overlayWindow.loadFile(path.join(__dirname, '../renderer/overlay.html'));
  overlayWindow.setIgnoreMouseEvents(true);
}

// ─── Screenshot ───────────────────────────────────────────────────────────────

async function takeScreenshot() {
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 1280, height: 720 },
  });
  if (!sources.length) throw new Error('No screen source found');
  return sources[0].thumbnail.toJPEG(85).toString('base64');
}

// ─── Coordinate scaling ───────────────────────────────────────────────────────
// Gemini sees a 1280x720 image.
// nut-js works in PHYSICAL pixels on Windows.
// We need: (coord / 1280) * physicalWidth

function scaleCoords(x, y) {
  const disp = screen.getPrimaryDisplay();
  // scaleFactor: 1 = 1080p, 2 = 4K, 1.5 = 1440p etc.
  const physW = Math.round(disp.bounds.width * disp.scaleFactor);
  const physH = Math.round(disp.bounds.height * disp.scaleFactor);
  return {
    x: Math.round((x / 1280) * physW),
    y: Math.round((y / 720) * physH),
  };
}

// For overlay (which renders in logical pixels)
function scaleOverlayCoords(x, y) {
  const disp = screen.getPrimaryDisplay();
  return {
    x: Math.round((x / 1280) * disp.bounds.width),
    y: Math.round((y / 720) * disp.bounds.height),
  };
}

// ─── nut-js ───────────────────────────────────────────────────────────────────

let mouse, keyboard, Key, Button, straightTo, Point;
let nutReady = false;

async function initNut() {
  try {
    const nut = require('@nut-tree-fork/nut-js');
    mouse = nut.mouse;
    keyboard = nut.keyboard;
    Key = nut.Key;
    Button = nut.Button;
    straightTo = nut.straightTo;
    Point = nut.Point;
    mouse.config.mouseSpeed = 2000;
    keyboard.config.autoDelayMs = 20;
    nutReady = true;
    console.log('[nut-js] ready, scaleFactor:', screen.getPrimaryDisplay().scaleFactor);
  } catch (e) {
    console.warn('[nut-js] not available:', e.message);
  }
}

function mapKey(k) {
  const map = {
    'enter': Key.Return, 'return': Key.Return, 'escape': Key.Escape, 'esc': Key.Escape,
    'tab': Key.Tab, 'space': Key.Space, 'backspace': Key.Backspace, 'delete': Key.Delete,
    'up': Key.Up, 'down': Key.Down, 'left': Key.Left, 'right': Key.Right,
    'ctrl': Key.LeftControl, 'control': Key.LeftControl, 'shift': Key.LeftShift,
    'alt': Key.LeftAlt, 'win': Key.LeftSuper, 'cmd': Key.LeftSuper, 'meta': Key.LeftSuper,
    'a': Key.A, 'b': Key.B, 'c': Key.C, 'd': Key.D, 'e': Key.E, 'f': Key.F, 'g': Key.G,
    'h': Key.H, 'i': Key.I, 'j': Key.J, 'k': Key.K, 'l': Key.L, 'm': Key.M, 'n': Key.N,
    'o': Key.O, 'p': Key.P, 'q': Key.Q, 'r': Key.R, 's': Key.S, 't': Key.T, 'u': Key.U,
    'v': Key.V, 'w': Key.W, 'x': Key.X, 'y': Key.Y, 'z': Key.Z,
    'f1': Key.F1, 'f2': Key.F2, 'f3': Key.F3, 'f4': Key.F4, 'f5': Key.F5, 'f6': Key.F6,
    'f7': Key.F7, 'f8': Key.F8, 'f9': Key.F9, 'f10': Key.F10, 'f11': Key.F11, 'f12': Key.F12,
    '0': Key.Num0, '1': Key.Num1, '2': Key.Num2, '3': Key.Num3, '4': Key.Num4,
    '5': Key.Num5, '6': Key.Num6, '7': Key.Num7, '8': Key.Num8, '9': Key.Num9,
  };
  return map[k.toLowerCase()] || null;
}

async function executeAction(action) {
  if (!nutReady) {
    console.log('[MOCK]', JSON.stringify(action));
    return { ok: true, simulated: true };
  }
  try {
    switch (action.type) {
      case 'click': {
        const { x, y } = scaleCoords(action.x, action.y);
        console.log(`[click] logical(${action.x},${action.y}) → physical(${x},${y})`);
        await mouse.move(straightTo(new Point(x, y)));
        await new Promise(r => setTimeout(r, 50));
        await mouse.click(action.button === 'right' ? Button.RIGHT : Button.LEFT);
        if (action.double) await mouse.doubleClick(Button.LEFT);
        break;
      }
      case 'move': {
        const { x, y } = scaleCoords(action.x, action.y);
        await mouse.move(straightTo(new Point(x, y)));
        break;
      }
      case 'type': {
        const text = action.text || '';
        if (!text) break;

        // Write to clipboard then paste — most reliable method
        const { clipboard } = require('electron');
        clipboard.writeText(text);
        await new Promise(r => setTimeout(r, 150));

        // Press Ctrl+V properly — one key at a time
        await keyboard.pressKey(Key.LeftControl);
        await new Promise(r => setTimeout(r, 50));
        await keyboard.pressKey(Key.V);
        await new Promise(r => setTimeout(r, 50));
        await keyboard.releaseKey(Key.V);
        await new Promise(r => setTimeout(r, 50));
        await keyboard.releaseKey(Key.LeftControl);
        await new Promise(r => setTimeout(r, 100));
        break;
      }
      case 'key': {
        const parts = action.key.toLowerCase().split('+');
        const keys = parts.map(mapKey).filter(Boolean);
        if (!keys.length) break;
        if (keys.length === 1) {
          await keyboard.pressKey(keys[0]);
          await keyboard.releaseKey(keys[0]);
        } else {
          const mods = keys.slice(0, -1), main = keys[keys.length - 1];
          for (const m of mods) await keyboard.pressKey(m);
          await keyboard.pressKey(main);
          await keyboard.releaseKey(main);
          for (const m of [...mods].reverse()) await keyboard.releaseKey(m);
        }
        break;
      }
      case 'scroll': {
        const { x, y } = scaleCoords(action.x || 640, action.y || 400);
        await mouse.move(straightTo(new Point(x, y)));
        await mouse.scroll(0, (action.dy || 0) * -100);
        break;
      }
      case 'open_url': {
        const url = action.url.replace(/"/g, '\\"');
        exec(process.platform === 'win32' ? `start "" "${url}"` : `open "${url}"`);
        break;
      }
      case 'open_app': {
        exec(process.platform === 'win32' ? `start "" "${action.app}"` : `open -a "${action.app}"`);
        break;
      }
    }
    return { ok: true };
  } catch (err) {
    console.error('[action]', err.message);
    return { ok: false, error: err.message };
  }
}

// ─── IPC ──────────────────────────────────────────────────────────────────────

ipcMain.handle('take-screenshot', async () => {
  // Make windows fully invisible before screenshot
  mainWindow?.setOpacity(0);
  overlayWindow?.setOpacity(0);
  mainWindow?.hide();
  overlayWindow?.hide();
  await new Promise(r => setTimeout(r, 350)); // wait for OS to repaint
  const shot = await takeScreenshot();
  // Restore
  mainWindow?.show();
  mainWindow?.setOpacity(1);
  overlayWindow?.show();
  overlayWindow?.setOpacity(1);
  return shot;
});

ipcMain.handle('execute-action', async (_e, action) => {
  mainWindow?.setAlwaysOnTop(false);
  await new Promise(r => setTimeout(r, 120));
  const result = await executeAction(action);
  await new Promise(r => setTimeout(r, 80));
  mainWindow?.setAlwaysOnTop(true);
  return result;
});

ipcMain.handle('get-screen-info', () => {
  const d = screen.getPrimaryDisplay();
  return { bounds: d.bounds, scaleFactor: d.scaleFactor };
});

ipcMain.on('overlay-point', (_e, { x, y, label }) => {
  if (!overlayWindow) return;
  const { x: ox, y: oy } = scaleOverlayCoords(x, y);
  overlayWindow.webContents.send('point-at', { x: ox, y: oy, label });
});

ipcMain.on('overlay-hide', () => overlayWindow?.webContents.send('hide'));

ipcMain.handle('move-to-corner', () => {
  if (!mainWindow) return;
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  mainWindow.setPosition(width - 440, height - 120);
  mainWindow.setSize(420, 100);
});

ipcMain.handle('restore-position', () => {
  if (!mainWindow) return;
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  mainWindow.setPosition(width - 440, 20);
  mainWindow.setSize(420, 680);
});
ipcMain.on('window-minimize', () => mainWindow?.minimize());
ipcMain.on('window-close', () => app.quit());

// ─── App lifecycle ────────────────────────────────────────────────────────────

app.whenReady().then(async () => {
  await initNut();
  createMainWindow();
  createOverlay();
  try {
    globalShortcut.register('CommandOrControl+Space', () => {
      mainWindow?.webContents.send('ptt-toggle');
    });
  } catch (e) { console.warn('[shortcut]', e.message); }
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });