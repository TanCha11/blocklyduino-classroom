/**
 * BlocklyDuino Classroom - Arduino uploader over Web Serial.
 *
 * Speaks the STK500v1 protocol used by the bootloader on the Arduino Uno,
 * Nano, Mini, Pro Mini and LilyPad (ATmega328P), the same thing avrdude does
 * when you click Upload in the Arduino IDE. Works in Chrome on ChromeOS,
 * Windows, macOS and Linux with no extension or driver install.
 *
 * Usage (browser):
 *   const port = await navigator.serial.requestPort();
 *   await STK500.upload(port, hexText, STK500.PROFILES.arduino_uno, {
 *     onProgress: (stage, pct) => ..., onLog: msg => ...
 *   });
 *
 * GPL-3.0-or-later, as part of BlocklyDuino Classroom.
 */
(function (root) {
  'use strict';

  const C = {
    OK: 0x10, FAILED: 0x11, UNKNOWN: 0x12, NODEVICE: 0x13, INSYNC: 0x14, NOSYNC: 0x15,
    CRC_EOP: 0x20,
    GET_SYNC: 0x30, ENTER_PROGMODE: 0x50, LEAVE_PROGMODE: 0x51,
    LOAD_ADDRESS: 0x55, PROG_PAGE: 0x64, READ_PAGE: 0x74, READ_SIGN: 0x75,
  };

  const SIG_328P = [0x1e, 0x95, 0x0f];
  const SIG_328 = [0x1e, 0x95, 0x14];

  /**
   * Board upload settings. bauds are tried in order (Nanos come with either
   * the new 115200 bootloader or the old 57600 one).
   */
  const PROFILES = {
    arduino_uno:   { name: 'Arduino Uno',          bauds: [115200, 57600], pageSize: 128, maxFlash: 32256, signatures: [SIG_328P, SIG_328] },
    arduino_nano:  { name: 'Arduino Nano',         bauds: [115200, 57600], pageSize: 128, maxFlash: 30720, signatures: [SIG_328P, SIG_328] },
    arduino_mini:  { name: 'Arduino Mini',         bauds: [115200, 57600], pageSize: 128, maxFlash: 28672, signatures: [SIG_328P, SIG_328] },
    arduino_pro16: { name: 'Arduino Pro Mini 5V',  bauds: [57600, 115200], pageSize: 128, maxFlash: 30720, signatures: [SIG_328P, SIG_328] },
    arduino_pro8:  { name: 'Arduino Pro Mini 3.3V', bauds: [57600, 115200], pageSize: 128, maxFlash: 30720, signatures: [SIG_328P, SIG_328] },
    lilypad:       { name: 'LilyPad',              bauds: [57600, 115200], pageSize: 128, maxFlash: 30720, signatures: [SIG_328P, SIG_328] },
  };

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const hex2 = n => n.toString(16).padStart(2, '0');

  class UploadError extends Error {
    constructor(message, hint) { super(message); this.name = 'UploadError'; this.hint = hint || ''; }
  }

  // -------------------------------------------------------------------------
  // Intel HEX
  // -------------------------------------------------------------------------
  /** Parse an Intel HEX file into a flat byte array (gaps filled with 0xFF). */
  function parseIntelHex(text) {
    const chunks = [];
    let base = 0, maxAddr = 0, sawEof = false;
    const lines = String(text).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      if (line[0] !== ':') throw new Error(`HEX line ${i + 1}: missing ':'`);
      const bytes = [];
      for (let j = 1; j < line.length; j += 2) {
        const b = parseInt(line.substr(j, 2), 16);
        if (Number.isNaN(b)) throw new Error(`HEX line ${i + 1}: bad character`);
        bytes.push(b);
      }
      const len = bytes[0];
      if (bytes.length !== len + 5) throw new Error(`HEX line ${i + 1}: wrong length`);
      const sum = bytes.reduce((a, b) => (a + b) & 0xff, 0);
      if (sum !== 0) throw new Error(`HEX line ${i + 1}: checksum error`);
      const addr = (bytes[1] << 8) | bytes[2];
      const type = bytes[3];
      const data = bytes.slice(4, 4 + len);
      if (type === 0x00) {
        const start = base + addr;
        chunks.push([start, data]);
        maxAddr = Math.max(maxAddr, start + len);
      } else if (type === 0x01) {
        sawEof = true; break;
      } else if (type === 0x02) {
        base = ((data[0] << 8) | data[1]) << 4;
      } else if (type === 0x04) {
        base = ((data[0] << 8) | data[1]) << 16;
      } // 0x03 / 0x05 (start address) are not needed for AVR
    }
    if (!sawEof) throw new Error('HEX file is incomplete (no end record)');
    const out = new Uint8Array(maxAddr).fill(0xff);
    for (const [start, data] of chunks) out.set(data, start);
    return out;
  }

  // -------------------------------------------------------------------------
  // Buffered reader with timeouts on top of a ReadableStream
  // -------------------------------------------------------------------------
  class ByteReader {
    constructor(readable) {
      this.reader = readable.getReader();
      this.buf = [];
      this.waiter = null;
      this.closed = false;
      this.error = null;
      this.loop();
    }
    async loop() {
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          if (value) for (const b of value) this.buf.push(b);
          if (this.waiter) this.waiter();
        }
      } catch (e) {
        this.error = e;
      }
      this.closed = true;
      if (this.waiter) this.waiter();
    }
    flush() { this.buf.length = 0; }
    async read(n, timeoutMs) {
      const deadline = Date.now() + timeoutMs;
      while (this.buf.length < n) {
        if (this.closed) throw new UploadError('The USB connection closed during upload.', 'Check the cable and try again.');
        const left = deadline - Date.now();
        if (left <= 0) return null;
        await new Promise(resolve => {
          const t = setTimeout(() => { this.waiter = null; resolve(); }, left);
          this.waiter = () => { clearTimeout(t); this.waiter = null; resolve(); };
        });
      }
      return this.buf.splice(0, n);
    }
    async release() {
      try { await this.reader.cancel(); } catch (e) { /* ignore */ }
      try { this.reader.releaseLock(); } catch (e) { /* ignore */ }
    }
  }

  // -------------------------------------------------------------------------
  // STK500v1 session
  // -------------------------------------------------------------------------
  class Session {
    constructor(port, reader, writer, log) {
      this.port = port; this.reader = reader; this.writer = writer; this.log = log;
    }
    async write(bytes) { await this.writer.write(new Uint8Array(bytes)); }

    /** Send a command, expect INSYNC + `dataLen` bytes + OK. */
    async cmd(bytes, dataLen = 0, timeoutMs = 1000) {
      await this.write(bytes);
      const first = await this.reader.read(1, timeoutMs);
      if (!first) throw new UploadError('The board stopped answering.', 'Unplug the board, plug it back in, and try again.');
      if (first[0] === C.NOSYNC) throw new UploadError('The board lost sync during upload.', 'Try again.');
      if (first[0] !== C.INSYNC) throw new UploadError(`Unexpected reply from board (0x${hex2(first[0])}).`, 'Try again, or check the board type in BlocklyDuino.');
      const rest = await this.reader.read(dataLen + 1, timeoutMs);
      if (!rest) throw new UploadError('The board stopped answering.', 'Unplug the board, plug it back in, and try again.');
      if (rest[dataLen] !== C.OK) throw new UploadError('The board reported an error while programming.', 'Try again.');
      return rest.slice(0, dataLen);
    }

    /** Pulse DTR/RTS to reset the board into its bootloader. */
    async reset() {
      await this.port.setSignals({ dataTerminalReady: false, requestToSend: false });
      await sleep(250);
      await this.port.setSignals({ dataTerminalReady: true, requestToSend: true });
      await sleep(50);
      this.reader.flush();
    }

    async sync(attempts = 10) {
      for (let i = 0; i < attempts; i++) {
        this.reader.flush();
        await this.write([C.GET_SYNC, C.CRC_EOP]);
        const r = await this.reader.read(2, 250);
        if (r && r[0] === C.INSYNC && r[1] === C.OK) {
          // Some bootloaders answer late to the extra syncs; drain them.
          await sleep(30);
          this.reader.flush();
          return true;
        }
      }
      return false;
    }

    async readSignature() {
      return this.cmd([C.READ_SIGN, C.CRC_EOP], 3);
    }

    async loadAddress(byteAddr) {
      const w = byteAddr >> 1; // address is in 16-bit words
      await this.cmd([C.LOAD_ADDRESS, w & 0xff, (w >> 8) & 0xff, C.CRC_EOP]);
    }

    async programPage(byteAddr, data) {
      await this.loadAddress(byteAddr);
      const n = data.length;
      await this.cmd([C.PROG_PAGE, (n >> 8) & 0xff, n & 0xff, 0x46 /* 'F' flash */, ...data, C.CRC_EOP], 0, 2000);
    }

    async readPage(byteAddr, n) {
      await this.loadAddress(byteAddr);
      return this.cmd([C.READ_PAGE, (n >> 8) & 0xff, n & 0xff, 0x46, C.CRC_EOP], n, 2000);
    }
  }

  /**
   * Upload a compiled program to the board.
   * @param {SerialPort} port  from navigator.serial.requestPort() (must be closed)
   * @param {string} hexText   Intel HEX text from the compile server
   * @param {object} profile   one of STK500.PROFILES
   * @param {object} opts      { onProgress(stage, percent), onLog(msg), verify=true }
   */
  async function upload(port, hexText, profile, opts = {}) {
    const onProgress = opts.onProgress || (() => {});
    const log = opts.onLog || (() => {});
    const verify = opts.verify !== false;

    const image = parseIntelHex(hexText);
    if (image.length > profile.maxFlash) {
      throw new UploadError(`The program is too big for the ${profile.name} (${image.length} of ${profile.maxFlash} bytes).`,
        'Remove some blocks or text and try again.');
    }

    let lastError = null;
    for (const baud of profile.bauds) {
      onProgress('connecting', 0);
      log(`Connecting at ${baud} baud...`);
      try {
        await port.open({ baudRate: baud, bufferSize: 4096 });
      } catch (e) {
        throw new UploadError('Could not open the USB port.',
          'Close the Serial Monitor (and any other tab or program using the board), then try again.');
      }
      const reader = new ByteReader(port.readable);
      const writer = port.writable.getWriter();
      const s = new Session(port, reader, writer, log);
      try {
        let synced = false;
        for (let tryReset = 0; tryReset < 2 && !synced; tryReset++) {
          await s.reset();
          synced = await s.sync();
        }
        if (!synced) {
          lastError = new UploadError(`The board did not answer at ${baud} baud.`);
          log(lastError.message);
          continue; // try the next speed
        }
        log('Board found.');

        const sig = await s.readSignature();
        const sigOk = profile.signatures.some(x => x.every((b, i) => b === sig[i]));
        log('Chip signature: ' + Array.from(sig).map(hex2).join(' '));
        if (!sigOk) {
          throw new UploadError(`This doesn't look like an ${profile.name} (chip signature ${Array.from(sig).map(hex2).join(' ')}).`,
            'Choose the right board with the chip button in BlocklyDuino.');
        }

        await s.cmd([C.ENTER_PROGMODE, C.CRC_EOP]);

        const pages = Math.ceil(image.length / profile.pageSize);
        const total = verify ? pages * 2 : pages;
        let done = 0;
        for (let p = 0; p < pages; p++) {
          const addr = p * profile.pageSize;
          const page = new Uint8Array(profile.pageSize).fill(0xff);
          page.set(image.subarray(addr, addr + profile.pageSize));
          await s.programPage(addr, Array.from(page));
          onProgress('writing', Math.round((++done / total) * 100));
        }
        log(`Wrote ${image.length} bytes.`);

        if (verify) {
          for (let p = 0; p < pages; p++) {
            const addr = p * profile.pageSize;
            const want = image.subarray(addr, Math.min(addr + profile.pageSize, image.length));
            const got = await s.readPage(addr, want.length);
            for (let i = 0; i < want.length; i++) {
              if (got[i] !== want[i]) {
                throw new UploadError(`Check failed at byte ${addr + i}: the board's memory doesn't match.`, 'Try uploading again.');
              }
            }
            onProgress('verifying', Math.round((++done / total) * 100));
          }
          log('Verified.');
        }

        await s.cmd([C.LEAVE_PROGMODE, C.CRC_EOP]);
        onProgress('done', 100);
        return { bytes: image.length, baud };
      } finally {
        try { writer.releaseLock(); } catch (e) { /* ignore */ }
        await reader.release();
        try { await port.close(); } catch (e) { /* ignore */ }
        await sleep(100);
      }
    }
    throw new UploadError(
      (lastError && lastError.message) || 'The board did not answer.',
      'Check that the right board and USB port are selected. If it keeps failing, press the board\'s RESET button just as the upload starts.');
  }

  const api = { upload, parseIntelHex, PROFILES, UploadError, _internal: { ByteReader, Session, C } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.STK500 = api;
})(typeof window !== 'undefined' ? window : globalThis);
