/**
 * BlocklyDuino Classroom - connects BlocklyDuino's Verify / Upload / Port /
 * Serial Monitor buttons to:
 *   - the class compile server (turns the C++ code into a .hex file), and
 *   - Chrome's built-in Web Serial (sends the .hex to the board over USB).
 * No browser extension and nothing installed on the student's computer.
 *
 * GPL-3.0-or-later, as part of BlocklyDuino Classroom.
 */
(function () {
  'use strict';

  const CFG = window.CLASSROOM_CONFIG || {};
  const $ = id => document.getElementById(id);
  const state = { port: null, busy: false, monitor: null, consoleOpen: false };

  const USB_NAMES = {
    0x2341: 'Arduino', 0x2a03: 'Arduino', 0x1a86: 'CH340 USB', 0x0403: 'FTDI USB',
    0x10c4: 'CP210x USB', 0x067b: 'Prolific USB',
  };

  // -------------------------------------------------------------------------
  // Settings
  // -------------------------------------------------------------------------
  function serverUrl() {
    const fromUrl = new URLSearchParams(location.search).get('server');
    const u = (fromUrl || CFG.compileServer || '').trim().replace(/\/+$/, '');
    if (!u || u.includes('PASTE-YOUR')) return '';
    return u;
  }

  function boardId() {
    const v = $('boardMenu') && $('boardMenu').value;
    return (v && v !== 'none') ? v : (CFG.defaultBoard || 'arduino_uno');
  }

  function boardName(id) {
    try { return profile[id][0].description || id; } catch (e) { return id; }
  }

  function getCode() {
    // Use what's in the code panel, so students who edit the C++ by hand
    // get their edits compiled. It always matches the blocks otherwise.
    try {
      if (window.editor && typeof editor.getValue === 'function') {
        const v = editor.getValue();
        if (v && v.trim()) return v;
      }
    } catch (e) { /* fall through */ }
    return Blockly.Arduino.workspaceToCode(Code.workspace);
  }

  // -------------------------------------------------------------------------
  // Message / Serial Monitor panel (bottom of the page)
  // -------------------------------------------------------------------------
  function buildPanel() {
    const host = $('content_serial');
    host.innerHTML = '';
    host.classList.add('cr-panel');

    const bauds = [300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 74880, 115200, 230400];
    const defBaud = CFG.serialMonitorBaud || 9600;
    host.insertAdjacentHTML('beforeend', `
      <div id="cr-toolbar">
        <button id="cr-monitor-btn" class="cr-btn" title="Show what the board sends with Serial.print">
          <i class="fas fa-play"></i> <span>Serial Monitor</span></button>
        <select id="cr-baud" title="Speed: must match Serial.begin() in the code">
          ${bauds.map(b => `<option value="${b}" ${b === defBaud ? 'selected' : ''}>${b} baud</option>`).join('')}
        </select>
        <input id="cr-send-text" type="text" placeholder="Type a message for the board" disabled>
        <button id="cr-send" class="cr-btn" disabled>Send</button>
        <span class="cr-spacer"></span>
        <button id="cr-clear" class="cr-btn" title="Clear messages"><i class="fas fa-eraser"></i> Clear</button>
        <button id="cr-hide" class="cr-btn" title="Hide this panel"><i class="fas fa-chevron-down"></i></button>
      </div>
      <div id="cr-output" aria-live="polite"></div>`);

    $('cr-monitor-btn').onclick = () => (state.monitor ? stopMonitor() : startMonitor());
    $('cr-clear').onclick = () => { $('cr-output').innerHTML = ''; };
    $('cr-hide').onclick = () => setConsole(false);
    $('cr-send').onclick = sendToBoard;
    $('cr-send-text').addEventListener('keydown', e => { if (e.key === 'Enter') sendToBoard(); });
    $('cr-baud').onchange = async () => { if (state.monitor) { await stopMonitor(); await startMonitor(); } };

    // Status pill + progress in the bar above the panel
    const bar = $('infoBoardPort') || $('barre_h');
    bar.insertAdjacentHTML('afterbegin',
      '<span id="cr-status" class="cr-status" hidden><span id="cr-status-text"></span>' +
      '<span id="cr-progress"><span id="cr-progress-fill"></span></span></span>');
  }

  /**
   * Page layout. Blocks and code sit side by side and always fill the width
   * (the code panel is a percentage, set with the divider). The message
   * panel at the bottom can be dragged taller or shorter.
   */
  let layoutQueued = false;
  function layoutSoon() {
    if (layoutQueued) return;
    layoutQueued = true;
    requestAnimationFrame(() => { layoutQueued = false; layout(); });
  }

  function layout() {
    const panel = $('content_serial'), up = $('wrapper_up'), bar = $('barre_h');
    const area = $('content_area'), codeBox = $('content_code');
    if (!panel || !up || !bar) return;
    const top = up.getBoundingClientRect().top;
    const avail = Math.max(200, window.innerHeight - top - 2);
    let panelH = 10;
    if (state.consoleOpen) {
      panelH = state.panelH || Math.min(240, Math.round(avail * 0.33));
      panelH = Math.max(80, Math.min(panelH, avail - bar.offsetHeight - 150));
    }
    const upH = Math.max(120, avail - bar.offsetHeight - panelH);
    up.style.height = upH + 'px';
    panel.style.height = panelH + 'px';
    if (codeBox) codeBox.style.height = upH + 'px';
    if (area) area.style.height = upH + 'px';
    // The block canvas floats above the page; keep it the same size as its box.
    const blocks = $('content_blocks');
    if (blocks && area) {
      const r = area.getBoundingClientRect();
      blocks.style.left = (r.left + window.scrollX) + 'px';
      blocks.style.top = (r.top + window.scrollY) + 'px';
      blocks.style.width = area.offsetWidth + 'px';
      blocks.style.height = area.offsetHeight + 'px';
    }
    const copyBtn = $('copyCodeButton');
    if (copyBtn && codeBox) {
      const vis = codeBox.offsetWidth > 60 ? 'visible' : 'hidden';
      copyBtn.style.visibility = vis;
      if ($('pasteCodeButton')) $('pasteCodeButton').style.visibility = vis;
    }
    try { editor.resize(); } catch (e) { /* ignore */ }
    try { Blockly.svgResize(Code.workspace); } catch (e) { /* ignore */ }
  }

  function savePref(key, value) { try { localStorage.setItem('classroom.' + key, String(value)); } catch (e) { /* ignore */ } }
  function loadPref(key) { try { return localStorage.getItem('classroom.' + key); } catch (e) { return null; } }

  /** Width of the C++ code panel, as a percent of the window (0 = hidden). */
  function setCodeWidth(pct, save) {
    pct = Math.max(0, Math.min(70, pct));
    if (pct < 4) pct = 0; // snap closed
    state.codePct = pct;
    if (pct > 0) state.lastCodePct = pct;
    document.documentElement.style.setProperty('--cr-code-width', pct + '%');
    if (save) savePref('codePct', pct);
    layoutSoon();
  }

  /** Smooth dragging for the two dividers (mouse, touchpad, touch screen). */
  function initDividers() {
    const sep = $('separator'), bar = $('barre_h'), up = $('wrapper_up');
    // Turn off BlocklyDuino's own mouse-only dragging.
    if (sep) sep.onmousedown = null;
    if (bar) bar.onmousedown = null;

    function drag(handle, onMove, onEnd) {
      handle.addEventListener('pointerdown', e => {
        if (e.button !== 0 || e.target.closest('button, input, select, a, label, #cr-status')) return;
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        document.body.classList.add('cr-dragging');
        const move = ev => onMove(ev);
        const end = () => {
          handle.removeEventListener('pointermove', move);
          handle.removeEventListener('pointerup', end);
          handle.removeEventListener('pointercancel', end);
          document.body.classList.remove('cr-dragging');
          onEnd();
          layout();
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', end);
        handle.addEventListener('pointercancel', end);
      });
    }

    if (sep && up) {
      drag(sep, ev => {
        const r = up.getBoundingClientRect();
        setCodeWidth(((r.right - ev.clientX) / r.width) * 100, false);
      }, () => savePref('codePct', state.codePct));
      // Double-click the divider to hide / show the code.
      sep.addEventListener('dblclick', () => {
        setCodeWidth(state.codePct > 0 ? 0 : (state.lastCodePct || defaultCodePct()), true);
      });
      sep.title = 'Drag to resize the code panel. Double-click to hide or show it.';
    }

    if (bar) {
      drag(bar, ev => {
        const h = window.innerHeight - ev.clientY - bar.offsetHeight / 2;
        if (h < 50) { state.consoleOpen = false; }
        else { state.consoleOpen = true; state.panelH = h; }
        layoutSoon();
      }, () => { if (state.panelH) savePref('panelH', Math.round(state.panelH)); });
      bar.title = 'Drag up or down to resize the message panel';
    }
  }

  function defaultCodePct() {
    const c = parseFloat(CFG.codePanelPercent);
    if (!isNaN(c)) return c;
    return window.innerWidth >= 900 ? 35 : 0;
  }

  function setConsole(open) {
    state.consoleOpen = open;
    layout();
    window.dispatchEvent(new Event('resize'));
    layout();
  }

  function out() { return $('cr-output'); }
  function trim() {
    const o = out();
    while (o.childNodes.length > 1500) o.removeChild(o.firstChild);
  }
  function atBottom() { const o = out(); return o.scrollHeight - o.scrollTop - o.clientHeight < 40; }

  function msg(text, kind) {
    if (!state.consoleOpen) setConsole(true);
    const stick = atBottom();
    const div = document.createElement('div');
    div.className = 'cr-msg cr-' + (kind || 'info');
    div.textContent = text;
    out().appendChild(div);
    trim();
    if (stick) out().scrollTop = out().scrollHeight;
    state.monitorLine = null; // next serial text starts a new block
  }

  function monitorText(text) {
    const stick = atBottom();
    if (!state.monitorLine) {
      state.monitorLine = document.createElement('div');
      state.monitorLine.className = 'cr-serial';
      out().appendChild(state.monitorLine);
    }
    state.monitorLine.textContent += text;
    if (state.monitorLine.textContent.length > 20000) {
      state.monitorLine.textContent = state.monitorLine.textContent.slice(-15000);
    }
    trim();
    if (stick) out().scrollTop = out().scrollHeight;
  }

  function status(text, kind, pct) {
    const s = $('cr-status');
    if (!s) return;
    s.hidden = !text;
    s.className = 'cr-status cr-status-' + (kind || 'busy');
    $('cr-status-text').textContent = text || '';
    const bar = $('cr-progress');
    if (typeof pct === 'number') { bar.style.display = 'inline-block'; $('cr-progress-fill').style.width = pct + '%'; }
    else bar.style.display = 'none';
  }

  function setBusy(b) {
    state.busy = b;
    ['verifyButton', 'uploadButton'].forEach(id => { if ($(id)) $(id).classList.toggle('cr-working', b); });
  }

  // Show compiler errors next to the right line in the code panel.
  function annotate(errors) {
    try {
      const anns = [];
      const re = /^sketch\.ino:(\d+):(\d+):\s*(error|warning):\s*(.*)$/gm;
      let m;
      while ((m = re.exec(errors || '')) !== null) {
        anns.push({ row: parseInt(m[1], 10) - 1, column: parseInt(m[2], 10) - 1, text: m[4], type: m[3] });
      }
      editor.session.setAnnotations(anns);
    } catch (e) { /* editor not ready */ }
  }

  // -------------------------------------------------------------------------
  // Compile
  // -------------------------------------------------------------------------
  async function compile() {
    const url = serverUrl();
    if (!url) {
      msg('No compile server is set up yet. (Teacher: put the server address in config.js.)', 'error');
      status('Not set up', 'error');
      return null;
    }
    const board = boardId();
    const code = getCode();
    status('Compiling...', 'busy');
    msg(`Compiling for ${boardName(board)}...`, 'step');
    annotate('');

    const slow = setTimeout(() => msg('Still working... (the server may be waking up; this can take up to a minute the first time)', 'dim'), 8000);
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 150000);
    let data = null;
    try {
      // text/plain avoids an extra "preflight" request through school filters.
      const resp = await fetch(url + '/compile', {
        method: 'POST', headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ code, board }), signal: ctrl.signal,
      });
      data = await resp.json().catch(() => null);
      if (!data) throw new Error('bad reply ' + resp.status);
    } catch (e) {
      msg('Could not reach the compile server. Check the internet connection. ' +
        'If this keeps happening, the school web filter may be blocking ' + new URL(url).host + '.', 'error');
      status('Server not reachable', 'error');
      return null;
    } finally {
      clearTimeout(slow); clearTimeout(timeout);
    }

    if (!data.ok) {
      msg('Compile failed:', 'error');
      msg(data.errors || 'Unknown error', 'errtext');
      annotate(data.errors);
      status('Compile failed', 'error');
      return null;
    }
    const s = data.size || {};
    const pct = s.flashMax ? Math.round((s.flash / s.flashMax) * 100) : null;
    msg(`Compiled OK: program uses ${s.flash} bytes` + (pct !== null ? ` (${pct}% of the board's space)` : '') +
      (s.ram !== undefined ? `, memory ${s.ram} of ${s.ramMax} bytes.` : '.'), 'ok');
    if (data.warnings) msg(data.warnings, 'dim');
    return data;
  }

  async function onVerify() {
    if (state.busy) return;
    setBusy(true);
    try {
      const r = await compile();
      if (r) status('Compiled OK', 'ok');
    } finally { setBusy(false); }
  }

  // -------------------------------------------------------------------------
  // USB port
  // -------------------------------------------------------------------------
  function serialSupported() { return 'serial' in navigator; }

  function explainNoSerial() {
    const reason = window.isSecureContext
      ? 'This browser cannot talk to USB boards. Please use Google Chrome (on a Chromebook or Windows) or Microsoft Edge.'
      : 'USB upload only works when this page is opened from an https:// address.';
    msg(reason, 'error');
    status('USB not available', 'error');
  }

  function portLabel(port) {
    if (!port) return '';
    const info = port.getInfo ? port.getInfo() : {};
    return USB_NAMES[info.usbVendorId] || 'USB board';
  }

  function showPort() {
    const label = state.port ? portLabel(state.port) : 'not picked yet';
    if ($('portSelected_span')) $('portSelected_span').textContent = '  ·  USB: ' + label;
    if ($('boardSelected_span')) $('boardSelected_span').textContent = boardName(boardId());
    const b = $('serialButton');
    if (b) {
      b.classList.toggle('active', !!state.port);
      b.title = state.port ? 'Board: ' + label + ' (click to pick a different one)' : 'Pick the USB board';
    }
  }

  /** Ask the student to pick the board (Chrome shows its own list). */
  async function pickPort() {
    if (!serialSupported()) { explainNoSerial(); return null; }
    try {
      const port = await navigator.serial.requestPort();
      if (state.monitor && state.monitor.port !== port) await stopMonitor();
      state.port = port;
      showPort();
      msg('Board picked: ' + portLabel(port) + '.', 'ok');
      return port;
    } catch (e) {
      if (e && e.name === 'NotFoundError') {
        msg('No board was picked. Plug in the board with a USB cable, then pick it from the list.', 'dim');
      } else if (e && e.name === 'SecurityError') {
        msg('USB access is blocked on this computer (an administrator setting).', 'error');
      } else {
        msg('Could not pick the board: ' + (e && e.message), 'error');
      }
      return null;
    }
  }

  async function ensurePort() {
    if (state.port) return state.port;
    return pickPort();
  }

  // -------------------------------------------------------------------------
  // Upload
  // -------------------------------------------------------------------------
  async function onUpload() {
    if (state.busy) return;
    if (!serialSupported()) { explainNoSerial(); return; }
    const board = boardId();
    const profile = STK500.PROFILES[board];
    if (!profile) {
      msg(`Uploading from the browser works for Arduino Uno, Nano, Mini, Pro Mini and LilyPad. ` +
        `For the ${boardName(board)}, use Verify, then copy the code into the Arduino IDE.`, 'error');
      status('Board not supported for upload', 'error');
      return;
    }
    // Must ask for the port first, while the click still counts as a click.
    const port = await ensurePort();
    if (!port) return;

    setBusy(true);
    const wasMonitoring = !!state.monitor;
    try {
      const compiled = await compile();
      if (!compiled) return;
      if (wasMonitoring) await stopMonitor(true);

      msg(`Uploading to ${profile.name}...`, 'step');
      const labels = { connecting: 'Connecting to board...', writing: 'Uploading', verifying: 'Checking', done: 'Done' };
      await STK500.upload(port, compiled.hex, profile, {
        onProgress: (stage, pct) => status(labels[stage] || stage, 'busy', stage === 'connecting' ? undefined : pct),
        onLog: text => msg(text, 'dim'),
      });
      msg('Upload complete! Your program is running on the board.', 'ok');
      status('Uploaded!', 'ok');
      if (wasMonitoring) await startMonitor();
    } catch (e) {
      msg('Upload failed: ' + (e.message || e), 'error');
      if (e.hint) msg(e.hint, 'dim');
      status('Upload failed', 'error');
    } finally {
      setBusy(false);
    }
  }

  // -------------------------------------------------------------------------
  // Serial Monitor
  // -------------------------------------------------------------------------
  function setMonitorUi(on) {
    const b = $('cr-monitor-btn');
    b.innerHTML = on ? '<i class="fas fa-stop"></i> <span>Stop Monitor</span>' : '<i class="fas fa-play"></i> <span>Serial Monitor</span>';
    b.classList.toggle('cr-on', on);
    $('cr-send-text').disabled = !on;
    $('cr-send').disabled = !on;
    const top = $('serialConnectButton');
    if (top) top.classList.toggle('active', on);
  }

  async function startMonitor() {
    if (state.busy && !state.port) return;
    if (!serialSupported()) { explainNoSerial(); return; }
    const port = await ensurePort();
    if (!port) return;
    const baud = parseInt($('cr-baud').value, 10);
    try {
      await port.open({ baudRate: baud });
    } catch (e) {
      msg('Could not open the board. Close other tabs or programs that use it, then try again.', 'error');
      return;
    }
    const decoder = new TextDecoderStream();
    const pipeDone = port.readable.pipeTo(decoder.writable).catch(() => {});
    const reader = decoder.readable.getReader();
    state.monitor = { port, reader, pipeDone };
    setMonitorUi(true);
    msg(`Serial Monitor started at ${baud} baud.`, 'step');
    (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) monitorText(value);
        }
      } catch (e) { /* stopped or unplugged */ }
    })();
  }

  async function stopMonitor(quiet) {
    const m = state.monitor;
    if (!m) return;
    state.monitor = null;
    try { await m.reader.cancel(); } catch (e) { /* ignore */ }
    await m.pipeDone;
    try { await m.port.close(); } catch (e) { /* ignore */ }
    setMonitorUi(false);
    if (!quiet) msg('Serial Monitor stopped.', 'dim');
  }

  async function sendToBoard() {
    const m = state.monitor;
    const box = $('cr-send-text');
    if (!m || !box.value) return;
    const writer = m.port.writable.getWriter();
    try {
      await writer.write(new TextEncoder().encode(box.value + '\n'));
      msg('> ' + box.value, 'dim');
      box.value = '';
    } finally { writer.releaseLock(); }
  }

  // -------------------------------------------------------------------------
  // Hook into BlocklyDuino
  // -------------------------------------------------------------------------
  /**
   * The Tools menu buttons were only connected in BlocklyDuino's desktop app.
   * Open the tools bundled with it in a new tab.
   */
  function hookUpTools() {
    const lang = (window.Code && Code.LANG) || 'en';
    const rgbLang = ['en', 'fr', 'de'].includes(lang) ? lang : 'en';
    const TOOLS = {
      wiringButton:          { url: 'tools/hackcable/index.html', label: 'Wiring diagram (HackCable)' },
      factoryButton:         { url: 'tools/blockFactory/blockFactory.html?lang=' + lang, label: 'Block Factory (design new blocks)' },
      htmlButton:            { url: 'tools/html/html_factory.html', label: 'Web page blocks (HTML, not Arduino)' },
      colorConversionButton: { url: 'tools/RGB/RGB_' + rgbLang + '.html', label: 'Colour converter (RGB / HEX)' },
    };
    for (const id in TOOLS) {
      const b = $(id);
      if (!b) continue;
      b.onclick = () => window.open(TOOLS[id].url, '_blank', 'noopener');
      b.title = TOOLS[id].label;
      const label = $(id + '_span_menu');
      if (label) {
        label.textContent = TOOLS[id].label;
      }
      b.onmouseover = () => { if ($('content_hoverButton')) $('content_hoverButton').textContent = TOOLS[id].label; };
    }
    // "Data conversion" never had a tool behind it: hide it.
    const dc = $('dataConversionButton');
    if (dc) {
      dc.style.display = 'none';
      const lbl = $('dataConversionButton_span_menu');
      if (lbl) lbl.style.display = 'none';
      const hr = dc.previousElementSibling && dc.previousElementSibling.previousElementSibling;
      if (dc.previousElementSibling && dc.previousElementSibling.tagName === 'HR') dc.previousElementSibling.style.display = 'none';
      else if (hr && hr.tagName === 'HR') hr.style.display = 'none';
    }
  }

  /**
   * In BlocklyDuino's menus only the small icon was clickable. Make the words
   * next to each icon click it too (one handler for every menu).
   */
  function makeMenuTextClickable() {
    document.addEventListener('click', e => {
      const text = e.target.closest && e.target.closest('.menu_text');
      if (!text) return;
      let btn = text.previousElementSibling;
      while (btn && btn.tagName !== 'BUTTON') btn = btn.previousElementSibling;
      if (!btn || btn.disabled || btn.offsetParent === null) return;
      e.preventDefault();
      e.stopPropagation();
      btn.click(); // also closes the menu, like clicking the icon
    }, true);
  }

  function install() {
    makeMenuTextClickable();
    buildPanel();
    hookUpTools();
    initDividers();
    const savedPct = parseFloat(loadPref('codePct'));
    setCodeWidth(isNaN(savedPct) ? defaultCodePct() : savedPct, false);
    state.lastCodePct = state.codePct || defaultCodePct();
    const savedPanel = parseFloat(loadPref('panelH'));
    if (!isNaN(savedPanel)) state.panelH = savedPanel;
    window.addEventListener('resize', layoutSoon);
    setConsole(false);

    // Replace BlocklyDuino's "local helper program" buttons with ours.
    Code.verifyCodeFile = onVerify;
    Code.uploadCodeFile = onUpload;
    Code.portsListModalShow = pickPort;
    ['verifyButton', 'uploadButton', 'serialButton', 'serialConnectButton'].forEach(id => {
      if ($(id)) $(id).disabled = false;
    });
    $('serialConnectButton').onclick = () => {
      if (!state.consoleOpen) setConsole(true);
      if (!state.monitor) startMonitor(); else stopMonitor();
    };
    $('verifyButton').title = 'Check the code (compile)';
    $('uploadButton').title = 'Upload to the board';
    $('serialConnectButton').title = 'Serial Monitor';

    // Keep the board label correct when the student changes board.
    const origChange = Code.changeBoard;
    Code.changeBoard = function () { origChange.apply(this, arguments); showPort(); };

    if (serialSupported()) {
      navigator.serial.getPorts().then(ports => {
        if (ports.length === 1 && !state.port) { state.port = ports[0]; showPort(); }
      });
      navigator.serial.addEventListener('disconnect', e => {
        if (e.target === state.port || (state.monitor && e.target === state.monitor.port)) {
          if (state.monitor) stopMonitor(true);
          state.port = null;
          showPort();
          msg('The board was unplugged.', 'dim');
        }
      });
      navigator.serial.addEventListener('connect', e => {
        if (!state.port) { state.port = e.target; showPort(); msg('Board plugged in.', 'dim'); }
      });
    }
    showPort();

    // Ctrl+U uploads, Ctrl+R verifies (like the Arduino IDE) - only when not typing in a box.
    document.addEventListener('keydown', e => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'u') { e.preventDefault(); onUpload(); }
      if (k === 'r') { e.preventDefault(); onVerify(); }
    });
  }

  window.addEventListener('load', () => {
    // Code.init (BlocklyDuino) also runs on load; let it finish first.
    setTimeout(() => {
      try { install(); } catch (e) { console.error('Classroom setup failed', e); }
    }, 0);
  });

  window.Classroom = { msg, compile, onUpload, onVerify, pickPort, startMonitor, stopMonitor, state, _setConsole: setConsole };
})();
