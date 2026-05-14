# xowy — AI Desktop Assistant

Part of **xowme**. xowy sees your screen and takes real actions on your PC — clicks, types, opens apps and websites, and more. Powered by Gemini 2.0 Flash.

## What it does

- 👁️ **Sees your screen** — takes a screenshot before every action
- 🖱️ **Takes real actions** — clicks, types, presses keys, opens URLs, opens apps
- 🎤 **Voice input** — hold the mic button or press `Ctrl+Space` to talk
- 🔵 **Visual overlay** — shows you exactly where it's clicking with an animated dot
- 💬 **Conversational** — remembers context across the conversation

## Setup

### 1. Prerequisites
- [Node.js 18+](https://nodejs.org/)
- [Python 3.x](https://python.org/) — needed to build robotjs (the mouse/keyboard library)
- [node-gyp](https://github.com/nodejs/node-gyp): `npm install -g node-gyp`
- **Windows only**: Visual Studio Build Tools  
  Run: `npm install -g windows-build-tools` (as Admin) or install manually from https://visualstudio.microsoft.com/visual-cpp-build-tools/

### 2. Install
```bash
cd xowy
npm install
```

If robotjs fails to build, that's okay — actions will be simulated (logged to console) but won't actually control the PC until it's built. See troubleshooting below.

### 3. Get a Gemini API key
Go to https://aistudio.google.com/app/apikey and create a free key.

### 4. Run
```bash
npm start
# or for development (with DevTools):
npm run dev
```

Enter your Gemini API key when the app first opens. It's saved locally.

## Usage

- **Type** your request in the text box and press Enter
- **Hold** the 🎤 button to record voice, release to send
- **Ctrl+Space** = global push-to-talk (works even when app is in background)

### Example commands
- "Open Google Chrome and search for the weather in Paris"
- "Open Notepad and type a shopping list for me"
- "Take a screenshot and tell me what's on my screen"
- "Open YouTube and search for lo-fi music"
- "Press Win+D to show the desktop"
- "Close the current window"

## Troubleshooting robotjs (mouse/keyboard control)

If you see `[robotjs] not available` in the console:

**Windows:**
```bash
npm install --global --production windows-build-tools
npm rebuild robotjs
```

**Alternative — use @nut-tree/nut-js instead:**
```bash
npm uninstall robotjs
npm install @nut-tree/nut-js
```
Then update `src/main/index.js` — replace `require('robotjs')` usage with nut-js API.

## 🛠 Tech Stack

**xowy** is built on a modern, robust stack designed for performance, cross-platform compatibility, and seamless AI integration:

- **Frontend & UI**: HTML5, CSS3, Vanilla JavaScript (Renderer process)
- **Framework**: [Electron](https://www.electronjs.org/) (Desktop environment)
- **AI Brain**: [Google Gemini 2.0 Flash](https://deepmind.google/technologies/gemini/) (Multimodal reasoning)
- **System Control**: `robotjs` / `@nut-tree/nut-js` (Native mouse, keyboard, and OS interactions)
- **Media Capture**: Electron `desktopCapturer` (Screen analysis)

## 🏗 Architecture

**xowy** follows a standard Electron multi-process architecture with strict isolation for security and a transparent overlay for visual feedback.

```mermaid
graph TD
    User([User]) -->|Voice / Text| UI[Renderer: Chat UI]
    UI -->|IPC Request| Preload[Preload Script]
    Preload -->|Safe IPC| Main[Main Process]
    
    Main -->|Capture Screen| OS_Screen[Desktop Capturer]
    OS_Screen --> Main
    
    Main -->|Prompt + Image| Gemini((Gemini 2.0 API))
    Gemini -->|Action JSON| Main
    
    Main -->|Execute Actions| Robot[RobotJS / NutJS]
    Robot -->|System Control| OS_System[OS Environment]
    
    Main -->|Overlay Update| Overlay[Renderer: Overlay UI]
    Overlay -->|Visual Feedback| User
```

### Component Breakdown

1. **Main Process (`src/main/index.js`)**: The core engine. Handles screen capturing, securely calling the Gemini API, executing physical actions (clicks, keypresses) via native modules, and managing the application lifecycle.
2. **Preload Script (`src/preload/index.js`)**: Acts as a secure bridge (Context Isolation) between the web-based Renderers and the Node.js-powered Main process.
3. **Chat UI (`src/renderer/index.html` & `app.js`)**: The user-facing conversational interface. Handles voice recording, chat history, and sending intents to the Main process.
4. **Overlay UI (`src/renderer/overlay.html`)**: An invisible, click-through, full-screen window that draws visual cues (like animated dots) exactly where **xowy** clicks, giving the user spatial awareness of the AI's actions.

## Fitting xowy into xowme

xowy is the "do it" part of xowme:
- **xow** = Google Lens style — point camera, get step-by-step help
- **xowy** = desktop agent — sees PC screen, explains AND does the task

They share the same Gemini key. You can make them talk to each other by exposing xowy's action API over a local IPC or REST endpoint.
