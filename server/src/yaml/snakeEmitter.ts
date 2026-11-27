/**
 * A faithful port of the parts of SnakeYAML 2.x's `Emitter` / `SafeRepresenter` / `Resolver`
 * (https://bitbucket.org/snakeyaml/snakeyaml) that the old (Scala) server exercised when writing
 * item files via moultingyaml's `prettyPrint` (block style, plain default scalar style, width 80,
 * indent 2, unicode allowed, unix line breaks).
 *
 * Purpose: the new server writes item YAML files that are *byte-identical* to what the old server
 * wrote. That keeps diffs clean for users that keep their DB under version control.
 * Correctness is checked against golden output from the old code in `test/fixtures/old-yaml`.
 *
 * Only the following document shape is supported:
 *   a top-level block mapping with plain simple keys, whose values are
 *   strings, integers, or non-empty block sequences of strings.
 *
 * Like Java, this code works on UTF-16 code units for column counting.
 */

const BEST_WIDTH = 80;
const BEST_INDENT = 2;
const LINE_BREAK = "\n";

// --- Character classes (org.yaml.snakeyaml.scanner.Constant) ---
const LINEBR_S = "\n\u0085\u2028\u2029";
const NULL_BL_T_S = "\0 \t";
const NULL_BL_T_LINEBR_S = "\0 \t\r" + LINEBR_S;

/** `Constant.has(c)`. (Sets only contain BMP characters, so astral code points are never members.) */
function has(set: string, c: number): boolean {
  return c <= 0xffff && set.indexOf(String.fromCharCode(c)) !== -1;
}
/** `Constant.LINEBR.has(c)`; `c == 0` is the end-of-text sentinel and never a line break. */
function isLinebr(c: number): boolean {
  return c !== 0 && has(LINEBR_S, c);
}
/** `Constant.LINEBR.has(c, additional)` */
function isLinebrOr(c: number, additional: string): boolean {
  return isLinebr(c) || has(additional, c);
}
function codePointAt(s: string, i: number): number {
  return s.codePointAt(i)!;
}
function charCount(cp: number): number {
  return cp >= 0x10000 ? 2 : 1;
}

/** `StreamReader.isPrintable(int)` */
export function isPrintableCodePoint(c: number): boolean {
  return (c >= 0x20 && c <= 0x7e) || c === 0x9 || c === 0xa || c === 0xd || c === 0x85
    || (c >= 0xa0 && c <= 0xd7ff) || (c >= 0xe000 && c <= 0xfffd)
    || (c >= 0x10000 && c <= 0x10ffff);
}

/** `StreamReader.isPrintable(String)`. Lone surrogates are not printable. */
export function isPrintableString(s: string): boolean {
  for (let i = 0; i < s.length;) {
    const c = codePointAt(s, i);
    if (!isPrintableCodePoint(c)) return false;
    i += charCount(c);
  }
  return true;
}

// --- Resolver (YAML 1.1 implicit types) ---
const BOOL = /^(?:yes|Yes|YES|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF)$/;
const FLOAT = new RegExp("^(" + "[-+]?(?:[0-9][0-9_]*)\\.[0-9_]*(?:[eE][-+]?[0-9]+)?"
  + "|[-+]?(?:[0-9][0-9_]*)(?:[eE][-+]?[0-9]+)"
  + "|[-+]?\\.[0-9_]+(?:[eE][-+]?[0-9]+)?"
  + "|[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\\.[0-9_]*"
  + "|[-+]?\\.(?:inf|Inf|INF)" + "|\\.(?:nan|NaN|NAN)" + ")$");
const INT = new RegExp("^(?:" + "[-+]?0b_*[0-1][0-1_]*"
  + "|[-+]?0_*[0-7][0-7_]*"
  + "|[-+]?(?:0|[1-9][0-9_]*)"
  + "|[-+]?0x_*[0-9a-fA-F][0-9a-fA-F_]*"
  + "|[-+]?[1-9][0-9_]*(?::[0-5]?[0-9])+"
  + ")$");
const MERGE = /^(?:<<)$/;
const NULL = /^(?:~|null|Null|NULL| )$/;
const EMPTY = /^$/;
const TIMESTAMP = /^(?:[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]|[0-9][0-9][0-9][0-9]-[0-9][0-9]?-[0-9][0-9]?(?:[Tt]|[ \t]+)[0-9][0-9]?:[0-9][0-9]:[0-9][0-9](?:\.[0-9]*)?(?:[ \t]*(?:Z|[-+][0-9][0-9]?(?::[0-9][0-9])?))?)$/;
const YAML_RE = /^(?:!|&|\*)$/;

interface ResolverTuple { re: RegExp; limit: number }
const resolversByFirst = new Map<string, ResolverTuple[]>();
const nullKeyResolvers: ResolverTuple[] = [];
function addResolver(re: RegExp, first: string | null, limit = 1024) {
  if (first === null) {
    nullKeyResolvers.push({ re, limit });
    return;
  }
  for (const ch of first) {
    if (ch === "\0") {
      nullKeyResolvers.push({ re, limit });
      continue;
    }
    let list = resolversByFirst.get(ch);
    if (!list) resolversByFirst.set(ch, list = []);
    list.push({ re, limit });
  }
}
addResolver(BOOL, "yYnNtTfFoO", 10);
addResolver(INT, "-+0123456789");
addResolver(FLOAT, "-+0123456789.");
addResolver(MERGE, "<", 10);
addResolver(NULL, "~nN\0", 10);
addResolver(EMPTY, null, 10);
addResolver(TIMESTAMP, "0123456789", 50);
addResolver(YAML_RE, "!&*", 10);

/** True iff SnakeYAML's resolver would resolve this plain scalar to `!!str`. */
export function resolvesToStr(value: string): boolean {
  const list = value.length === 0 ? undefined : resolversByFirst.get(value.charAt(0));
  for (const r of list ?? []) {
    if (value.length <= r.limit && r.re.test(value)) return false;
  }
  for (const r of nullKeyResolvers) {
    if (value.length <= r.limit && r.re.test(value)) return false;
  }
  return true;
}

// --- Scalar analysis ---
interface ScalarAnalysis {
  empty: boolean;
  multiline: boolean;
  allowBlockPlain: boolean;
  allowSingleQuoted: boolean;
  allowBlock: boolean;
}

function hasLeadingZero(scalar: string): boolean {
  return /^0[0-9_]+$/.test(scalar);
}

function analyzeScalar(scalar: string): ScalarAnalysis {
  if (scalar.length === 0) {
    return { empty: true, multiline: false, allowBlockPlain: true, allowSingleQuoted: true, allowBlock: false };
  }
  let blockIndicators = false;
  let lineBreaks = false;
  let specialCharacters = false;
  const leadingZeroNumber = hasLeadingZero(scalar);
  let leadingSpace = false, leadingBreak = false, trailingSpace = false, trailingBreak = false;
  let breakSpace = false, spaceBreak = false;
  if (scalar.startsWith("---") || scalar.startsWith("...")) {
    blockIndicators = true;
  }
  let preceededByWhitespace = true;
  let followedByWhitespace = scalar.length === 1 || has(NULL_BL_T_LINEBR_S, codePointAt(scalar, 1));
  let previousSpace = false;
  let previousBreak = false;
  let index = 0;
  while (index < scalar.length) {
    const c = codePointAt(scalar, index);
    const ch = String.fromCodePoint(c);
    if (index === 0) {
      if ("#,[]{}&*!|>'\"%@`".includes(ch)) blockIndicators = true;
      if ((c === 0x3f /* ? */ || c === 0x3a /* : */) && followedByWhitespace) blockIndicators = true;
      if (c === 0x2d /* - */ && followedByWhitespace) blockIndicators = true;
    } else {
      if (c === 0x3a && followedByWhitespace) blockIndicators = true;
      if (c === 0x23 /* # */ && preceededByWhitespace) blockIndicators = true;
    }
    const isLineBreak = isLinebr(c);
    if (isLineBreak) lineBreaks = true;
    if (!(c === 0x0a || (0x20 <= c && c <= 0x7e))) {
      if (c === 0x85 || (c >= 0xa0 && c <= 0xd7ff) || (c >= 0xe000 && c <= 0xfffd)
        || (c >= 0x10000 && c <= 0x10ffff)) {
        // unicode is used, allowUnicode = true
      } else {
        specialCharacters = true;
      }
    }
    if (c === 0x20) {
      if (index === 0) leadingSpace = true;
      if (index === scalar.length - 1) trailingSpace = true;
      if (previousBreak) breakSpace = true;
      previousSpace = true;
      previousBreak = false;
    } else if (isLineBreak) {
      if (index === 0) leadingBreak = true;
      if (index === scalar.length - 1) trailingBreak = true;
      if (previousSpace) spaceBreak = true;
      previousSpace = false;
      previousBreak = true;
    } else {
      previousSpace = false;
      previousBreak = false;
    }
    index += charCount(c);
    preceededByWhitespace = has(NULL_BL_T_S, c) || isLineBreak;
    followedByWhitespace = true;
    if (index + 1 < scalar.length) {
      const nextIndex = index + charCount(codePointAt(scalar, index));
      if (nextIndex < scalar.length) {
        followedByWhitespace = has(NULL_BL_T_S, codePointAt(scalar, nextIndex)) || isLineBreak;
      }
    }
  }
  let allowBlockPlain = true, allowSingleQuoted = true, allowBlock = true;
  if (leadingSpace || leadingBreak || trailingSpace || trailingBreak || leadingZeroNumber) {
    allowBlockPlain = false;
  }
  if (trailingSpace) allowBlock = false;
  if (breakSpace) allowBlockPlain = allowSingleQuoted = false;
  if (spaceBreak || specialCharacters) allowBlockPlain = allowSingleQuoted = allowBlock = false;
  if (blockIndicators) allowBlockPlain = false;
  return { empty: false, multiline: lineBreaks, allowBlockPlain, allowSingleQuoted, allowBlock };
}

const ESCAPE_REPLACEMENTS = new Map<number, string>([
  [0x0, "0"], [0x7, "a"], [0x8, "b"], [0x9, "t"], [0xa, "n"], [0xb, "v"], [0xc, "f"], [0xd, "r"],
  [0x1b, "e"], [0x22, "\""], [0x5c, "\\"], [0x85, "N"], [0xa0, "_"], [0x2028, "L"], [0x2029, "P"],
]);

const MULTILINE_PATTERN = /[\n\u0085\u2028\u2029]/;

type Style = "plain" | "single" | "double" | "literal";

export type YamlValue = string | number | bigint | string[];

/** Emits a single top-level block mapping, mimicking SnakeYAML exactly. */
export class SnakeEmitter {
  private out: string[] = [];
  private column = 0;
  private whitespace = true;
  private indention = true;
  /** `null` corresponds to Java's `indent == null` */
  private indent: number | null = null;

  static emitMapping(entries: [string, YamlValue][]): string {
    const e = new SnakeEmitter();
    e.mapping(entries);
    return e.out.join("");
  }

  private mapping(entries: [string, YamlValue][]) {
    // expectBlockMapping: increaseIndent(false, false)
    this.indent = 0;
    for (const [key, value] of entries) {
      // ExpectBlockMappingKey
      this.writeIndent();
      // simple key: plain, not split
      if (!/^[a-z]+$/.test(key)) throw new Error(`Unsupported key ${key}`);
      this.writePlain(key, false);
      // ExpectBlockMappingSimpleValue
      this.writeIndicator(":", false, false, false);
      if (Array.isArray(value)) {
        if (value.length === 0) throw new Error("Empty sequences are not supported");
        // expectBlockSequence: indentless since mappingContext && !indention
        if (this.indention) throw new Error("Unexpected emitter state");
        // indent unchanged (indentless)
        for (const elem of value) {
          this.writeIndent();
          // writeWhitespace(indicatorIndent = 0) is a no-op
          this.writeIndicator("-", true, false, true);
          this.scalarNode(elem);
        }
      } else {
        this.scalarNode(value);
      }
    }
    // MappingEnd: indent = null; DocumentEnd: writeIndent()
    this.indent = null;
    this.writeIndent();
  }

  /** expectScalar for a value (non-simple-key context) */
  private scalarNode(value: string | number | bigint) {
    const saved = this.indent;
    // increaseIndent(true, false)
    this.indent = this.indent === null ? BEST_INDENT : this.indent + BEST_INDENT;
    if (typeof value !== "string") {
      // RepresentNumber: Tag.INT, always implicit-plain
      this.writePlain(value.toString(), true);
    } else {
      if (!isPrintableString(value)) {
        // SnakeYAML would emit this as !!binary. We never write such strings (see sanitizeString).
        throw new Error("Refusing to emit non-printable string");
      }
      const requested: Style = MULTILINE_PATTERN.test(value) ? "literal" : "plain";
      const analysis = analyzeScalar(value);
      const style = chooseScalarStyle(value, requested, analysis);
      switch (style) {
        case "plain": this.writePlain(value, true); break;
        case "single": this.writeSingleQuoted(value, true); break;
        case "double": this.writeDoubleQuoted(value, true); break;
        case "literal": this.writeLiteral(value); break;
      }
    }
    this.indent = saved;
  }

  // --- Writers ---
  private write(s: string) {
    this.out.push(s);
  }

  private writeIndicator(indicator: string, needWhitespace: boolean, whitespace: boolean, indentation: boolean) {
    if (!this.whitespace && needWhitespace) {
      this.column++;
      this.write(" ");
    }
    this.whitespace = whitespace;
    this.indention = this.indention && indentation;
    this.column += indicator.length;
    this.write(indicator);
  }

  private writeIndent() {
    const indent = this.indent ?? 0;
    if (!this.indention || this.column > indent || (this.column === indent && !this.whitespace)) {
      this.writeLineBreak(null);
    }
    this.writeWhitespace(indent - this.column);
  }

  private writeWhitespace(length: number) {
    if (length <= 0) return;
    this.whitespace = true;
    this.column += length;
    this.write(" ".repeat(length));
  }

  private writeLineBreak(data: string | null) {
    this.whitespace = true;
    this.indention = true;
    this.column = 0;
    this.write(data ?? LINE_BREAK);
  }

  private writeBreaks(data: string) {
    for (const br of data) {
      if (br === "\n") this.writeLineBreak(null);
      else this.writeLineBreak(br);
    }
  }

  private writeSingleQuoted(text: string, split: boolean) {
    this.writeIndicator("'", true, false, false);
    let spaces = false;
    let breaks = false;
    let start = 0, end = 0;
    while (end <= text.length) {
      let ch = 0;
      if (end < text.length) ch = text.charCodeAt(end);
      if (spaces) {
        if (ch === 0 || ch !== 0x20) {
          if (start + 1 === end && this.column > BEST_WIDTH && split && start !== 0 && end !== text.length) {
            this.writeIndent();
          } else {
            const len = end - start;
            this.column += len;
            this.write(text.substring(start, end));
          }
          start = end;
        }
      } else if (breaks) {
        if (ch === 0 || !isLinebr(ch)) {
          if (text.charAt(start) === "\n") this.writeLineBreak(null);
          this.writeBreaks(text.substring(start, end));
          this.writeIndent();
          start = end;
        }
      } else {
        if (isLinebrOr(ch, "\0 '")) {
          if (start < end) {
            const len = end - start;
            this.column += len;
            this.write(text.substring(start, end));
            start = end;
          }
        }
      }
      if (ch === 0x27 /* ' */) {
        this.column += 2;
        this.write("''");
        start = end + 1;
      }
      if (ch !== 0) {
        spaces = ch === 0x20;
        breaks = isLinebr(ch);
      }
      end++;
    }
    this.writeIndicator("'", false, false, false);
  }

  private writeDoubleQuoted(text: string, split: boolean) {
    this.writeIndicator("\"", true, false, false);
    let start = 0;
    let end = 0;
    while (end <= text.length) {
      let ch: number | null = null;
      if (end < text.length) ch = text.charCodeAt(end);
      if (ch === null || "\"\\\u0085\u2028\u2029\uFEFF".indexOf(String.fromCharCode(ch)) !== -1
        || !(0x20 <= ch && ch <= 0x7e)) {
        if (start < end) {
          const len = end - start;
          this.column += len;
          this.write(text.substring(start, end));
          start = end;
        }
        if (ch !== null) {
          let data: string;
          const rep = ESCAPE_REPLACEMENTS.get(ch);
          if (rep !== undefined) {
            data = "\\" + rep;
          } else {
            let codePoint: number;
            const isHigh = ch >= 0xd800 && ch <= 0xdbff;
            if (isHigh && end + 1 < text.length) {
              const ch2 = text.charCodeAt(end + 1);
              // Character.toCodePoint does not validate ch2
              codePoint = ((ch - 0xd800) << 10) + (ch2 - 0xdc00) + 0x10000;
            } else {
              codePoint = ch;
            }
            if (isPrintableCodePoint(codePoint)) {
              data = String.fromCodePoint(codePoint);
              if (charCount(codePoint) === 2) end++;
            } else {
              if (ch <= 0xff) {
                const s = "0" + ch.toString(16);
                data = "\\x" + s.substring(s.length - 2);
              } else if (charCount(codePoint) === 2) {
                end++;
                const s = "000" + codePoint.toString(16);
                data = "\\U" + s.substring(s.length - 8);
              } else {
                const s = "000" + ch.toString(16);
                data = "\\u" + s.substring(s.length - 4);
              }
            }
          }
          this.column += data.length;
          this.write(data);
          start = end + 1;
        }
      }
      if ((0 < end && end < text.length - 1) && (ch === 0x20 || start >= end)
        && (this.column + (end - start)) > BEST_WIDTH && split) {
        let data: string;
        if (start >= end) data = "\\";
        else data = text.substring(start, end) + "\\";
        if (start < end) start = end;
        this.column += data.length;
        this.write(data);
        this.writeIndent();
        this.whitespace = false;
        this.indention = false;
        if (text.charAt(start) === " ") {
          data = "\\";
          this.column += data.length;
          this.write(data);
        }
      }
      end += 1;
    }
    this.writeIndicator("\"", false, false, false);
  }

  private determineBlockHints(text: string): string {
    let hints = "";
    if (isLinebrOr(text.charCodeAt(0), " ")) hints += String(BEST_INDENT);
    const ch1 = text.charCodeAt(text.length - 1);
    if (!isLinebr(ch1)) hints += "-";
    else if (text.length === 1 || isLinebr(text.charCodeAt(text.length - 2))) hints += "+";
    return hints;
  }

  private writeLiteral(text: string) {
    const hints = this.determineBlockHints(text);
    this.writeIndicator("|" + hints, true, false, false);
    this.writeLineBreak(null);
    let breaks = true;
    let start = 0, end = 0;
    while (end <= text.length) {
      let ch = 0;
      if (end < text.length) ch = text.charCodeAt(end);
      if (breaks) {
        if (ch === 0 || !isLinebr(ch)) {
          this.writeBreaks(text.substring(start, end));
          if (ch !== 0) this.writeIndent();
          start = end;
        }
      } else {
        if (ch === 0 || isLinebr(ch)) {
          // Note: Java does not update `column` here
          this.write(text.substring(start, end));
          if (ch === 0) this.writeLineBreak(null);
          start = end;
        }
      }
      if (ch !== 0) breaks = isLinebr(ch);
      end++;
    }
  }

  private writePlain(text: string, split: boolean) {
    if (text.length === 0) return;
    if (!this.whitespace) {
      this.column++;
      this.write(" ");
    }
    this.whitespace = false;
    this.indention = false;
    let spaces = false;
    let breaks = false;
    let start = 0, end = 0;
    while (end <= text.length) {
      let ch = 0;
      if (end < text.length) ch = text.charCodeAt(end);
      if (spaces) {
        if (ch !== 0x20) {
          if (start + 1 === end && this.column > BEST_WIDTH && split) {
            this.writeIndent();
            this.whitespace = false;
            this.indention = false;
          } else {
            const len = end - start;
            this.column += len;
            this.write(text.substring(start, end));
          }
          start = end;
        }
      } else if (breaks) {
        if (!isLinebr(ch)) {
          if (text.charAt(start) === "\n") this.writeLineBreak(null);
          this.writeBreaks(text.substring(start, end));
          this.writeIndent();
          this.whitespace = false;
          this.indention = false;
          start = end;
        }
      } else {
        if (isLinebrOr(ch, "\0 ")) {
          const len = end - start;
          this.column += len;
          this.write(text.substring(start, end));
          start = end;
        }
      }
      if (ch !== 0) {
        spaces = ch === 0x20;
        breaks = isLinebr(ch);
      }
      end++;
    }
  }
}

function chooseScalarStyle(value: string, requested: Style, analysis: ScalarAnalysis): Style {
  // Tag is always !!str; implicit[0] (can omit tag in plain) iff the resolver yields !!str.
  if (requested === "plain" && resolvesToStr(value)) {
    // flowLevel == 0, not a simple key
    if (analysis.allowBlockPlain) return "plain";
  }
  if (requested === "literal") {
    if (analysis.allowBlock) return "literal";
  }
  if (requested === "plain") {
    if (analysis.allowSingleQuoted) return "single";
  }
  return "double";
}
