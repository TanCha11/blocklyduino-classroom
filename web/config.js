/*
 * BlocklyDuino Classroom settings.
 * This is the only file you need to edit after setting up the compile server.
 */
window.CLASSROOM_CONFIG = {
  // Address of your compile server (no slash at the end).
  // You get this when you deploy the server, e.g.
  //   "https://blocklyduino-compiler-abc123-uc.a.run.app"
  compileServer: "https://blocklyduino-compiler-461665547404.us-central1.run.app",

  // Board selected when a student opens the page.
  defaultBoard: "arduino_uno",

  // Default speed for the Serial Monitor (match Serial.begin(...) in the code).
  serialMonitorBaud: 9600,

  // Show the big part pictures on blocks (true) or keep blocks compact (false).
  blockPictures: false,

  // How much of the screen the C++ code panel starts with (0 hides it).
  // Students can drag the divider; the page remembers their choice.
  codePanelPercent: 35,
};
