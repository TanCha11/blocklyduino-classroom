#!/usr/bin/env node
/*
 * BlocklyDuino Classroom - compile server
 *
 * Receives Arduino C++ code from the BlocklyDuino page, compiles it with
 * arduino-cli, and returns the .hex file. The browser then uploads the .hex
 * to the student's board over USB (Web Serial). This server never talks to
 * any board itself.
 *
 * No npm packages needed: plain Node.js 18+.
 *
 * Environment variables (all optional):
 *   PORT                    Port to listen on (default 8080; Cloud Run sets this).
 *   ALLOWED_ORIGINS         Comma-separated list of web page origins allowed to
 *                           call this server, e.g. "https://yourname.github.io".
 *                           Default "*" (any page).
 *   MAX_PARALLEL            Compiles run at the same time (default: CPU count, min 1).
 *   MAX_QUEUE               Compiles allowed to wait in line (default 60).
 *   RATE_LIMIT_PER_MIN      Compiles per minute from one network address
 *                           (default 300; a whole school usually shares one address).
 *   COMPILE_TIMEOUT_SEC     Give up on one compile after this long (default 90).
 *   EXTRA_BUILD_PROPERTIES  Only for local testing with a non-standard toolchain.
 *                           Semicolon-separated "key=value" pairs.
 *
 * Usage:
 *   node server.js              start the server
 *   node server.js --selftest   compile every sketch in ./test and exit
 *                               (non-zero exit code if any fails)
 */
'use strict';

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
const PORT = parseInt(process.env.PORT || '8080', 10);
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '*')
  .split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
const MAX_PARALLEL = Math.max(1, parseInt(process.env.MAX_PARALLEL || String(os.cpus().length), 10));
const MAX_QUEUE = parseInt(process.env.MAX_QUEUE || '60', 10);
const RATE_LIMIT_PER_MIN = parseInt(process.env.RATE_LIMIT_PER_MIN || '300', 10);
const COMPILE_TIMEOUT_MS = parseInt(process.env.COMPILE_TIMEOUT_SEC || '90', 10) * 1000;
const MAX_CODE_BYTES = 200 * 1024;
const EXTRA_BUILD_PROPERTIES = (process.env.EXTRA_BUILD_PROPERTIES || '')
  .split(';').map(s => s.trim()).filter(Boolean);

// Boards students may compile for. Keys match BlocklyDuino's board ids.
// Only boards whose upload protocol the web page supports are useful, but
// every board here at least compiles (handy for "Verify").
const BOARDS = {
  arduino_uno:      { fqbn: 'arduino:avr:uno',                       name: 'Arduino Uno' },
  arduino_nano:     { fqbn: 'arduino:avr:nano:cpu=atmega328',        name: 'Arduino Nano' },
  arduino_mini:     { fqbn: 'arduino:avr:mini:cpu=atmega328',        name: 'Arduino Mini' },
  arduino_pro16:    { fqbn: 'arduino:avr:pro:cpu=16MHzatmega328',    name: 'Arduino Pro Mini 5V' },
  arduino_pro8:     { fqbn: 'arduino:avr:pro:cpu=8MHzatmega328',     name: 'Arduino Pro Mini 3.3V' },
  lilypad:          { fqbn: 'arduino:avr:lilypad:cpu=atmega328',     name: 'LilyPad' },
  arduino_mega:     { fqbn: 'arduino:avr:mega:cpu=atmega2560',       name: 'Arduino Mega' },
  arduino_leonardo: { fqbn: 'arduino:avr:leonardo',                  name: 'Arduino Leonardo' },
  arduino_micro:    { fqbn: 'arduino:avr:micro',                     name: 'Arduino Micro' },
  arduino_yun:      { fqbn: 'arduino:avr:yun',                       name: 'Arduino Yun' },
};
const DEFAULT_BOARD = 'arduino_uno';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

function run(cmd, args, { timeoutMs = COMPILE_TIMEOUT_MS, cwd } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env: process.env });
    let stdout = '', stderr = '', killed = false;
    const timer = setTimeout(() => { killed = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stdout.on('data', d => { if (stdout.length < 5e6) stdout += d; });
    child.stderr.on('data', d => { if (stderr.length < 5e6) stderr += d; });
    child.on('error', err => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: String(err), killed }); });
    child.on('close', code => { clearTimeout(timer); resolve({ code, stdout, stderr, killed }); });
  });
}

/**
 * Refuse code that tries to read files from the server through the compiler
 * (e.g. #include "/etc/passwd" or asm(".incbin ...")). Normal Arduino code
 * never needs these.
 */
function checkCodeIsSafe(code) {
  const includeRe = /#\s*include\s*[<"]([^>"]*)[>"]/g;
  let m;
  while ((m = includeRe.exec(code)) !== null) {
    const p = m[1].trim();
    if (p.startsWith('/') || p.startsWith('\\') || /^[A-Za-z]:/.test(p) || p.includes('..')) {
      return `"#include ${m[1]}" is not allowed. Use library names like <Servo.h>.`;
    }
  }
  if (/\.incbin|\.include\b|__has_include_next|#\s*include_next|#\s*import\b/.test(code)) {
    return 'This code uses a compiler feature that is not allowed on the class server.';
  }
  return null;
}

/** Make compiler messages readable for students: hide temp folder paths. */
function cleanMessages(text, sketchDir) {
  if (!text) return '';
  let t = text.split(sketchDir + path.sep).join('');
  t = t.split(sketchDir).join('sketch');
  t = t.replace(/\/opt\/arduino\/[^\s:]*\/(libraries|packages)\//g, '$1/');
  t = t.replace(/\/tmp\/[^\s:]*\//g, '');
  return t.trim();
}

// ---------------------------------------------------------------------------
// Compile
// ---------------------------------------------------------------------------
async function compile(code, boardId) {
  const board = BOARDS[boardId] || BOARDS[DEFAULT_BOARD];
  const work = await fsp.mkdtemp(path.join(os.tmpdir(), 'bdc-'));
  const sketchDir = path.join(work, 'sketch');
  const outDir = path.join(work, 'out');
  const buildDir = path.join(work, 'build');
  try {
    await fsp.mkdir(sketchDir);
    await fsp.writeFile(path.join(sketchDir, 'sketch.ino'), code, 'utf8');
    const args = ['compile', '--fqbn', board.fqbn, '--json',
      '--build-path', buildDir, '--output-dir', outDir, '--warnings', 'default'];
    for (const p of EXTRA_BUILD_PROPERTIES) args.push('--build-property', p);
    args.push(sketchDir);

    const started = Date.now();
    const r = await run('arduino-cli', args);
    const seconds = ((Date.now() - started) / 1000).toFixed(1);

    if (r.killed) {
      return { ok: false, board: boardId, errors: 'The compile took too long and was stopped. Try again in a moment.' };
    }
    let result = null;
    try { result = JSON.parse(r.stdout); } catch (e) { /* fall through */ }
    if (!result) {
      return { ok: false, board: boardId,
        errors: cleanMessages(r.stderr || r.stdout || 'Unknown compiler error.', sketchDir) };
    }
    if (!result.success) {
      return { ok: false, board: boardId, seconds,
        errors: cleanMessages(result.compiler_err || result.error || r.stderr, sketchDir) };
    }
    const hex = await fsp.readFile(path.join(outDir, 'sketch.ino.hex'), 'utf8');
    const sizes = (result.builder_result && result.builder_result.executable_sections_size) || [];
    const text = sizes.find(s => s.name === 'text') || {};
    const data = sizes.find(s => s.name === 'data') || {};
    return {
      ok: true, board: boardId, fqbn: board.fqbn, seconds, hex,
      size: { flash: text.size, flashMax: text.max_size, ram: data.size, ramMax: data.max_size },
      warnings: cleanMessages(result.compiler_err, sketchDir),
    };
  } finally {
    fsp.rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

// Simple line so that a classroom of compiles doesn't overload one small server.
let running = 0;
const waiting = [];
function withSlot(fn) {
  return new Promise((resolve, reject) => {
    const go = () => {
      running++;
      fn().then(resolve, reject).finally(() => {
        running--;
        if (waiting.length) waiting.shift()();
      });
    };
    if (running < MAX_PARALLEL) go();
    else if (waiting.length >= MAX_QUEUE) reject(Object.assign(new Error('busy'), { busy: true }));
    else waiting.push(go);
  });
}

// Per-address rate limit (sliding one-minute window).
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 60000);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 10000) hits.clear();
  return list.length > RATE_LIMIT_PER_MIN;
}

// ---------------------------------------------------------------------------
// Info about what is installed (shown at GET /)
// ---------------------------------------------------------------------------
let installedLibraries = [];
let cliVersion = '';
async function loadInfo() {
  const v = await run('arduino-cli', ['version', '--json'], { timeoutMs: 30000 });
  try { cliVersion = JSON.parse(v.stdout).VersionString; } catch (e) { cliVersion = v.stdout.trim(); }
  const l = await run('arduino-cli', ['lib', 'list', '--json'], { timeoutMs: 30000 });
  try {
    const parsed = JSON.parse(l.stdout);
    const arr = Array.isArray(parsed) ? parsed : (parsed.installed_libraries || []);
    installedLibraries = arr.map(x => {
      const lib = x.library || x;
      return { name: lib.name, version: lib.version };
    }).sort((a, b) => a.name.localeCompare(b.name));
  } catch (e) { installedLibraries = []; }
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------
function corsHeaders(req) {
  const origin = (req.headers.origin || '').replace(/\/+$/, '');
  const h = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  if (ALLOWED_ORIGINS.includes('*')) h['Access-Control-Allow-Origin'] = '*';
  else if (ALLOWED_ORIGINS.includes(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

function originAllowed(req) {
  if (ALLOWED_ORIGINS.includes('*')) return true;
  const origin = (req.headers.origin || '').replace(/\/+$/, '');
  return ALLOWED_ORIGINS.includes(origin);
}

function send(res, req, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(req) });
  res.end(body);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('too big'), { tooBig: true })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { res.writeHead(204, corsHeaders(req)); return res.end(); }

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
    return send(res, req, 200, {
      ok: true, service: 'BlocklyDuino Classroom compile server', arduinoCli: cliVersion,
      boards: Object.keys(BOARDS), libraries: installedLibraries,
      busy: { running, waiting: waiting.length },
    });
  }

  if (req.method === 'POST' && url.pathname === '/compile') {
    if (!originAllowed(req)) return send(res, req, 403, { ok: false, errors: 'This web page is not allowed to use this compile server (check ALLOWED_ORIGINS).' });
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (rateLimited(ip)) return send(res, req, 429, { ok: false, errors: 'Too many compiles right now. Wait a minute and try again.' });

    let payload;
    try { payload = JSON.parse(await readBody(req, MAX_CODE_BYTES + 4096)); }
    catch (e) { return send(res, req, e.tooBig ? 413 : 400, { ok: false, errors: e.tooBig ? 'The program is too large.' : 'Bad request.' }); }

    const code = typeof payload.code === 'string' ? payload.code : '';
    const boardId = typeof payload.board === 'string' && BOARDS[payload.board] ? payload.board : DEFAULT_BOARD;
    if (!code.trim()) return send(res, req, 400, { ok: false, errors: 'There is no code to compile.' });
    const unsafe = checkCodeIsSafe(code);
    if (unsafe) return send(res, req, 400, { ok: false, errors: unsafe });

    try {
      const result = await withSlot(() => compile(code, boardId));
      log(`compile board=${boardId} ok=${result.ok} ${result.seconds || '?'}s ip=${ip}`);
      return send(res, req, 200, result);
    } catch (e) {
      if (e.busy) return send(res, req, 503, { ok: false, errors: 'The class server is busy. Try again in a few seconds.' });
      log('compile crashed', e);
      return send(res, req, 500, { ok: false, errors: 'The compile server had a problem. Try again.' });
    }
  }

  send(res, req, 404, { ok: false, errors: 'Not found' });
}

// ---------------------------------------------------------------------------
// Self-test: compile every test sketch. Used during the Docker build so a
// missing library is caught before students ever see it. Also pre-builds
// the Arduino core so the first real compile is fast.
// ---------------------------------------------------------------------------
async function selfTest() {
  const dir = path.join(__dirname, 'test');
  const files = (await fsp.readdir(dir)).filter(f => f.endsWith('.ino')).sort();
  let failed = 0;
  for (const f of files) {
    const code = await fsp.readFile(path.join(dir, f), 'utf8');
    const boardMatch = code.match(/^\/\/\s*board:\s*(\S+)/m);
    const board = boardMatch ? boardMatch[1] : DEFAULT_BOARD;
    const r = await compile(code, board);
    if (r.ok) {
      console.log(`PASS  ${f}  (${board}, ${r.size.flash} bytes, ${r.seconds}s)`);
    } else {
      failed++;
      console.log(`FAIL  ${f}  (${board})\n${r.errors}\n`);
    }
  }
  console.log(`\n${files.length - failed}/${files.length} test sketches compiled.`);
  return failed === 0;
}

if (require.main !== module) {
  // loaded by a test file; don't start anything
} else if (process.argv.includes('--selftest')) {
  selfTest().then(ok => process.exit(ok ? 0 : 1), e => { console.error(e); process.exit(1); });
} else {
  loadInfo().finally(() => {
    http.createServer((req, res) => {
      handle(req, res).catch(e => { log('error', e); try { send(res, req, 500, { ok: false, errors: 'Server error' }); } catch (_) {} });
    }).listen(PORT, () => log(`Compile server listening on port ${PORT}; ${installedLibraries.length} libraries; allowed origins: ${ALLOWED_ORIGINS.join(', ')}`));
  });
}

module.exports = { checkCodeIsSafe, cleanMessages, BOARDS };
