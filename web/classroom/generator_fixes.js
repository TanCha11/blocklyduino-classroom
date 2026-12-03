/**
 * BlocklyDuino Classroom - fixes for BlocklyDuino v2 code generators.
 *
 * Many standard Blockly blocks in BlocklyDuino v2 (random number, round,
 * text length, colours...) either crashed the code panel or produced
 * JavaScript instead of Arduino C++. This file replaces them with versions
 * that produce code the Arduino compiler accepts.
 *
 * GPL-3.0-or-later, as part of BlocklyDuino Classroom.
 */
(function () {
  'use strict';

  function applyFixes() {
    const A = Blockly.Arduino;
    if (!A) return;

    // ---- Operator-order names the original generators use but never defined
    A.ORDER_FUNCTION_CALL = A.ORDER_UNARY_POSTFIX;   // foo()
    A.ORDER_MEMBER = A.ORDER_UNARY_POSTFIX;          // foo.bar
    A.ORDER_LOGICAL_NOT = A.ORDER_UNARY_PREFIX;      // !foo
    A.ORDER_NEGATION = A.ORDER_UNARY_PREFIX;         // -foo
    A.ORDER_MULTIPLICATION = A.ORDER_MULTIPLICATIVE;
    A.ORDER_DIVISION = A.ORDER_MULTIPLICATIVE;
    A.ORDER_MODULUS = A.ORDER_MULTIPLICATIVE;
    A.ORDER_ADDITION = A.ORDER_ADDITIVE;
    A.ORDER_SUBTRACTION = A.ORDER_ADDITIVE;
    A.ORDER_OVERRIDES = [
      [A.ORDER_FUNCTION_CALL, A.ORDER_MEMBER],
      [A.ORDER_FUNCTION_CALL, A.ORDER_FUNCTION_CALL],
      [A.ORDER_MEMBER, A.ORDER_MEMBER],
      [A.ORDER_MEMBER, A.ORDER_FUNCTION_CALL],
      [A.ORDER_LOGICAL_NOT, A.ORDER_LOGICAL_NOT],
      [A.ORDER_MULTIPLICATION, A.ORDER_MULTIPLICATION],
      [A.ORDER_ADDITION, A.ORDER_ADDITION],
      [A.ORDER_LOGICAL_AND, A.ORDER_LOGICAL_AND],
      [A.ORDER_LOGICAL_OR, A.ORDER_LOGICAL_OR],
    ];

    const val = (block, name, order, dflt) => A.valueToCode(block, name, order) || dflt;
    const str = code => 'String(' + code + ')';
    const fn = (name, lines) => A.provideFunction_(name, lines.map(l => l.replace('%NAME%', A.FUNCTION_NAME_PLACEHOLDER_)));

    // Index helper used by text blocks (Blockly counts from 1 by default).
    A.getAdjusted = function (block, atId, opt_delta, opt_negate) {
      let delta = opt_delta || 0;
      if (block.workspace.options.oneBasedIndex) delta--;
      const defaultAt = block.workspace.options.oneBasedIndex ? '1' : '0';
      let at = A.valueToCode(block, atId, delta ? A.ORDER_ADDITIVE : A.ORDER_NONE) || defaultAt;
      if (/^-?\d+(\.\d+)?$/.test(at)) {
        at = String(parseInt(at, 10) + delta);
        if (opt_negate) at = String(-parseInt(at, 10));
      } else {
        if (delta > 0) at = '(' + at + ' + ' + delta + ')';
        else if (delta < 0) at = '(' + at + ' - ' + (-delta) + ')';
        if (opt_negate) at = '-' + at;
      }
      return at;
    };

    // ---- Serial "print for" block used an old Blockly function name
    if (Blockly.Blocks['board_serial_printfor'] && !Blockly.Blocks['board_serial_printfor'].getTitleValue) {
      Blockly.Blocks['board_serial_printfor'].getTitleValue = function (n) { return this.getFieldValue(n); };
    }
    if (Blockly.BlockSvg && !Blockly.BlockSvg.prototype.getTitleValue) {
      Blockly.BlockSvg.prototype.getTitleValue = Blockly.BlockSvg.prototype.getFieldValue;
    }

    // ---- Math ---------------------------------------------------------------
    A['math_random_int'] = function (block) {
      const a = val(block, 'FROM', A.ORDER_COMMA, '0');
      const b = val(block, 'TO', A.ORDER_ADDITIVE, '0');
      return ['random(' + a + ', ' + b + ' + 1)', A.ORDER_FUNCTION_CALL];
    };
    A['math_random_float'] = function () {
      return ['(random(0, 10001) / 10000.0)', A.ORDER_ATOMIC];
    };
    A['math_round'] = function (block) {
      const op = block.getFieldValue('OP');
      const x = val(block, 'NUM', A.ORDER_NONE, '0');
      const f = { ROUND: 'round', ROUNDUP: 'ceil', ROUNDDOWN: 'floor' }[op] || 'round';
      return [f + '(' + x + ')', A.ORDER_FUNCTION_CALL];
    };
    A['math_constrain'] = function (block) {
      const v = val(block, 'VALUE', A.ORDER_COMMA, '0');
      const lo = val(block, 'LOW', A.ORDER_COMMA, '0');
      const hi = val(block, 'HIGH', A.ORDER_COMMA, '0');
      return ['constrain(' + v + ', ' + lo + ', ' + hi + ')', A.ORDER_FUNCTION_CALL];
    };
    // ---- Text ---------------------------------------------------------------
    A['text_length'] = function (block) {
      return [str(val(block, 'VALUE', A.ORDER_NONE, '""')) + '.length()', A.ORDER_MEMBER];
    };
    A['text_isEmpty'] = function (block) {
      return ['(' + str(val(block, 'VALUE', A.ORDER_NONE, '""')) + '.length() == 0)', A.ORDER_ATOMIC];
    };
    A['text_indexOf'] = function (block) {
      const op = block.getFieldValue('END') === 'FIRST' ? 'indexOf' : 'lastIndexOf';
      const find = str(val(block, 'FIND', A.ORDER_NONE, '""'));
      const text = str(val(block, 'VALUE', A.ORDER_NONE, '""'));
      const code = text + '.' + op + '(' + find + ')';
      if (block.workspace.options.oneBasedIndex) return ['(' + code + ' + 1)', A.ORDER_ATOMIC];
      return [code, A.ORDER_MEMBER];
    };
    A['text_charAt'] = function (block) {
      const where = block.getFieldValue('WHERE') || 'FROM_START';
      const text = str(val(block, 'VALUE', A.ORDER_NONE, '""'));
      let code;
      switch (where) {
        case 'FIRST': code = 'String(' + text + '.charAt(0))'; break;
        case 'LAST': code = fn('textCharFromEnd', [
          'String %NAME%(String s, int n) {', '  int i = s.length() - n;', '  if (i < 0) return String("");', '  return String(s.charAt(i));', '}']) + '(' + text + ', 1)'; break;
        case 'FROM_END': code = fn('textCharFromEnd', [
          'String %NAME%(String s, int n) {', '  int i = s.length() - n;', '  if (i < 0) return String("");', '  return String(s.charAt(i));', '}']) + '(' + text + ', ' + A.getAdjusted(block, 'AT', 1) + ')'; break;
        case 'RANDOM': code = fn('textRandomChar', [
          'String %NAME%(String s) {', '  if (s.length() == 0) return String("");', '  return String(s.charAt(random(0, s.length())));', '}']) + '(' + text + ')'; break;
        default: code = 'String(' + text + '.charAt(' + A.getAdjusted(block, 'AT') + '))';
      }
      return [code, A.ORDER_FUNCTION_CALL];
    };
    A['text_getSubstring'] = function (block) {
      const text = str(val(block, 'STRING', A.ORDER_NONE, '""'));
      const w1 = block.getFieldValue('WHERE1'), w2 = block.getFieldValue('WHERE2');
      const len = text + '.length()';
      let a, b;
      if (w1 === 'FIRST') a = '0';
      else if (w1 === 'FROM_END') a = '(' + len + ' - ' + A.getAdjusted(block, 'AT1', 1) + ')';
      else a = A.getAdjusted(block, 'AT1');
      if (w2 === 'LAST') b = len;
      else if (w2 === 'FROM_END') b = '(' + len + ' - ' + A.getAdjusted(block, 'AT2', 0) + ' + 1)';
      else b = A.getAdjusted(block, 'AT2', 1);
      return [text + '.substring(' + a + ', ' + b + ')', A.ORDER_MEMBER];
    };
    A['text_changeCase'] = function (block) {
      const op = block.getFieldValue('CASE');
      const text = str(val(block, 'TEXT', A.ORDER_NONE, '""'));
      let f;
      if (op === 'UPPERCASE') f = fn('textUpper', ['String %NAME%(String s) {', '  s.toUpperCase();', '  return s;', '}']);
      else if (op === 'LOWERCASE') f = fn('textLower', ['String %NAME%(String s) {', '  s.toLowerCase();', '  return s;', '}']);
      else f = fn('textTitleCase', [
        'String %NAME%(String s) {', '  s.toLowerCase();', '  bool start = true;',
        '  for (unsigned int i = 0; i < s.length(); i++) {',
        '    if (start && isAlpha(s[i])) s[i] = toupper(s[i]);',
        '    start = (s[i] == \' \');', '  }', '  return s;', '}']);
      return [f + '(' + text + ')', A.ORDER_FUNCTION_CALL];
    };
    A['text_trim'] = function (block) {
      const mode = block.getFieldValue('MODE');
      const text = str(val(block, 'TEXT', A.ORDER_NONE, '""'));
      const f = fn('textTrim', [
        'String %NAME%(String s, int mode) {',
        '  // mode 0 = both sides, 1 = left, 2 = right',
        '  unsigned int a = 0; int b = s.length() - 1;',
        '  if (mode != 2) while (a < s.length() && isSpace(s[a])) a++;',
        '  if (mode != 1) while (b >= (int)a && isSpace(s[b])) b--;',
        '  return s.substring(a, b + 1);', '}']);
      const m = { BOTH: 0, LEFT: 1, RIGHT: 2 }[mode] || 0;
      return [f + '(' + text + ', ' + m + ')', A.ORDER_FUNCTION_CALL];
    };
    A['text_count'] = function (block) {
      const text = str(val(block, 'TEXT', A.ORDER_NONE, '""'));
      const sub = str(val(block, 'SUB', A.ORDER_NONE, '""'));
      const f = fn('textCount', [
        'int %NAME%(String s, String sub) {',
        '  if (sub.length() == 0) return s.length() + 1;',
        '  int count = 0, i = 0;',
        '  while ((i = s.indexOf(sub, i)) >= 0) { count++; i += sub.length(); }',
        '  return count;', '}']);
      return [f + '(' + text + ', ' + sub + ')', A.ORDER_FUNCTION_CALL];
    };
    A['text_replace'] = function (block) {
      const text = str(val(block, 'TEXT', A.ORDER_NONE, '""'));
      const from = str(val(block, 'FROM', A.ORDER_NONE, '""'));
      const to = str(val(block, 'TO', A.ORDER_NONE, '""'));
      const f = fn('textReplace', ['String %NAME%(String s, String from, String to) {', '  s.replace(from, to);', '  return s;', '}']);
      return [f + '(' + text + ', ' + from + ', ' + to + ')', A.ORDER_FUNCTION_CALL];
    };
    A['text_reverse'] = function (block) {
      const text = str(val(block, 'TEXT', A.ORDER_NONE, '""'));
      const f = fn('textReverse', ['String %NAME%(String s) {', '  String r = "";',
        '  for (int i = s.length() - 1; i >= 0; i--) r += s[i];', '  return r;', '}']);
      return [f + '(' + text + ')', A.ORDER_FUNCTION_CALL];
    };
    A['text_print'] = function (block) {
      const msg = val(block, 'TEXT', A.ORDER_NONE, '""');
      ensureSerial();
      return 'Serial.println(' + msg + ');\n';
    };
    const promptFn = () => fn('textPrompt', [
      'String %NAME%(String message) {',
      '  // Ask over the Serial Monitor and wait for the answer (ends with Enter).',
      '  Serial.println(message);',
      '  while (Serial.available() == 0) { }',
      '  String answer = Serial.readStringUntil(\'\\n\');',
      '  answer.trim();',
      '  return answer;', '}']);
    A['text_prompt_ext'] = function (block) {
      ensureSerial();
      const msg = block.getField('TEXT') ? '"' + block.getFieldValue('TEXT') + '"' : str(val(block, 'TEXT', A.ORDER_NONE, '""'));
      let code = promptFn() + '(' + msg + ')';
      if (block.getFieldValue('TYPE') === 'NUMBER') code += '.toFloat()';
      return [code, A.ORDER_FUNCTION_CALL];
    };
    A['text_prompt'] = A['text_prompt_ext'];

    // ---- Colour (stored as text like "#ff8800") -------------------------------
    const hexFn = () => fn('colourHex2', [
      'String %NAME%(int v) {', '  v = constrain(v, 0, 255);', '  String h = String(v, HEX);',
      '  if (h.length() < 2) h = "0" + h;', '  return h;', '}']);
    A['colour_random'] = function () {
      const h = hexFn();
      const f = fn('colourRandom', ['String %NAME%() {',
        '  return String("#") + ' + h + '(random(0, 256)) + ' + h + '(random(0, 256)) + ' + h + '(random(0, 256));', '}']);
      return [f + '()', A.ORDER_FUNCTION_CALL];
    };
    A['colour_rgb'] = function (block) {
      const r = val(block, 'RED', A.ORDER_COMMA, '0');
      const g = val(block, 'GREEN', A.ORDER_COMMA, '0');
      const b = val(block, 'BLUE', A.ORDER_COMMA, '0');
      const h = hexFn();
      const f = fn('colourRgb', ['String %NAME%(float r, float g, float b) {',
        '  // r, g, b are 0 to 100 percent',
        '  return String("#") + ' + h + '(round(r * 2.55)) + ' + h + '(round(g * 2.55)) + ' + h + '(round(b * 2.55));', '}']);
      return [f + '(' + r + ', ' + g + ', ' + b + ')', A.ORDER_FUNCTION_CALL];
    };
    A['colour_blend'] = function (block) {
      const c1 = val(block, 'COLOUR1', A.ORDER_COMMA, '"#000000"');
      const c2 = val(block, 'COLOUR2', A.ORDER_COMMA, '"#000000"');
      const ratio = val(block, 'RATIO', A.ORDER_COMMA, '0.5');
      const h = hexFn();
      const f = fn('colourBlend', ['String %NAME%(String c1, String c2, float ratio) {',
        '  ratio = constrain(ratio, 0, 1);',
        '  long a = strtol(c1.substring(1).c_str(), NULL, 16);',
        '  long b = strtol(c2.substring(1).c_str(), NULL, 16);',
        '  int r = round(((a >> 16) & 255) * (1 - ratio) + ((b >> 16) & 255) * ratio);',
        '  int g = round(((a >> 8) & 255) * (1 - ratio) + ((b >> 8) & 255) * ratio);',
        '  int bl = round((a & 255) * (1 - ratio) + (b & 255) * ratio);',
        '  return String("#") + ' + h + '(r) + ' + h + '(g) + ' + h + '(bl);', '}']);
      return [f + '(' + c1 + ', ' + c2 + ', ' + ratio + ')', A.ORDER_FUNCTION_CALL];
    };

    // ---- Relay blocks: clear message when the pin box is left empty ---------
    ['RELAY_LOGICAL', 'RELAY_MOSFET'].forEach(type => {
      const orig = A[type];
      if (!orig || orig.__classroom) return;
      A[type] = function (block) {
        const b = block || this;
        if (!String(b.getFieldValue('PIN') || '').trim()) {
          return '\n#error "Relay block: type the pin number the relay is connected to"\n';
        }
        return orig.call(b, b);
      };
      A[type].__classroom = true;
    });

    // ---- Logic ---------------------------------------------------------------
    A['logic_null'] = function () { return ['NULL', A.ORDER_ATOMIC]; };
    A['controls_switch'] = function (block) {
      const sw = A.variableDB_.getName(block.getFieldValue('SWVAR'), Blockly.VARIABLE_CATEGORY_NAME);
      let code = 'switch (' + sw + ') {\n';
      for (let n = 0; n <= (block.casebreakCount_ || 0); n++) {
        if (!block.getInput('CASE' + n)) continue;
        const arg = A.valueToCode(block, 'CASE' + n, A.ORDER_NONE) || '0';
        code += '  case ' + arg + ':\n' + A.statementToCode(block, 'DO' + n) + '    break;\n';
      }
      if (block.defaultCount_) code += '  default:\n' + A.statementToCode(block, 'DEFAULT') + '    break;\n';
      return code + '}\n';
    };

    // ---- Variables -----------------------------------------------------------
    // BlocklyDuino skipped declaring some variables (it assumed the untyped
    // group was always last). Declare every variable once, with its type.
    // Untyped variables (made by "append text" or "switch") become String
    // when used as text, otherwise int.
    if (!A.__classroomInitWrapped) {
      const origInit = A.init;
      A.init = function (workspace) {
        origInit.call(this, workspace);
        try {
          const ws = Code.workspace;
          const nameOf = v => A.variableDB_.getName(v.getId(), Blockly.VARIABLE_CATEGORY_NAME);
          const textVars = new Set();
          ws.getAllBlocks(false).forEach(b => {
            if (b.type === 'text_append' && b.getField('VAR')) textVars.add(b.getFieldValue('VAR'));
          });
          const params = new Set();
          ws.getAllBlocks(false).forEach(b => {
            if (/^procedures_def/.test(b.type) && b.arguments_) b.arguments_.forEach(a => params.add(a));
          });
          const byType = {};
          ws.getAllVariables().forEach(v => {
            let t = v.type;
            if (!t) {
              if (params.has(v.name)) return; // function inputs are declared by the function
              t = textVars.has(v.getId()) ? 'String' : 'int';
            }
            (byType[t] = byType[t] || []).push(nameOf(v));
          });
          let decl = '';
          for (const t in byType) decl += t + ' ' + byType[t].join(', ') + ';\n';
          A.definitions_['variables'] = decl;
        } catch (e) { /* keep BlocklyDuino's own declarations */ }
      };
      A.__classroomInitWrapped = true;
    }

    // Serial "print" blocks did nothing unless the student also added the
    // "serial init" block. Start Serial at 9600 automatically when needed.
    if (!A.__classroomFinishWrapped) {
      const origFinish = A.finish;
      A.finish = function (code) {
        try {
          const all = code + Object.values(A.definitions_ || {}).join('\n') +
            Object.values(A.codeFunctions_ || {}).join('\n') + Object.values(A.userFunctions_ || {}).join('\n');
          if (/\bSerial\s*\.\s*(print|println|write|read|available|parseInt|parseFloat|readString)/.test(all)) ensureSerial();
        } catch (e) { /* ignore */ }
        return origFinish.call(this, code);
      };
      A.__classroomFinishWrapped = true;
    }

    function ensureSerial() {
      try {
        let has = false;
        for (const k in A.setups_) if (/Serial\.begin/.test(A.setups_[k])) has = true;
        if (!has) A.setups_['classroom_serial_begin'] = 'Serial.begin(9600);';
      } catch (e) { /* setups_ not ready */ }
    }
    A.classroomEnsureSerial = ensureSerial;
  }

  // ---- Toolbox: hide blocks that can't work in Arduino C++ ------------------
  // Blockly "lists" are JavaScript-style lists with no fixed type; Arduino C++
  // has no equivalent, so those blocks never compiled. Hide them.
  function fixToolbox() {
    if (typeof jsonToolbox === 'undefined' || jsonToolbox.__classroomFixed) return;
    const HIDE = new Set(['controls_forEach', 'math_on_list']);
    const clean = list => list.filter(item => !(item.kind === 'block' && HIDE.has(item.type)))
      .map(item => { if (item.contents) item.contents = clean(item.contents); return item; });
    jsonToolbox.contents = clean(jsonToolbox.contents.filter(c => c.toolboxitemid !== 'LIST'));
    // Text blocks came with an undeclared variable called "text"; give them
    // ready-to-use sample text instead (students can still drop a variable in).
    const fixXml = item => {
      if (item.blockxml) item.blockxml = item.blockxml.replace(
        /<block type='variables_get'>\s*<field name='VAR'>text<\/field>\s*<\/block>/g,
        "<shadow type='text'><field name='TEXT'>hello</field></shadow>");
      if (item.contents) item.contents.forEach(fixXml);
    };
    jsonToolbox.contents.forEach(fixXml);
    jsonToolbox.__classroomFixed = true;
  }
  try { fixToolbox(); } catch (e) { console.warn('toolbox fix skipped', e); }

  // Generator files load in any order, so apply now and again once all are in.
  try { applyFixes(); } catch (e) { /* Blockly not ready yet */ }
  window.addEventListener('load', () => {
    applyFixes();
    try { Code.renderContent(); } catch (e) { /* ignore */ }
  });
  window.ClassroomGeneratorFixes = applyFixes;
})();
