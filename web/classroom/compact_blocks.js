/**
 * BlocklyDuino Classroom - compact blocks and clearer English names.
 *
 * - Removes the large 64x64 pictures from blocks (digital pin, PWM, Grove
 *   parts, servo...) so blocks are small, like classic BlocklyDuino.
 *   Turn pictures back on with blockPictures: true in config.js.
 * - Renames English blocks to Arduino-style names (digitalWrite, analogRead,
 *   tone...) and fixes some labels that were left in German.
 *
 * Loaded after Blockly and the language files, before the workspace is
 * created, so every block picks up these settings.
 *
 * GPL-3.0-or-later, as part of BlocklyDuino Classroom.
 */
(function () {
  'use strict';
  const CFG = window.CLASSROOM_CONFIG || {};

  // ---- Compact blocks: skip decorative pictures ---------------------------
  if (CFG.blockPictures !== true && Blockly.Input && Blockly.FieldImage) {
    // Blocks that stacked their labels next to the picture read better on one line.
    const INLINE = new Set(['grove_led', 'grove_button', 'grove_rotary_angle', 'grove_tilt_switch',
      'grove_piezo_buzzer', 'grove_relay', 'grove_temperature_sensor', 'grove_sound_sensor',
      'grove_pir_motion_sensor', 'grove_line_finder', 'grove_ultrasonic_ranger',
      'grove_thumb_joystick', 'grove_serial_lcd_power', 'grove_serial_lcd_effect',
      'servo_move', 'servo_read_degrees', 'board_base_inout_digital_write',
      'board_base_inout_analog_write', 'RELAY_LOGICAL', 'RELAY_MOSFET',
      'ds18b20_search', 'ds18b20_temp']);
    const origAppend = Blockly.Input.prototype.appendField;
    Blockly.Input.prototype.appendField = function (field, opt_name) {
      if (field instanceof Blockly.FieldImage && !field.clickHandler_) {
        const w = (field.size_ && field.size_.width) || field.width_ || 0;
        if (w >= 40) { // big part photo: leave it out
          const b = this.sourceBlock_;
          if (b && INLINE.has(b.type)) b.__classroomInline = true;
          return this;
        }
      }
      return origAppend.call(this, field, opt_name);
    };
    // After a block is built, put its labels on one line if it lost a picture.
    const origInitSvg = Blockly.BlockSvg && Blockly.BlockSvg.prototype.initSvg;
    if (origInitSvg) {
      Blockly.BlockSvg.prototype.initSvg = function () {
        if (this.__classroomInline && !this.__classroomInlineDone) {
          this.__classroomInlineDone = true;
          try { this.setInputsInline(true); } catch (e) { /* ignore */ }
        }
        return origInitSvg.apply(this, arguments);
      };
    }
  }

  // ---- Serial.begin starts at 9600 (matches the Serial Monitor), not 300 ----
  if (Blockly.Input) {
    const prevAppend = Blockly.Input.prototype.appendField;
    Blockly.Input.prototype.appendField = function (field, opt_name) {
      const r = prevAppend.call(this, field, opt_name);
      try {
        const b = this.sourceBlock_;
        if (opt_name === 'SPEED' && b && b.type === 'board_serial_init' && field.getOptions) {
          const want = String(CFG.serialMonitorBaud || 9600);
          if (field.getOptions().some(o => o[1] === want)) field.setValue(want);
        }
      } catch (e) { /* ignore */ }
      return r;
    };
  }

  // ---- Arduino-style English names ------------------------------------------
  const lang = (window.Code && Code.LANG) || 'en';
  if (lang === 'en') {
    Object.assign(Blockly.Msg, {
      ARDUINO_INOUT_BUILDIN_LED_INPUT: 'built-in LED',
      ARDUINO_INOUT_BUILDIN_LED_TOOLTIP: 'Turn the LED on the Arduino board (pin 13) on or off',
      ARDUINO_INOUT_DIGITAL_WRITE_INPUT1: 'digitalWrite pin',
      ARDUINO_INOUT_DIGITAL_WRITE_INPUT2: 'to',
      ARDUINO_INOUT_DIGITAL_WRITE_TOOLTIP: 'Set a digital pin HIGH (5V) or LOW (0V)',
      ARDUINO_INOUT_DIGITAL_READ_INPUT: 'digitalRead pin',
      ARDUINO_INOUT_DIGITAL_READ_TOOLTIP: 'Read a digital pin: HIGH or LOW',
      ARDUINO_INOUT_ANALOG_WRITE_INPUT1: 'analogWrite pin',
      ARDUINO_INOUT_ANALOG_WRITE_INPUT2: 'value',
      ARDUINO_INOUT_ANALOG_WRITE_TOOLTIP: 'PWM output on a ~ pin: 0 (off) to 255 (full)',
      ARDUINO_INOUT_ANALOG_READ_INPUT: 'analogRead pin',
      ARDUINO_INOUT_ANALOG_READ_TOOLTIP: 'Read an analog pin: 0 to 1023',
      ARDUINO_BASE_DELAY_DELAY_TIME: 'delay ms',
      ARDUINO_BASE_DELAY_TOOLTIP: 'Wait this many milliseconds (1000 ms = 1 second)',
      ARDUINO_BASE_ANGLE: 'angle',
      ARDUINO_BASE_MAP2: 'from 0-1023 to 0-',
      ARDUINO_BASE_MAP_TOOLTIP: 'Re-map a number from 0-1023 to 0 up to another number',
      ARDUINO_TONE_INPUT1: 'tone pin',
      ARDUINO_TONE_INPUT2: 'frequency Hz',
      ARDUINO_TONE_TOOLTIP: 'Play a sound on a pin (connect a buzzer)',
      ARDUINO_NOTONE_INPUT: 'noTone pin',
      ARDUINO_NOTONE_TOOLTIP: 'Stop the sound on a pin',
      SERIAL_INIT: 'Serial.begin speed',
      SERIAL_PRINT_CONTENT: 'Serial print',
      SERIAL_PRINT_TOOLTIP: 'Send text or a number to the Serial Monitor',
      SERIAL_PRINT_FORMAT: 'Serial print as',
      SERIAL_READ: 'Serial read',
      SERIAL_AVAILABLE: 'Serial available?',
      SERIAL_FLUSH: 'Serial flush',
      SERIAL_READSTRINGUNTIL_CONTENT: 'Serial read text until',
      SERVO_PIN: 'pin',
      SERVO_MOVE_INPUT: 'servo',
      SERVO_MOVE_DEGREE: 'angle (0-180°)',
      SERVO_MOVE_TOOLTIP: 'Turn a servo to an angle from 0 to 180 degrees',
      SERVO_READ_DEGREES_INPUT: 'servo angle',
      SERVO_READ_DEGREES_TOOLTIP: 'The last angle sent to the servo',
      DS18B20_TEXT1: 'DS18B20 sensor',
      DS18B20_INPUT1: 'on pin',
      DS18B20_TEXT2: 'DS18B20 temperature',
      RELAY_LOGICAL_INPUT: 'on pin',
      RELAY_MOSFET_INPUT: 'on pin',
    });
  }
})();
