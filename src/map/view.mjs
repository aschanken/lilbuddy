// view.mjs — `lil --map`: show the boss what Lil Buddy knows about their
// machine. The lines are the very lines the model receives (renderPrompt),
// styled and wrapped for a human; `--raw` prints them byte for byte.

import { PAL, width } from "../ui/ansi.mjs";
import { header } from "../ui/panel.mjs";
import { tilde } from "./survey.mjs";
import { notesFile } from "./index.mjs";

// Lines meant only for the model's eyes.
const FOR_MODEL = [/^~ is the boss's home/, /^\s+in a lilcmd that depends/, /^\s+\(full definitions/];

function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return "just now";
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}

// Paths in green, "→ edit X" in amber, warnings amber, "apply:" quieter.
// `base` is the line's own colour, restored after every highlight.
function paint(text, base = "") {
  const painted = text
    .replace(/(→ edit )(\S+)/g, `${PAL.AMBER}$1${PAL.BOLD}$2${PAL.RESET}`)
    .replace(/(^|[\s(,])((?:~|\/)[^\s,()·]*)/g, (m, pre, p) => (p.length > 1 ? `${pre}${PAL.GREEN}${p}${PAL.RESET}` : m))
    .replace(/(apply:|includes:|sources:|startup:|live:|hosts:)/g, `${PAL.GRAY}$1${PAL.RESET}`)
    .replace(/(\[in use\])/g, `${PAL.AMBER}$1${PAL.RESET}`)
    .replace(/(ALL of these load[^)]*)/g, `${PAL.AMBER}$1${PAL.RESET}`)
    .replace(/(⚠[^·]*)/g, `${PAL.AMBER}$1${PAL.RESET}`)
    .replace(/(NOT the real program here)/g, `${PAL.AMBER}$1${PAL.RESET}`);
  return base ? base + painted.split(PAL.RESET).join(PAL.RESET + base) + PAL.RESET : painted;
}

// Word-wrap plain text to `cols`, continuation lines indented under the text.
function wrap(text, cols, indent) {
  const words = text.split(/(?<=\s)/);
  const out = [];
  let line = "";
  for (const w of words) {
    if (line && width(line + w.trimEnd()) > cols) { out.push(line.trimEnd()); line = " ".repeat(indent) + w.trimStart(); } else line += w;
  }
  if (line.trim()) out.push(line.trimEnd());
  return out;
}

export function mapScreen(map, { cols = 100, nerd = true, now = Date.now(), runtime = "~/.cache/lil" } = {}) {
  const w = Math.max(40, Math.min(cols, 120));
  const out = [header(nerd)];
  const tokens = Math.round(map.prompt.length / 3.8);
  const watched = Object.keys(map.data.witness || {}).length;
  out.push(`${PAL.AMBER}${PAL.BOLD} LOCAL MAP${PAL.RESET}${PAL.GRAY} · surveyed ${map.fresh ? "just now" : ago(now - map.built)} · watching ${watched} paths for changes${PAL.RESET}`);
  for (const raw of map.prompt.split("\n")) {
    if (FOR_MODEL.some((re) => re.test(raw))) continue;
    const sec = raw.match(/^## (.+?)(?: — | \(|$)(.*)$/);
    if (sec) {
      if (/^LOCAL MAP/.test(sec[1])) continue;
      out.push("", `${PAL.AMBER}${PAL.BOLD} ▌${sec[1]}${PAL.RESET}`);
      continue;
    }
    if (!raw.trim()) continue;
    const indent = raw.match(/^\s*/)[0].length;
    const label = indent === 0 ? raw.match(/^([^:]{1,40}?):\s/) : null;
    for (const [i, l] of wrap(` ${raw}`, w, indent + 3).entries()) {
      if (i === 0 && label) {
        out.push(` ${PAL.GREEN}${PAL.BOLD}${label[1]}${PAL.RESET}:${paint(l.slice(label[1].length + 2))}`);
      } else if (indent) out.push(paint(l, PAL.DIM));
      else out.push(paint(l));
    }
  }
  out.push("");
  const nf = tilde(notesFile(map.c.env), map.c.home);
  const foot = [
    `≈${tokens} tokens ride along with every question, worded the same each time so the provider's prompt cache absorbs them.`,
    `Exact text: lil --map --raw · full detail he pulls on demand: ${tilde(runtime, map.c.home)}/map.full.txt`,
    `Teach him what the disk can't: lil --note "the NAS is nas.lan" (${nf})`,
  ];
  for (const f of foot) {
    for (const l of wrap(` ${f}`, w, 1)) {
      out.push(`${PAL.GRAY}${l.replace(/(lil --[a-z]+(?: --raw| "[^"]*")?)/g, `${PAL.AMBER}$1${PAL.GRAY}`)}${PAL.RESET}`);
    }
  }
  if (map.c.env.LIL_MAP === "0") out.push(`${PAL.AMBER} ⚠ LIL_MAP=0 — only your notes are being sent.${PAL.RESET}`);
  return out.join("\n");
}
