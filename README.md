# BlocklyDuino Classroom

BlocklyDuino v2 (block programming for Arduino), set up so students can **compile and upload straight from Chrome** on Chromebooks and Windows PCs. Students need no login, no extension and no installed software.

- `web/`: the BlocklyDuino website (publish with GitHub Pages)
  - `web/config.js`: **the one settings file**: your compile server address and the default board
  - `web/classroom/`: what was added: cloud compile, USB upload (Web Serial + STK500), Serial Monitor, and fixes for broken BlocklyDuino blocks
- `server/`: the compile server (arduino-cli in a Docker container; deploy to Google Cloud Run or Render)
  - `server/libraries.txt`: the Arduino libraries installed on the server
  - `server/test/`: sketches the server compiles while it is built, to catch missing libraries
- `tests/`: uploader tests against a simulated Arduino bootloader (`node tests/stk500.test.js file.hex file.bin`)
- **`SETUP-GUIDE.md`: start here**

## What changed from BlocklyDuino v2
- **Verify** and **Upload** now use a cloud compile server and Chrome's Web Serial, instead of a helper program installed on each computer.
- **Pick port** opens Chrome's own USB device picker.
- The **Serial Monitor** is built in: it reads and sends at any baud rate, and pauses automatically during an upload.
- Compiler errors appear in the message panel and are marked on the matching line of the code panel.
- The C++ code panel is visible by default. Hand edits to the code are what get compiled.
- About 40 standard blocks (random number, round, constrain, text length/search/substring/case/trim/count/replace/reverse, colours, switch, null, prompt) had broken Arduino code generators. They now produce valid C++. The Lists category was removed because Blockly lists have no Arduino C++ equivalent and never compiled. Every block in the toolbox was compiled in testing.
- Serial print blocks start `Serial` at 9600 automatically if the "serial init" block is missing.
- Variables of every type are declared correctly. The original skipped one type.
- Blocks are compact by default (no big part pictures) with Arduino-style names: digitalWrite, analogRead, tone, Serial print... Set `blockPictures: true` in `config.js` to bring the pictures back.
- The blocks and code panel always fill the screen. The divider drags smoothly (mouse, trackpad or touch), double-click hides the code, and the page remembers the size.
- **Save** opens Chrome's Save-as window (or downloads to Downloads), Ctrl+S works, and **Open** loads a project (.bduino) into the blocks or an Arduino sketch (.ino) into the code panel. Copy copies the whole program, and the new Paste button pastes code in.
- Typed, pasted or opened code is kept ("Code edited by hand") until the student clicks "Use blocks again". It is also saved inside the project file.
- The Tools menu opens the bundled tools (HackCable wiring, Block Factory, HTML blocks, colour converter). Menu items that need the desktop app are hidden.
- Serial.begin defaults to 9600, the same as the Serial Monitor.
- The default board is the Arduino Uno, and changing boards no longer breaks the page address.

## License
BlocklyDuino is GPL-3.0 (see `web/LICENSE`), and the additions here are released under the same license. Blockly is Apache-2.0. Each Arduino library installed on the server keeps its own license.
