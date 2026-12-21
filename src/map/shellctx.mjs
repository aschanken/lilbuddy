// shellctx.mjs — the live state of the boss's shell: aliases, abbreviations
// and function names. Only the shell itself knows these (they are not
// exported), so the shell function writes them into the handoff file before
// starting the engine:
//
//   #lil-context
//   <output of `alias`>          zsh: name=value · bash: alias name='value' · fish: alias name 'value'
//   #abbr                        fish only: `abbr --show`
//   #functions                   zsh: one name per line · bash: `declare -F`
//
// Why it matters: RUN evals the command in that shell, so an alias that
// shadows a real command (ls → eza, rm → rm -i) changes what the command does.

import { which } from "../platform.mjs";

const BUILTINS = new Set([
  "cd", "echo", "printf", "read", "test", "kill", "history", "type", "source", "export", "set",
  "unset", "pushd", "popd", "dirs", "jobs", "fg", "bg", "wait", "exec", "exit", "umask", "ulimit",
  "time", "command", "builtin", "eval", "trap", "alias", "unalias", "hash", "pwd",
]);

// Undo one level of shell quoting: 'a'\''b', "a\"b", bare.
export function unquote(s) {
  s = s.trim();
  let out = "";
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "'") {
      const end = s.indexOf("'", i + 1);
      if (end < 0) { out += s.slice(i + 1); break; }
      out += s.slice(i + 1, end); i = end + 1;
    } else if (ch === '"') {
      i++;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === "\\" && i + 1 < s.length) { out += s[i + 1]; i += 2; } else out += s[i++];
      }
      i++;
    } else if (ch === "\\" && i + 1 < s.length) { out += s[i + 1]; i += 2; } else { out += ch; i++; }
  }
  return out;
}

// Secrets have no business leaving the machine inside an alias definition.
const SECRET_KV = /\b([A-Za-z_]*(?:TOKEN|SECRET|PASSW(?:OR)?D|API_?KEY|AUTH|BEARER|PRIVATE_?KEY|CREDENTIALS?)[A-Za-z_]*)(\s*[=:]\s*|\s+)(["']?)(?:(?:Bearer|Basic|Token|token)\s+)?[^\s"']+\3/gi;
const URL_CREDS = /(\b[a-z][\w+.-]*:\/\/[^/\s:@]+:)[^@\s]+@/gi;
const LONG_OPAQUE = /\b(?=[A-Za-z0-9+/_=-]*\d)(?=[A-Za-z0-9+/_=-]*[A-Za-z])[A-Za-z0-9+/_=-]{32,}\b/g;
export function redact(text) {
  return String(text)
    .replace(URL_CREDS, "$1‹redacted›@")
    .replace(SECRET_KV, (_, k, sep) => `${k}${sep.trim() ? sep : " "}‹redacted›`)
    .replace(LONG_OPAQUE, "‹redacted›");
}

function parseAlias(line) {
  let m = line.match(/^alias\s+(?:--\s+)?([^=\s]+)=(.*)$/);           // bash
  if (m) return { name: m[1], value: unquote(m[2]) };
  m = line.match(/^alias\s+(\S+)\s+(.*)$/);                          // fish
  if (m) return { name: unquote(m[1]), value: unquote(m[2]) };
  m = line.match(/^([^=\s'"]+|'[^']+')=(.*)$/);                      // zsh
  if (m) return { name: unquote(m[1]), value: unquote(m[2]) };
  return null;
}

// fish 3.6+: abbr -a [--position X] [--regex R] [--set-cursor[=M]] [--function F] -- name value
function parseAbbr(line) {
  const toks = line.match(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|\S+/g) || [];
  if (toks[0] !== "abbr") return null;
  const rest = [];
  for (let i = 1; i < toks.length; i++) {
    const t = toks[i];
    if (t === "--") { rest.push(...toks.slice(i + 1)); break; }
    if (/^--(position|regex|function|set-cursor)$/.test(t)) { i++; continue; }
    if (t.startsWith("-")) continue;
    rest.push(t);
  }
  if (rest.length < 1) return null;
  return { name: unquote(rest[0]), value: rest.slice(1).map((t) => t.replace(/^'(.*)'$/s, "$1").replace(/\\'/g, "'")).join(" ") };
}

export function parseShellContext(text) {
  const ctx = { aliases: [], abbrs: [], functions: [] };
  if (!text || !text.startsWith("#lil-context")) return null;
  let section = "aliases";
  for (const raw of text.split("\n").slice(1)) {
    const line = raw.replace(/\r$/, "");
    if (!line.trim()) continue;
    if (line === "#abbr") { section = "abbrs"; continue; }
    if (line === "#functions") { section = "functions"; continue; }
    if (section === "aliases") { const a = parseAlias(line); if (a) ctx.aliases.push(a); }
    else if (section === "abbrs") { const a = parseAbbr(line); if (a) ctx.abbrs.push(a); }
    else {
      const name = line.replace(/^declare -f[x]?\s+/, "").trim();
      // Framework internals (_foo, +vi-bar, .helper) are not the boss's.
      if (name && /^[A-Za-z][\w.:-]*$/.test(name)) ctx.functions.push(name);
    }
  }
  return ctx;
}

// Read the dump the shell function left in the handoff file. Called before
// the engine clears that file.
export function readShellContext(file, fs) {
  if (!file) return null;
  try {
    const fd = fs.openSync(file, "r");
    try {
      const buf = Buffer.alloc(256 * 1024);
      const n = fs.readSync(fd, buf, 0, buf.length, 0);
      return parseShellContext(buf.subarray(0, n).toString("utf8"));
    } finally { fs.closeSync(fd); }
  } catch { return null; }
}

// Names that, when typed, no longer mean the program of that name.
export function shadowing(ctx, isCommand = (n) => BUILTINS.has(n) || Boolean(which(n))) {
  if (!ctx) return [];
  const out = [];
  for (const a of ctx.aliases) {
    const head = a.value.trim().split(/\s+/)[0];
    // `alias ls='ls --color=auto'` still runs ls — only flags were added.
    const same = head === a.name || head === `command` || head === `\\${a.name}`;
    if (isCommand(a.name)) out.push({ name: a.name, kind: "alias", value: a.value, flagsOnly: same });
  }
  for (const f of ctx.functions) if (isCommand(f) && !out.some((o) => o.name === f)) out.push({ name: f, kind: "function", value: "", flagsOnly: false });
  return out;
}
