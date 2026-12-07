/**
 * BlocklyDuino Classroom - Save / Open / Copy / Paste, and hand-edited code.
 *
 * - Save opens Chrome's normal "Save as" window (or downloads the file on
 *   browsers without one) and reports where it went.
 * - Open loads a BlocklyDuino file (.bduino / .xml) into the blocks, or an
 *   Arduino sketch (.ino) into the code panel.
 * - Copy copies the whole program (the old button only copied the lines
 *   visible on screen). Paste puts code from the clipboard into the panel.
 * - Once the code is typed, pasted or opened by hand, the blocks stop
 *   overwriting it until the student clicks "Use blocks again".
 *
 * GPL-3.0-or-later, as part of BlocklyDuino Classroom.
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const st = { manual: false, rendering: false, banner: null };

  function say(text, kind) {
    if (window.Classroom && Classroom.msg) Classroom.msg(text, kind);
  }

  // -------------------------------------------------------------------------
  // Hand-edited code mode
  // -------------------------------------------------------------------------
  function setManual(on) {
    st.manual = on;
    if (st.banner) st.banner.hidden = !on;
    if (!on) renderFromBlocks();
  }

  function renderFromBlocks() {
    st.rendering = true;
    try { editor.setValue(Blockly.Arduino.workspaceToCode(Code.workspace), 1); }
    finally { st.rendering = false; }
  }

  function setCode(text) {
    st.rendering = true;
    try { editor.setValue(text, -1); } finally { st.rendering = false; }
    setManual(true);
  }

  function installManualMode() {
    // BlocklyDuino refreshes the code panel from several places, so guard the
    // editor itself: while code is hand-edited, only our own updates get in.
    const origSetValue = editor.setValue.bind(editor);
    editor.setValue = function (value, cursorPos) {
      if (st.manual && !st.rendering) return value;
      // Any code set by the page (not typed) is a normal refresh, not a hand edit.
      const was = st.rendering;
      st.rendering = true;
      try { return origSetValue(value, cursorPos); } finally { st.rendering = was; }
    };
    editor.on('change', () => {
      if (!st.rendering && !st.manual) setManual(true);
    });

    const box = $('content_code');
    st.banner = document.createElement('div');
    st.banner.id = 'cr-manual-banner';
    st.banner.hidden = true;
    st.banner.innerHTML =
      '<span><i class="fas fa-pen"></i> Code edited by hand. Moving blocks won\'t change it.</span>' +
      '<button type="button" class="cr-btn" id="cr-use-blocks">Use blocks again</button>';
    box.appendChild(st.banner);
    $('cr-use-blocks').onclick = () => {
      Blockly.confirm('Replace the code with the code from the blocks? Your hand edits will be lost.', ok => {
        if (ok) { setManual(false); say('The code comes from the blocks again.', 'dim'); }
      });
    };
  }

  // -------------------------------------------------------------------------
  // Saving
  // -------------------------------------------------------------------------
  function today() { return new Date().toISOString().slice(0, 10); }

  async function saveText(text, suggestedName, description, mime, ext) {
    // Chrome on Windows and Chromebooks: real "Save as" window.
    if (window.showSaveFilePicker) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName,
          types: [{ description, accept: { [mime]: [ext] } }],
        });
        const w = await handle.createWritable();
        await w.write(text);
        await w.close();
        say('Saved ' + handle.name + '.', 'ok');
        return true;
      } catch (e) {
        if (e && e.name === 'AbortError') return false; // student pressed Cancel
        // Some managed Chromebooks block the picker; fall back to a download.
      }
    }
    const a = document.createElement('a');
    a.download = suggestedName;
    a.href = URL.createObjectURL(new Blob([text], { type: mime + ';charset=utf-8' }));
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    say('Downloaded ' + suggestedName + ' (look in your Downloads folder).', 'ok');
    return true;
  }

  function closeMenu() {
    const pop = $('menuPopup');
    if (pop) pop.style.display = 'none';
    const b = $('menuButton');
    if (b) b.classList.remove('active');
  }

  function saveProject() {
    closeMenu();
    const dom = Blockly.Xml.workspaceToDom(Code.workspace);
    if (st.manual) {
      // keep hand-edited code inside the project file too
      const c = document.createElement('classroomcode');
      c.textContent = editor.getValue();
      dom.appendChild(c);
    }
    const xml = Blockly.Xml.domToPrettyText(dom);
    return saveText(xml, 'project-' + today() + '.bduino', 'BlocklyDuino project', 'application/xml', '.bduino');
  }

  function saveSketch() {
    closeMenu();
    return saveText(editor.getValue(), 'sketch-' + today() + '.ino', 'Arduino sketch', 'text/plain', '.ino');
  }

  // -------------------------------------------------------------------------
  // Opening
  // -------------------------------------------------------------------------
  function pickFile() {
    return new Promise(resolve => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.bduino,.xml,.ino,.txt,.cpp';
      input.style.display = 'none';
      input.addEventListener('change', () => { resolve(input.files[0] || null); input.remove(); });
      document.body.appendChild(input);
      input.click();
    });
  }

  function loadProjectText(text, name) {
    let dom;
    try {
      dom = Blockly.Xml.textToDom(text);
      if (dom.querySelector('parsererror')) throw new Error('bad xml');
    } catch (e) {
      say(name + ' is not a BlocklyDuino project file.', 'error');
      return;
    }
    const codeEl = Array.from(dom.children).find(el => el.nodeName.toLowerCase() === 'classroomcode');
    if (codeEl) dom.removeChild(codeEl);

    const apply = replace => {
      if (replace) Code.workspace.clear();
      try {
        Blockly.Xml.domToWorkspace(dom, Code.workspace);
      } catch (e) {
        say('Some blocks in ' + name + ' could not be loaded: ' + e.message, 'error');
      }
      if (codeEl) setCode(codeEl.textContent);
      else if (replace) setManual(false);
      say('Opened ' + name + '.', 'ok');
    };
    if (Code.workspace.getAllBlocks(false).length > 0) {
      Blockly.confirm('Replace your current blocks with ' + name + '?\n(Cancel adds its blocks to yours instead.)', ok => apply(!!ok));
    } else {
      apply(true);
    }
  }

  async function openFile() {
    closeMenu();
    const file = await pickFile();
    if (!file) return;
    const text = await file.text();
    if (/\.(ino|cpp|txt)$/i.test(file.name)) {
      const go = () => { setCode(text); say('Opened ' + file.name + ' in the code panel.', 'ok'); };
      if (st.manual || editor.getValue().trim().length > 40) {
        Blockly.confirm('Replace the code panel with ' + file.name + '?', ok => { if (ok) go(); });
      } else go();
    } else {
      loadProjectText(text, file.name);
    }
  }

  function newProject() {
    closeMenu();
    const count = Code.workspace.getAllBlocks(false).length;
    const reset = () => { Code.workspace.clear(); setManual(false); };
    if (count > 0 || st.manual) {
      Blockly.confirm('Start a new project? Unsaved blocks and code will be lost.', ok => { if (ok) reset(); });
    } else reset();
  }

  // -------------------------------------------------------------------------
  // Copy / Paste
  // -------------------------------------------------------------------------
  async function copyCode() {
    const text = editor.getValue();
    try {
      await navigator.clipboard.writeText(text);
      say('Code copied (' + text.split('\n').length + ' lines).', 'ok');
    } catch (e) {
      editor.focus(); editor.selectAll();
      say('Press Ctrl+C to copy the selected code.', 'dim');
    }
  }

  async function pasteCode() {
    let text = null;
    try { text = await navigator.clipboard.readText(); } catch (e) { /* blocked */ }
    if (text === null) {
      editor.focus();
      say('Chrome blocked reading the clipboard. Click in the code panel and press Ctrl+V instead.', 'dim');
      return;
    }
    if (!text.trim()) { say('The clipboard is empty.', 'dim'); return; }
    const wholeSketch = /void\s+setup\s*\(/.test(text) && /void\s+loop\s*\(/.test(text);
    if (wholeSketch) {
      setCode(text);
      say('Pasted a whole sketch into the code panel.', 'ok');
    } else {
      editor.focus();
      editor.insert(text); // at the cursor, or over the selection
      setManual(true);
      say('Pasted into the code panel.', 'ok');
    }
  }

  function addPasteButton() {
    const copy = $('copyCodeButton');
    if (!copy || $('pasteCodeButton')) return;
    const b = document.createElement('button');
    b.id = 'pasteCodeButton';
    b.className = 'iconButtons';
    b.title = 'Paste code';
    b.innerHTML = '<span><i class="fas fa-paste"></i></span>';
    b.onclick = pasteCode;
    copy.insertAdjacentElement('afterend', b);
    copy.onclick = copyCode;
    copy.title = 'Copy all the code';
  }

  // -------------------------------------------------------------------------
  // Hook up
  // -------------------------------------------------------------------------
  function install() {
    Code.saveXmlBlocklyFile = saveProject;
    Code.saveCodeFile = saveSketch;
    Code.loadXmlBlocklyFile = openFile;
    Code.newProject = newProject;
    Code.copyToClipboard = copyCode;
    const labels = {
      newButton: 'New project', loadXMLfakeButton: 'Open project or .ino file',
      saveXMLButton: 'Save project (blocks)', saveCodeButton: 'Save Arduino code (.ino)',
    };
    for (const id in labels) {
      const btn = $(id), text = $(id + '_span_menu');
      if (btn) btn.title = labels[id];
      if (text) {
        text.textContent = labels[id];
        // In BlocklyDuino only the small icon was clickable, not the words.
        text.style.cursor = 'pointer';
        text.onclick = e => { e.stopPropagation(); if (btn) btn.click(); };
      }
    }
    // The menu buttons call Code.xxx() by name, so they now use the functions above.
    addPasteButton();
    installManualMode();
    // Ctrl+S saves the project (instead of saving the web page).
    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault(); saveProject();
      }
    });
  }

  window.addEventListener('load', () => setTimeout(() => {
    try { install(); } catch (e) { console.error('Classroom files setup failed', e); }
  }, 0));

  window.ClassroomFiles = { saveProject, saveSketch, openFile, copyCode, pasteCode, setManual, loadProjectText, state: st };
})();
