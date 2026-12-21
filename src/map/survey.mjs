// survey.mjs — the filesystem primitives the local map is built from.
//
// Every path the survey looks at — present or absent — is recorded with a
// signature (mtimes + size). The cache is valid exactly as long as none of
// those signatures change, so creating ~/.config/tmux/tmux.conf, re-pointing a
// symlink or installing a new binary (its PATH directory's mtime moves)
// rebuilds the map on the very next run, and nothing else ever does.

import fs from "node:fs";
import path from "node:path";

const MAX_READ = 256 * 1024;

// "-" absent · "<mtime>:x" dangling link · "<mtime>:<mtime>:<f|d|o>:<size>".
// The kind matters: a FIFO or device at a config path must never be opened —
// a synchronous open on a FIFO blocks forever, and no timer can rescue it.
function signature(p) {
  let l;
  try { l = fs.lstatSync(p); } catch { return "-"; }
  let s = null;
  if (l.isSymbolicLink()) { try { s = fs.statSync(p); } catch { /* dangling */ } } else s = l;
  if (!s) return `${Math.trunc(l.mtimeMs)}:x`;
  const kind = s.isFile() ? "f" : s.isDirectory() ? "d" : "o";
  return `${Math.trunc(l.mtimeMs)}:${Math.trunc(s.mtimeMs)}:${kind}:${kind === "d" ? 0 : s.size}`;
}

// True when any witnessed path changed since it was recorded.
export function stale(witness) {
  for (const [p, sig] of Object.entries(witness || {})) if (signature(p) !== sig) return true;
  return false;
}

export class Survey {
  constructor({ home, env = {} }) {
    this.home = home;
    try { this.realHome = fs.realpathSync(home); } catch { this.realHome = home; }
    this.env = env;
    this.witness = new Map();
  }

  watch(p) {
    if (!this.witness.has(p)) this.witness.set(p, signature(p));
    return this.witness.get(p);
  }

  exists(p) { const s = this.watch(p); return s !== "-" && !s.endsWith(":x"); }
  isDir(p) { return this.watch(p).split(":")[2] === "d"; }
  isFile(p) { return this.watch(p).split(":")[2] === "f"; }

  isLink(p) {
    this.watch(p);
    try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; }
  }

  read(p, max = MAX_READ) {
    if (!this.isFile(p)) return "";
    try {
      const fd = fs.openSync(p, "r");
      try {
        const buf = Buffer.alloc(max);
        const n = fs.readSync(fd, buf, 0, max, 0);
        return buf.subarray(0, n).toString("utf8");
      } finally { fs.closeSync(fd); }
    } catch { return ""; }
  }

  list(dir) {
    if (!this.isDir(dir)) return [];
    try { return fs.readdirSync(dir).sort(); } catch { return []; }
  }

  // The first existing path of a list.
  first(paths) { return paths.find((p) => p && this.exists(p)) || ""; }

  record() { return Object.fromEntries(this.witness); }
}

// --- paths ------------------------------------------------------------------

export function tilde(p, home) {
  if (!p || !home || home === "/") return p;
  if (p === home) return "~";
  return p.startsWith(home + "/") ? `~${p.slice(home.length)}` : p;
}

// Expand what rc files write in front of paths: ~, $HOME, ${XDG_CONFIG_HOME:-…},
// $ZDOTDIR … Anything left unresolved means we cannot know: null.
export function expandPath(raw, { home, vars = {}, base = "" }) {
  if (!raw) return null;
  let p = raw.trim().replace(/^(["'])(.*)\1$/, "$2");
  const lookup = (name, fallback) => {
    if (name === "HOME") return home;
    if (vars[name]) return vars[name];
    return fallback;
  };
  let unresolved = false;
  p = p.replace(/\$\{(\w+)(?::?[-=]([^}]*))?\}|\$(\w+)/g, (_, a, dflt, b) => {
    const v = lookup(a || b, dflt !== undefined ? dflt.replace(/^~(?=\/|$)/, home).replace(/\$\{?HOME\}?/g, home) : undefined);
    if (v === undefined) { unresolved = true; return ""; }
    return v;
  });
  if (unresolved) return null;
  if (p === "~" || p.startsWith("~/")) p = home + p.slice(1);
  if (!path.isAbsolute(p)) {
    if (!base) return null;
    p = path.resolve(base, p);
  }
  return path.normalize(p);
}

// Simple globbing: wildcards in the last segment only (that is what rc files
// do: conf.d/*.zsh). zsh glob qualifiers like (N) or (.N) are dropped.
export function expandGlob(p, survey) {
  const clean = p.replace(/\([.\-^@NnoOLlr0-9:]*\)$/, "");
  if (!/[*?[]/.test(clean)) return [clean];
  const dir = path.dirname(clean);
  if (/[*?[]/.test(dir)) return [];
  const re = new RegExp(`^${path.basename(clean)
    .replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]")}$`);
  return survey.list(dir).filter((f) => re.test(f) && !f.startsWith(".")).map((f) => path.join(dir, f));
}

// --- what a config file pulls in --------------------------------------------

const stripComment = (line) => (/^\s*#/.test(line) ? "" : line.replace(/\s+#.*$/, ""));

// Raw include targets of one file, by syntax family. Not expanded yet.
export function includeTargets(text, kind) {
  const out = [];
  const lines = text.split("\n").map(stripComment);
  if (kind === "sh") {
    const loops = {};
    for (const line of lines) {
      const loop = line.match(/\bfor\s+(\w+)\s+in\s+([^;]+?)\s*(?:;|$)/);
      if (loop) loops[loop[1]] = loop[2].split(/\s+/).filter(Boolean);
    }
    for (const line of lines) {
      for (const m of line.matchAll(/(?:^|[\s;&|{(])(?:source|\.)\s+(?:-\S+\s+)*(["']?)([^\s"';|&)]+)\1/g)) {
        const t = m[2];
        if (t.startsWith("<") || t.startsWith("-")) continue;
        const v = t.match(/^\$\{?(\w+)\}?$/);
        if (v && loops[v[1]]) out.push(...loops[v[1]]);
        else out.push(t);
      }
    }
  } else if (kind === "tmux") {
    for (const line of lines) {
      const m = line.match(/^\s*(?:source-file|source)\s+(?:-[A-Za-z]+\s+)*(["']?)([^"'\s]+)\1/);
      if (m) out.push(m[2]);
    }
  } else if (kind === "ssh") {
    for (const line of lines) {
      const m = line.match(/^\s*Include\s+(.+)$/i);
      if (m) out.push(...m[1].trim().split(/\s+/).map((t) => (t.startsWith("/") || t.startsWith("~") ? t : `~/.ssh/${t}`)));
    }
  } else if (kind === "kitty" || kind === "wm") {
    for (const line of lines) {
      const m = line.match(/^\s*(?:include|globinclude)\s+(.+)$/);
      if (m) out.push(m[1].trim());
    }
  } else if (kind === "hypr") {
    for (const line of lines) {
      const m = line.match(/^\s*source\s*=\s*(.+)$/);
      if (m) out.push(m[1].trim());
    }
  } else if (kind === "ghostty" || kind === "ini") {
    const key = kind === "ghostty" ? "config-file" : "include";
    for (const line of lines) {
      const m = line.match(new RegExp(`^\\s*${key}\\s*=\\s*\\??(["']?)([^"'\\n]+)\\1\\s*$`));
      if (m) out.push(m[2].trim());
    }
  } else if (kind === "alacritty") {
    const m = text.match(/^\s*import\s*=\s*\[([\s\S]*?)\]/m);
    if (m) for (const s of m[1].matchAll(/["']([^"']+)["']/g)) out.push(s[1]);
  }
  return out;
}

// The files a config pulls in, depth-first, existing files only.
export function includeGraph(file, kind, survey, { home, vars = {}, depth = 3, cap = 24 } = {}) {
  const seen = new Set([file]);
  const edges = [];
  const walk = (f, d) => {
    if (d >= depth || seen.size >= cap) return;
    for (const raw of includeTargets(survey.read(f), kind)) {
      const p = expandPath(raw, { home, vars, base: path.dirname(f) });
      if (!p) continue;
      for (const g of expandGlob(p, survey)) {
        if (seen.has(g) || !survey.isFile(g) || seen.size >= cap) continue;
        seen.add(g);
        edges.push({ from: f, to: g });
        walk(g, d + 1);
      }
    }
  };
  walk(file, 0);
  return edges;
}

// --- where a file really comes from -----------------------------------------

// Walk up from a path looking for the git repository that holds it.
export function gitRoot(p, survey, stopAt = "/") {
  let dir = survey.isDir(p) ? p : path.dirname(p);
  for (;;) {
    if (survey.exists(path.join(dir, ".git"))) return dir;
    if (dir === stopAt || dir === path.dirname(dir)) return "";
    dir = path.dirname(dir);
  }
}

// chezmoi source names: dot_config/private_foo/executable_bar.tmpl → .config/foo/bar
const CHEZMOI_ATTR = /^(?:(?:after|before|create|modify|remove|run|once|onchange|symlink|encrypted|private|readonly|empty|executable|exact|literal|external)_)*/;
export function chezmoiTargetName(name) {
  return name.replace(CHEZMOI_ATTR, "").replace(/^dot_/, ".").replace(/(\.tmpl|\.literal|\.age|\.asc)+$/, "");
}

// The chezmoi source file for a target under ~, or "".
export function chezmoiSource(target, sourceDir, home, survey) {
  const rel = path.relative(home, target);
  if (!rel || rel.startsWith("..")) return "";
  let dir = sourceDir;
  for (const seg of rel.split(path.sep)) {
    const hit = survey.list(dir).find((n) => chezmoiTargetName(n) === seg);
    if (!hit) return "";
    dir = path.join(dir, hit);
  }
  return dir;
}

// Where a config file really lives, who manages it, and where an edit belongs.
//   { real, via, edit, note }
//   via: "stow:<pkg>" | "symlink" | "chezmoi" | "yadm" | "bare-git" | "git" | "nix" | ""
export function provenance(file, survey, dot) {
  const { home, realHome } = survey;
  // Linked if the file itself is a symlink, or a directory above it is (stow
  // "tree folding" links ~/.config/nvim itself, not the files inside it).
  let real = "";
  try { real = fs.realpathSync(file); } catch { /* dangling or unreadable */ }
  const rel = path.relative(home, file);
  const expected = rel && !rel.startsWith("..") ? path.join(realHome, rel) : file;
  const linked = survey.isLink(file) || (real && real !== expected);
  if (linked) {
    if (!real) { try { real = path.resolve(path.dirname(file), fs.readlinkSync(file)); } catch { /* unreadable */ } }
    if (!real) return { real: "", via: "", edit: file, note: "" };
    if (real.startsWith("/nix/store/")) {
      return { real, via: "nix", edit: dot.nix?.edit || "", note: "read-only nix store — change it through nix, then switch" };
    }
    const root = gitRoot(real, survey);
    if (root) {
      const relHome = path.relative(home, file);
      const relRepo = path.relative(root, real);
      let via = "symlink";
      // ~/dotfiles/<pkg>/<path under ~> — on a path boundary, so that
      // ~/.zshrc → dotfiles/macos.zshrc is not "package macos".
      if (relRepo.endsWith(`/${relHome}`)) {
        const pkg = relRepo.slice(0, relRepo.length - relHome.length - 1);
        if (pkg && !pkg.includes("/")) via = `stow:${pkg}`;
      }
      return { real, via, edit: real, note: "", repo: root };
    }
    return { real, via: "symlink", edit: real, note: "" };
  }
  if (dot.chezmoi) {
    const src = chezmoiSource(file, dot.chezmoi.dir, home, survey);
    if (src) {
      const tmpl = src.endsWith(".tmpl");
      return { real: "", via: "chezmoi", edit: src, note: `${tmpl ? "template — " : ""}then: chezmoi apply` };
    }
  }
  if (dot.yadm?.files?.has(rel)) return { real: "", via: "yadm", edit: file, note: "tracked in place by yadm" };
  if (dot.bare?.files?.has(rel)) return { real: "", via: "bare-git", edit: file, note: `tracked in place by ${dot.bare.alias || "a bare repo"}` };
  const root = gitRoot(file, survey, home);
  if (root && root !== home) return { real: "", via: "git", edit: file, note: "", repo: root };
  return { real: "", via: "", edit: file, note: "" };
}
