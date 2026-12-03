// Tests the browser uploader against a simulated Arduino bootloader (optiboot).
// Run: node tests/stk500.test.js <file.hex> <reference.bin>
'use strict';
const fs = require('fs');
const assert = require('assert');
const STK500 = require('../web/classroom/stk500.js');

class FakeOptiboot {
  constructor({ baud = 115200, signature = [0x1e, 0x95, 0x0f], corrupt = false, silent = false } = {}) {
    this.baud = baud; this.signature = signature; this.corrupt = corrupt; this.silent = silent;
    this.flash = new Uint8Array(32768).fill(0xff);
    this.addr = 0; this.inBootloader = false; this.rx = [];
    this.openBaud = null; this.dtr = true; this.opened = false; this.resets = 0;
  }
  async open({ baudRate }) {
    if (this.opened) throw new Error('already open');
    this.opened = true; this.openBaud = baudRate; this.inBootloader = true; // DTR asserted on open resets board
    const self = this;
    this.readable = new ReadableStream({ start(c) { self.ctrl = c; } });
    this.writable = new WritableStream({ write(chunk) { self.onData(chunk); } });
  }
  async close() { this.opened = false; try { this.ctrl.close(); } catch (e) {} }
  async setSignals({ dataTerminalReady }) {
    if (dataTerminalReady && !this.dtr) { this.inBootloader = true; this.resets++; }
    this.dtr = dataTerminalReady;
  }
  reply(bytes) { setTimeout(() => { try { this.ctrl.enqueue(new Uint8Array(bytes)); } catch (e) {} }, 1); }
  onData(chunk) {
    if (this.silent || !this.inBootloader) return;
    if (this.openBaud !== this.baud) { this.reply([0x00, 0xf8]); return; } // garbage at wrong speed
    for (const b of chunk) this.rx.push(b);
    this.parse();
  }
  parse() {
    for (;;) {
      const r = this.rx; if (!r.length) return;
      const op = r[0];
      const need = { 0x30: 2, 0x75: 2, 0x50: 2, 0x51: 2, 0x55: 4 }[op];
      if (need) {
        if (r.length < need) return;
        const cmd = r.splice(0, need);
        if (cmd[need - 1] !== 0x20) { this.reply([0x15]); continue; }
        if (op === 0x75) this.reply([0x14, ...this.signature, 0x10]);
        else if (op === 0x55) { this.addr = (cmd[1] | (cmd[2] << 8)) * 2; this.reply([0x14, 0x10]); }
        else { if (op === 0x51) this.inBootloader = false; this.reply([0x14, 0x10]); }
      } else if (op === 0x64) {
        if (r.length < 4) return;
        const n = (r[1] << 8) | r[2];
        if (r.length < 5 + n) return;
        const cmd = r.splice(0, 5 + n);
        assert.strictEqual(cmd[3], 0x46); assert.strictEqual(cmd[4 + n], 0x20);
        const data = cmd.slice(4, 4 + n);
        if (this.corrupt && this.addr === 128) data[5] ^= 0xff;
        this.flash.set(data, this.addr);
        this.reply([0x14, 0x10]);
      } else if (op === 0x74) {
        if (r.length < 5) return;
        const cmd = r.splice(0, 5);
        const n = (cmd[1] << 8) | cmd[2];
        this.reply([0x14, ...this.flash.slice(this.addr, this.addr + n), 0x10]);
      } else {
        r.shift(); // unknown byte
      }
    }
  }
}

async function main() {
  const hex = fs.readFileSync(process.argv[2], 'utf8');
  const ref = fs.readFileSync(process.argv[3]);

  // 1. HEX parser matches avr-objcopy
  const img = STK500.parseIntelHex(hex);
  assert.deepStrictEqual(Buffer.from(img), ref, 'hex parse mismatch');
  console.log('PASS hex parser matches avr-objcopy (' + img.length + ' bytes)');

  // 2. Uno upload at 115200
  let dev = new FakeOptiboot();
  let stages = new Set();
  const r = await STK500.upload(dev, hex, STK500.PROFILES.arduino_uno, { onProgress: s => stages.add(s) });
  assert.deepStrictEqual(Buffer.from(dev.flash.slice(0, ref.length)), ref);
  assert.strictEqual(r.baud, 115200); assert.ok(!dev.opened, 'port left open');
  assert.ok(stages.has('writing') && stages.has('verifying') && stages.has('done'));
  console.log('PASS Uno upload + verify, port closed after');

  // 3. Old Nano bootloader at 57600 (falls back)
  dev = new FakeOptiboot({ baud: 57600 });
  const r2 = await STK500.upload(dev, hex, STK500.PROFILES.arduino_nano, {});
  assert.strictEqual(r2.baud, 57600);
  assert.deepStrictEqual(Buffer.from(dev.flash.slice(0, ref.length)), ref);
  console.log('PASS Nano old bootloader fallback to 57600');

  // 4. Wrong chip
  dev = new FakeOptiboot({ signature: [0x1e, 0x98, 0x01] });
  await assert.rejects(STK500.upload(dev, hex, STK500.PROFILES.arduino_uno, {}), /doesn't look like/);
  assert.ok(!dev.opened);
  console.log('PASS wrong chip signature is reported');

  // 5. Board not answering
  dev = new FakeOptiboot({ silent: true });
  await assert.rejects(STK500.upload(dev, hex, STK500.PROFILES.arduino_uno, {}), e => e.hint && /RESET/.test(e.hint));
  assert.ok(!dev.opened);
  console.log('PASS silent board gives a helpful error');

  // 6. Verify catches bad flash
  dev = new FakeOptiboot({ corrupt: true });
  await assert.rejects(STK500.upload(dev, hex, STK500.PROFILES.arduino_uno, {}), /Check failed/);
  console.log('PASS verify detects a bad write');

  // 7. Too big
  const big = STK500.parseIntelHex; // reuse
  const lines = [];
  for (let a = 0; a < 33000; a += 16) {
    const bytes = [16, (a >> 8) & 0xff, a & 0xff, 0, ...new Array(16).fill(0)];
    const sum = (0x100 - (bytes.reduce((x, y) => x + y, 0) & 0xff)) & 0xff;
    lines.push(':' + [...bytes, sum].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase());
  }
  lines.push(':00000001FF');
  await assert.rejects(STK500.upload(new FakeOptiboot(), lines.join('\n'), STK500.PROFILES.arduino_uno, {}), /too big/);
  console.log('PASS too-big program rejected before touching the board');

  console.log('\nAll uploader tests passed.');
}
main().catch(e => { console.error('FAIL', e); process.exit(1); });
