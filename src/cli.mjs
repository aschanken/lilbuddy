#!/usr/bin/env node
// cli.mjs — entry point. Everything after `lil` is the question unless the
// FIRST argument is one of the few flags below, so `lil what does -l do in ls`
// needs no quoting gymnastics.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { App } from "./app.mjs";
import { PAL, setCaps } from "./ui/ansi.mjs";
import { SCENARIOS } from "./demo.mjs";

const HOME = process.env.LIL_HOME && fs.existsSync(path.join(process.env.LIL_HOME, "pi"))
  ? process.env.LIL_HOME
  : path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const RUNTIME = process.env.LIL_RUNTIME
  || path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"), "lil");

const version = () => JSON.parse(fs.readFileSync(path.join(HOME, "package.json"), "utf8")).version;

function help() {
  const k = (s) => `${PAL.AMBER}${s}${PAL.RESET}`;
  const d = (s) => `${PAL.DIM}${s}${PAL.RESET}`;
  return [
    `${PAL.GREEN}${PAL.BOLD}lil${PAL.RESET} ${d(`— Lil Buddy ${version()}, your pocket sysadmin`)}`,
    "",
    `  ${k('lil how do I find what is on port 8080')}   ${d("ask (quotes optional)")}`,
    `  ${k("lil")}                                      ${d("ask without fighting shell quoting")}`,
    `  ${k("lil --demo")} ${d("[" + Object.keys(SCENARIOS).join("|") + "]")}   ${d("watch him work, no API key needed")}`,
    `  ${k("lil --doctor")}                             ${d("check this machine is set up")}`,
    `  ${k("lil --map")} ${d("[--raw]")}                        ${d("what he knows about your setup (and sends)")}`,
    `  ${k('lil --note "my NAS is nas.lan"')}           ${d("teach him something; bare --note edits the notes")}`,
    `  ${k("lil --update")}                             ${d("update now (it also checks by itself once a day)")}`,
    `  ${k("lil --version")}  ${k("lil --help")}`,
    "",
    `  ${d("While he works:")}   ${k("Esc")} ${d("stand down ·")} ${k("any key")} ${d("poke him")}`,
    `  ${d("Scratchpad:")}       ${k("⏎")} ${d("dismiss ·")} ${k("^R")} ${d("run ·")} ${k("^Y")} ${d("copy ·")} ${k("^E")} ${d("edit ·")} ${d("type to reply")}`,
    "",
    `  ${d("Tuning (env):")} LIL_MOTION=full|compact|off  LIL_RAMP=classic  LIL_PARA_GAP=1`,
    `                LIL_NERD_FONT=0|1  LIL_TIMEOUT_SECS=120  LIL_HEAVY_SECS=25  LIL_AUTO_UPDATE=0  NO_COLOR=1`,
    `                LIL_MAP=0  LIL_MAP_SKIP=ssh,aliases,here,…`,
  ].join("\n");
}

async function main(argv) {
  // Piped or redirected: plain text, unless colour is forced.
  if (!process.stdout.isTTY && !process.env.FORCE_COLOR && !process.env.CLICOLOR_FORCE) setCaps({ color: false });
  const [first, ...rest] = argv;
  if (first === "--help" || first === "-h") { console.log(help()); return 0; }
  if (first === "--version" || first === "-V") { console.log(`lil ${version()}`); return 0; }
  if (first === "--doctor") {
    const { doctor } = await import("./doctor.mjs");
    return doctor({ home: HOME, runtime: RUNTIME });
  }
  if (first === "--map") {
    const { localMap } = await import("./map/index.mjs");
    const { mapScreen } = await import("./map/view.mjs");
    const { readShellContext } = await import("./map/shellctx.mjs");
    const { terminalName, cachedNerd } = await import("./platform.mjs");
    fs.mkdirSync(RUNTIME, { recursive: true });
    const map = await localMap({
      runtime: RUNTIME, shell: process.env.LIL_SHELL || "", term: terminalName(),
      shellCtx: readShellContext(process.env.LIL_HANDOFF, fs),
    });
    if (rest[0] === "--raw") process.stdout.write(map.prompt);
    else console.log(mapScreen(map, { cols: process.stdout.columns || 100, nerd: cachedNerd(RUNTIME) ?? true, runtime: RUNTIME }));
    return 0;
  }
  if (first === "--note" || first === "--notes") {
    const { notesFile, readNotes } = await import("./map/index.mjs");
    const file = notesFile();
    const text = rest.join(" ").trim();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (text) {
      const prev = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
      fs.appendFileSync(file, `${prev && !prev.endsWith("\n") ? "\n" : ""}- ${text.replace(/\s*\n\s*/g, " ")}\n`);
      console.log(`${PAL.GREEN} ☑ noted — he'll know that from now on.${PAL.RESET}${PAL.GRAY}  (${file})${PAL.RESET}`);
      return 0;
    }
    const editor = process.env.VISUAL || process.env.EDITOR;
    if (editor && process.stdout.isTTY && process.stdin.isTTY) {
      if (!fs.existsSync(file)) fs.writeFileSync(file, "# Things Lil Buddy should know about this setup. One fact per line.\n");
      const { spawnSync } = await import("node:child_process");
      return spawnSync("/bin/sh", ["-c", `${editor} "$1"`, "sh", file], { stdio: "inherit" }).status ?? 1;
    }
    const notes = readNotes();
    console.log(notes ? `${notes}\n${PAL.GRAY}(${file})${PAL.RESET}` : `${PAL.GRAY}No notes yet. Teach him: lil --note "the NAS is nas.lan"  (${file})${PAL.RESET}`);
    return 0;
  }
  if (first === "--update") {
    const { update } = await import("./update.mjs");
    const res = update(HOME);
    const good = res.status === "updated" || res.status === "current";
    console.log(`${good ? PAL.GREEN + " ✓" : PAL.AMBER + " ⚠"} ${res.status}: ${res.detail}${res.subject ? ` — ${res.subject}` : ""}${PAL.RESET}`);
    return good ? 0 : 1;
  }
  let demo = null;
  let words = argv;
  if (first === "--demo") {
    demo = rest[0] || "port";
    if (!SCENARIOS[demo]) {
      console.log(`Demos: ${Object.entries(SCENARIOS).map(([n, s]) => `\n  ${n.padEnd(8)} ${s.about}`).join("")}`);
      return demo === "list" ? 0 : 1;
    }
    words = [SCENARIOS[demo].question];
  } else if (first === "--") {
    words = rest;
  }
  const app = new App({ home: HOME, runtime: RUNTIME, demo });
  return app.run(words.join(" ").trim());
}

// `lil … | head` closes the pipe early; that is not an error worth a stack trace.
process.stdout.on("error", (err) => { if (err.code === "EPIPE") process.exit(0); else throw err; });

main(process.argv.slice(2)).then(
  (rc) => { process.exitCode = rc; },
  (err) => {
    process.stdout.write("\x1b[?25h");
    console.error(`${PAL.AMBER} ⚠ lil tripped over its own feet: ${err?.stack || err}${PAL.RESET}`);
    process.exitCode = 70;
  },
);
