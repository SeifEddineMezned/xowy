// ─── State ────────────────────────────────────────────────────────────────────
let apiKey = localStorage.getItem('xowy_gemini_key') || '';
let conversationHistory = [];
let isBusy = false;
let isRecording = false;
let mediaRecorder = null;
let audioChunks = [];
let currentAudio = null;
let ttsEnabled = true;

const MODELS = ['gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];
let modelIndex = 0;
let MODEL = MODELS[modelIndex];

const CHAT_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const NATIVE_URL = (m) => `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${apiKey}`;
const TTS_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent';

// ─── DOM ──────────────────────────────────────────────────────────────────────
const messagesEl = document.getElementById('messages');
const textInput = document.getElementById('text-input');
const sendBtn = document.getElementById('send-btn');
const pttBtn = document.getElementById('ptt-btn');
const statusDot = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');
const modelBadge = document.getElementById('model-badge');
const setupScreen = document.getElementById('setup-screen');
const apiKeyInput = document.getElementById('api-key-input');
const saveKeyBtn = document.getElementById('save-key-btn');

// ─── Init ─────────────────────────────────────────────────────────────────────
function init() {
  if (!apiKey) showSetup();
  modelBadge.textContent = MODEL;

  saveKeyBtn.addEventListener('click', saveKey);
  apiKeyInput.addEventListener('keydown', e => { if (e.key === 'Enter') saveKey(); });

  // Send button
  sendBtn.addEventListener('click', handleSend);

  // Enter key in textarea
  textInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  });

  // Auto-resize textarea
  textInput.addEventListener('input', () => {
    textInput.style.height = 'auto';
    textInput.style.height = Math.min(textInput.scrollHeight, 120) + 'px';
  });

  // Voice button — simple click toggle
  pttBtn.addEventListener('click', handleVoiceClick);

  // Ctrl+Space hotkey in renderer
  document.addEventListener('keydown', e => {
    if (e.ctrlKey && e.code === 'Space') {
      e.preventDefault();
      handleVoiceClick();
    }
  });

  // PTT from main process
  window.agent.onPttToggle(handleVoiceClick);

  setStatus('ready', 'Ready');
}

function showSetup() { setupScreen.style.display = 'flex'; }

function saveKey() {
  const val = apiKeyInput.value.trim();
  if (!val || val.length < 10) {
    apiKeyInput.style.borderColor = 'var(--red)';
    return;
  }
  apiKey = val;
  localStorage.setItem('xowy_gemini_key', val);
  apiKeyInput.style.borderColor = '';
  setupScreen.style.display = 'none';
  addMessage('system', '✓ Ready! Ask me to do anything on your PC.');
}

// ─── Status ───────────────────────────────────────────────────────────────────
function setStatus(state, text) {
  statusText.textContent = text;
  statusDot.className = 'status-dot' +
    (state === 'busy' ? ' busy' :
      state === 'error' ? ' error' :
        state === 'listen' ? ' listen' : '');
}

// ─── Messages ─────────────────────────────────────────────────────────────────
function addMessage(role, content, extra = {}) {
  const wrap = document.createElement('div');
  wrap.className = `msg ${role}`;

  if (role !== 'system') {
    const lbl = document.createElement('div');
    lbl.className = 'msg-label';
    lbl.textContent = role === 'user' ? 'You' : 'xowy';
    wrap.appendChild(lbl);
  }

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  bubble.innerHTML = fmt(content);

  if (extra.screenshot) {
    const img = document.createElement('img');
    img.className = 'screenshot-thumb';
    img.src = `data:image/jpeg;base64,${extra.screenshot}`;
    img.onclick = () => img.style.maxHeight = img.style.maxHeight ? '' : '400px';
    bubble.appendChild(img);
  }

  if (extra.actions && extra.actions.length) {
    const row = document.createElement('div');
    row.style.cssText = 'margin-top:8px;display:flex;flex-wrap:wrap;gap:4px;';
    extra.actions.forEach(a => {
      const chip = document.createElement('span');
      chip.className = 'action-chip';
      chip.textContent = describeAction(a);
      row.appendChild(chip);
    });
    bubble.appendChild(row);
  }

  wrap.appendChild(bubble);
  messagesEl.appendChild(wrap);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function addThinking() {
  const wrap = document.createElement('div');
  wrap.className = 'msg agent';
  wrap.id = 'thinking-indicator';
  const b = document.createElement('div');
  b.className = 'thinking';
  b.innerHTML = '<span></span><span></span><span></span>';
  wrap.appendChild(b);
  messagesEl.appendChild(wrap);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function removeThinking() {
  document.getElementById('thinking-indicator')?.remove();
}

function fmt(text) {
  return String(text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br>');
}

function describeAction(a) {
  const icons = { click: '🖱', type: '⌨', key: '⌨', open_url: '🌐', open_app: '📂', scroll: '↕', move: '↗', wait: '⏳' };
  switch (a.type) {
    case 'click': return `${icons.click} Click (${a.x},${a.y})`;
    case 'type': return `${icons.type} "${a.text?.slice(0, 20)}${a.text?.length > 20 ? '…' : ''}"`;
    case 'key': return `${icons.key} ${a.key}`;
    case 'open_url': return `🌐 ${a.url?.replace('https://', '').slice(0, 30)}`;
    case 'open_app': return `📂 ${a.app}`;
    case 'scroll': return `↕ Scroll`;
    case 'wait': return `⏳ ${a.ms}ms`;
    default: return `⚡ ${a.type}`;
  }
}

// ─── Voice ────────────────────────────────────────────────────────────────────
function handleVoiceClick() {
  if (!isRecording) startVoice();
  else stopVoice();
}

async function startVoice() {
  if (isRecording || isBusy) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioChunks = [];
    const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg']
      .find(t => MediaRecorder.isTypeSupported(t)) || '';
    mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : {});
    mediaRecorder.ondataavailable = e => { if (e.data.size > 0) audioChunks.push(e.data); };
    mediaRecorder.start(200);
    isRecording = true;
    pttBtn.textContent = '⏹';
    pttBtn.style.background = 'var(--red)';
    pttBtn.style.color = '#fff';
    setStatus('listen', '🔴 Recording — click ⏹ to stop');
  } catch (err) {
    addMessage('system', `⚠ Mic error: ${err.message}. Check mic permissions.`);
  }
}

async function stopVoice() {
  if (!isRecording || !mediaRecorder) return;
  setStatus('busy', 'Processing audio…');

  await new Promise(resolve => {
    mediaRecorder.onstop = resolve;
    mediaRecorder.stop();
    mediaRecorder.stream.getTracks().forEach(t => t.stop());
  });

  isRecording = false;
  pttBtn.textContent = '🎤';
  pttBtn.style.background = '';
  pttBtn.style.color = '';

  if (!audioChunks.length) { setStatus('ready', 'Ready'); return; }

  const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
  const transcript = await transcribeAudio(blob);

  if (transcript && transcript.trim()) {
    addMessage('user', `🎤 ${transcript}`);
    await runAgent(transcript);
  } else {
    setStatus('ready', 'Ready');
    addMessage('system', '⚠ Nothing transcribed. Try again or type instead.');
  }
}

async function transcribeAudio(blob) {
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.length < 500) {
      addMessage('system', '⚠ Audio too short — speak for at least 1 second.');
      return null;
    }

    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const b64 = btoa(bin);
    const mime = (blob.type || 'audio/webm').split(';')[0];

    // Use gemini-2.5-flash via OpenAI-compatible endpoint
    // Send audio as base64 in a text message asking for transcription
    const body = {
      model: 'gemini-3-flash-preview',
      messages: [{
        role: 'user',
        content: [
          {
            type: 'image_url',
            image_url: { url: `data:${mime};base64,${b64}` }
          },
          {
            type: 'text',
            text: 'This is an audio file. Please transcribe exactly what is spoken. Return ONLY the spoken words, nothing else, no explanation.'
          }
        ]
      }],
      max_tokens: 512,
      temperature: 0,
    };

    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });

    const data = await res.json();

    if (!res.ok) {
      // Try with gemini-2.0-flash fallback
      body.model = 'gemini-2.5-flash'; // fallback
      const res2 = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
      });
      const data2 = await res2.json();
      if (res2.ok) {
        const text = data2.choices?.[0]?.message?.content?.trim();
        if (text) return text;
      }
      addMessage('system', `⚠ Transcription error: ${data.error?.message || res.status}`);
      return null;
    }

    return data.choices?.[0]?.message?.content?.trim() || null;

  } catch (err) {
    addMessage('system', `⚠ STT error: ${err.message}`);
    return null;
  }
}

// ─── Send ─────────────────────────────────────────────────────────────────────
async function handleSend() {
  const text = textInput.value.trim();
  if (!text) return;
  if (isBusy) { addMessage('system', 'Still working… please wait.'); return; }
  if (!apiKey) { showSetup(); return; }

  // Quick commands
  if (text.toLowerCase() === 'mute') {
    ttsEnabled = false;
    if (currentAudio) { currentAudio.pause(); currentAudio = null; }
    textInput.value = '';
    addMessage('system', '🔇 Muted. Type "unmute" to re-enable voice.');
    return;
  }
  if (text.toLowerCase() === 'unmute') {
    ttsEnabled = true;
    textInput.value = '';
    addMessage('system', '🔊 Voice enabled.');
    return;
  }

  textInput.value = '';
  textInput.style.height = 'auto';
  addMessage('user', text);
  await runAgent(text);
}

// ─── Agent loop — autonomous multi-step ──────────────────────────────────────
let stopRequested = false;

async function runAgent(userText) {
  isBusy = true;
  stopRequested = false;
  sendBtn.disabled = true;
  sendBtn.textContent = '■';
  sendBtn.title = 'Click to stop';
  sendBtn.onclick = () => { stopRequested = true; };

  const goal = userText;
  let stepCount = 0;
  const MAX_STEPS = 15;

  // Attach screenshot to last user message
  try {
    const firstShot = await window.agent.takeScreenshot();
    if (firstShot) {
      const lastBubble = messagesEl.querySelector('.msg.user:last-child .msg-bubble');
      if (lastBubble && !lastBubble.querySelector('img')) {
        const img = document.createElement('img');
        img.className = 'screenshot-thumb';
        img.src = `data:image/jpeg;base64,${firstShot}`;
        img.onclick = () => img.style.maxHeight = img.style.maxHeight ? '' : '400px';
        lastBubble.appendChild(img);
      }
    }
  } catch (e) { }

  // Move xowy to corner so it doesn't block the screen view
  try { await window.agent.moveToCorner(); } catch (e) { }

  try {
    while (stepCount < MAX_STEPS && !stopRequested) {
      stepCount++;
      setStatus('busy', `Step ${stepCount}/${MAX_STEPS} — thinking…`);

      // Take fresh screenshot every step so Gemini sees current state
      let screenshot = null;
      try { screenshot = await window.agent.takeScreenshot(); }
      catch (e) { console.warn('[screenshot]', e); }

      addThinking();

      // Build prompt: first step gets the goal, subsequent steps get progress check
      const prompt = stepCount === 1
        ? goal
        : `Original goal: "${goal}"

Look at the current screen. Have you completed the goal? If YES, respond with just the word DONE. If NO, what is the next action needed to make progress? Take the next step.`;

      let response;
      try {
        response = await callGemini(prompt, screenshot);
      } catch (err) {
        removeThinking();
        addMessage('system', `⚠ ${err.message}`);
        break;
      }

      removeThinking();

      // Check if agent says it's done
      const cleaned = cleanResponse(response).trim();
      if (cleaned.toUpperCase() === 'DONE' || (stepCount > 2 && (cleaned.toLowerCase().includes('task is complete') || cleaned.toLowerCase().includes('goal has been') || cleaned.toLowerCase().includes('successfully completed') || cleaned.toLowerCase().includes('verification complete')))) {
        addMessage('agent', `✓ Done! ${cleaned === 'DONE' ? 'Task completed.' : cleaned}`);
        speak('Done!');
        break;
      }

      const actions = parseActions(response);
      const displayText = cleaned;

      if (displayText) {
        addMessage('agent', displayText, { actions });
        if (stepCount === 1) speak(displayText);
      }

      // Update history
      if (stepCount === 1) {
        conversationHistory.push({ role: 'user', text: goal });
      }
      conversationHistory.push({ role: 'model', text: displayText });
      if (conversationHistory.length > 20) conversationHistory = conversationHistory.slice(-20);

      // Execute actions
      if (actions.length > 0) {
        await executeActions(actions);
        // Wait for screen to settle after actions
        await sleep(600);
      } else if (stepCount > 3) {
        // No actions after several steps — genuinely done
        addMessage('system', '✓ Agent finished — no more actions needed.');
        break;
      } else if (stepCount > 1) {
        // Early step with no actions — agent may be confused, give it another chance
        addMessage('system', `ℹ Step ${stepCount}: thinking…`);
      }

      if (stopRequested) {
        addMessage('system', '⏹ Stopped by user.');
        break;
      }
    }

    if (stepCount >= MAX_STEPS) {
      addMessage('system', `⚠ Reached max steps (${MAX_STEPS}). Task may be incomplete.`);
    }

  } finally {
    // Restore window position
    try { await window.agent.restorePosition(); } catch (e) { }
    isBusy = false;
    sendBtn.disabled = false;
    sendBtn.textContent = '➤';
    sendBtn.title = 'Send';
    sendBtn.onclick = handleSend;
    setStatus('ready', 'Ready');
  }
}

// ─── Gemini API ───────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are xowy, an autonomous AI desktop agent for Windows. You see the screen and take real actions to complete goals.

## RESPONSE FORMAT — STRICTLY FOLLOW THIS
Always respond with:
1. One sentence describing what you are doing
2. Your actions in EXACTLY this format:

\`\`\`actions
[
  {"type": "open_app", "app": "notepad.exe"},
  {"type": "wait", "ms": 2000},
  {"type": "type", "text": "Hello World"}
]
\`\`\`

NEVER output raw JSON outside the actions block.
NEVER describe actions without putting them in the actions block.
If the goal is complete, respond with only: DONE

## Available actions
- {"type": "open_url", "url": "https://..."}
- {"type": "open_app", "app": "notepad.exe"}
- {"type": "click", "x": 640, "y": 360}
- {"type": "type", "text": "hello"}
- {"type": "key", "key": "ctrl+s"}
- {"type": "key", "key": "enter"}
- {"type": "scroll", "x": 640, "y": 400, "dy": -3}
- {"type": "wait", "ms": 1500}

## Rules
- Coordinates are in 1280x720 space — look at the screenshot
- NEVER click taskbar (y>700) — use open_app or open_url instead
- Always add wait after open_app/open_url
- For VS Code: open_app code.exe → wait 2000 → key ctrl+n → type code → key ctrl+s → type filename → key enter
- For Notepad save to Desktop: key ctrl+shift+s OR key alt+f then a, then type C:\Users\Public\Desktop\file.txt
- You run in a loop — each step you see a fresh screenshot showing what happened
- If something failed, adapt and try differently — you are autonomous`;

async function callGemini(userText, screenshotB64) {
  const userContent = [];
  if (screenshotB64) {
    userContent.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${screenshotB64}` } });
  }
  userContent.push({ type: 'text', text: userText });

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...conversationHistory.map(m => ({
      role: m.role === 'model' ? 'assistant' : 'user',
      content: m.text
    })),
    { role: 'user', content: userContent }
  ];

  const res = await fetch(CHAT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model: MODEL, messages, temperature: 0.15, max_tokens: 2048 }),
  });

  const data = await res.json();

  if (!res.ok) {
    if (res.status === 404 && modelIndex < MODELS.length - 1) {
      modelIndex++;
      MODEL = MODELS[modelIndex];
      modelBadge.textContent = MODEL;
      return callGemini(userText, screenshotB64);
    }
    throw new Error(data.error?.message || `API error ${res.status}`);
  }

  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error('Empty response');
  return text;
}

// ─── Action parsing ───────────────────────────────────────────────────────────
function parseActions(text) {
  // Try ```actions block first
  const match = text.match(/```(?:actions)?\s*([\s\S]*?)```/);
  if (match) {
    try {
      const parsed = JSON.parse(match[1].trim());
      if (Array.isArray(parsed)) return parsed;
    } catch (e) { }
  }

  // Try to find bare JSON array in the text
  const arrayMatch = text.match(/\[\s*\{[\s\S]*?\}\s*\]/);
  if (arrayMatch) {
    try {
      const parsed = JSON.parse(arrayMatch[0]);
      if (Array.isArray(parsed)) return parsed;
    } catch (e) { }
  }

  // Try line-by-line JSON objects (Gemini 3 sometimes returns one per line)
  const lines = text.split('\n');
  const actions = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('{') && trimmed.includes('"type"')) {
      try {
        // Handle multiple objects on same line
        const objects = trimmed.match(/\{[^{}]+\}/g) || [];
        for (const obj of objects) {
          const parsed = JSON.parse(obj);
          if (parsed.type) actions.push(parsed);
        }
      } catch (e) { }
    }
  }
  return actions;
}

function cleanResponse(text) {
  return text
    .replace(/```actions[\s\S]*?```/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\[\s*\{[\s\S]*?\}\s*\]/g, '')  // remove bare JSON arrays
    .replace(/^\s*\{[^{}]*"type"[^{}]*\}\s*$/gm, '')  // remove bare action objects
    .trim();
}

// ─── Execute actions ──────────────────────────────────────────────────────────
async function executeActions(actions) {
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i];
    setStatus('busy', `${describeAction(a)} (${i + 1}/${actions.length})`);

    if (a.type === 'wait') { await sleep(a.ms || 500); continue; }

    if (a.type === 'click' || a.type === 'move') {
      window.agent.overlayPoint(a.x, a.y, describeAction(a));
      await sleep(200);
    }

    try { await window.agent.executeAction(a); }
    catch (e) { console.warn('[action]', e); }

    await sleep(a.type === 'open_url' || a.type === 'open_app' ? 1200 : 200);
  }
  window.agent.overlayHide();
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ─── TTS ──────────────────────────────────────────────────────────────────────
async function speak(text) {
  if (!ttsEnabled || !text?.trim()) return;
  try {
    const clean = text.replace(/```[\s\S]*?```/g, '').replace(/[*`#]/g, '').replace(/\n+/g, ' ').trim().slice(0, 300);
    if (!clean) return;

    const body = {
      contents: [{ parts: [{ text: clean }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Aoede' } } }
      }
    };

    const res = await fetch(`${TTS_URL}?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) return;

    const data = await res.json();
    const audioData = data.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!audioData) return;

    if (currentAudio) { currentAudio.pause(); currentAudio = null; }
    const blob = new Blob([Uint8Array.from(atob(audioData), c => c.charCodeAt(0))], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    currentAudio = new Audio(url);
    currentAudio.onended = () => { URL.revokeObjectURL(url); currentAudio = null; };
    currentAudio.play();
  } catch (err) { console.warn('[tts]', err.message); }
}

function toggleTTS() {
  ttsEnabled = !ttsEnabled;
  const btn = document.getElementById('tts-btn');
  if (btn) {
    btn.textContent = ttsEnabled ? '🔊' : '🔇';
    btn.style.color = ttsEnabled ? 'var(--green)' : 'var(--muted)';
  }
  if (!ttsEnabled && currentAudio) { currentAudio.pause(); currentAudio = null; }
}

// ─── Boot ─────────────────────────────────────────────────────────────────────
init();