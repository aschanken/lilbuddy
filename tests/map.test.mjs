// map.test.mjs — the local map: what it finds, what it says, what it never says.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { localMap, renderPrompt } from "../src/map/index.mjs";
import { Survey, expandPath, expandGlob, includeTargets, chezmoiTargetName, stale } from "../src/map/survey.mjs";
import { parseShellContext, shadowing, redact, unquote } from "../src/map/shellctx.mjs";
import { project, here } from "../src/map/here.mjs";
import { mapScreen } from "../src/map/view.mjs";
import { setCaps } from "../src/ui/ansi.mjs";

const here_ = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(path.dirname(here_), "src", "cli.mjs");
const has = (cmd) => spawnSync("sh", ["-c", `command -v ${cmd}`]).status === 0;

// Build a home from { "relative/path": "content" | { link: "target" } | { dir: true } }.
function home(tree) {
  const h = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lil-map-")));
  for (const [rel, v] of Object.entries(tree)) {
    const p = path.join(h, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    if (typeof v === "object" && v.link) fs.symlinkSync(v.link, p);
    else if (typeof v === "object" && v.dir) fs.mkdirSync(p, { recursive: true });
    else fs.writeFileSync(p, v);
  }
  return h;
}

const env0 = (h, extra = {}) => ({ PATH: process.env.PATH, HOME: h, SHELL: "/bin/zsh", ...extra });
async function map(h, opts = {}) {
  const runtime = path.join(h, ".cache", "lil");
  fs.mkdirSync(runtime, { recursive: true });
  return localMap({ runtime, env: env0(h, opts.env), shell: opts.shell || "zsh", term: opts.term || "", cwd: opts.cwd || h, shellCtx: opts.shellCtx || null });
}

// A stow-managed setup with ZDOTDIR, both tmux files, and a sourcing loop.
const STOW = {
  "dotfiles/.git": { dir: true },
  ".zshenv": 'export ZDOTDIR="$HOME/.config/zsh"\n',
  "dotfiles/zsh/.config/zsh/.zshrc": [
    'source "$ZDOTDIR/aliases.zsh"',
    "for f in $ZDOTDIR/conf.d/*.zsh(N); do source \"$f\"; done",
    'eval "$(starship init zsh)"',
    'eval "$(/opt/homebrew/bin/brew shellenv)"',
    "source <(fzf --zsh)",
  ].join("\n"),
  ".config/zsh/.zshrc": { link: "../../dotfiles/zsh/.config/zsh/.zshrc" },
  ".config/zsh/aliases.zsh": "alias ll='eza -l'\nalias gs='git status'\n",
  ".config/zsh/conf.d/path.zsh": 'export PATH="$HOME/bin:$PATH"\n',
  ".tmux.conf": "set -g mouse on\n",
  "dotfiles/tmux/.config/tmux/tmux.conf": "set -g prefix C-a\nsource-file -q ~/.config/tmux/theme.conf\nset -g @plugin 'tmux-plugins/tmux-resurrect'\n",
  ".config/tmux/tmux.conf": { link: "../../dotfiles/tmux/.config/tmux/tmux.conf" },
  ".config/tmux/theme.conf": "set -g status-style bg=black\n",
};

test("stow + ZDOTDIR: the real files, who manages them, and where the boss keeps what", async () => {
  const h = home(STOW);
  const m = await map(h);
  const p = m.prompt;
  assert.match(p, /dotfiles: ~\/dotfiles \(git\) — GNU stow \(packages: tmux zsh\)/);
  assert.match(p, /shell: zsh — ZDOTDIR ~\/.config\/zsh/);
  assert.match(p, /~\/.config\/zsh\/.zshrc → edit ~\/dotfiles\/zsh\/.config\/zsh\/.zshrc \(stow pkg zsh\)/);
  assert.match(p, /sources: ~\/.config\/zsh\/aliases.zsh, ~\/.config\/zsh\/conf.d\/path.zsh/);   // the for-loop was followed
  assert.match(p, /aliases → ~\/.config\/zsh\/aliases.zsh \(2\)/);
  assert.match(p, /PATH edits → ~\/.config\/zsh\/conf.d\/path.zsh \(1\)/);
  assert.match(p, /active hooks: brew fzf starship/);
  // tmux loads BOTH files; the edit goes to the stow source; includes followed.
  assert.match(p, /tmux: ~\/.tmux.conf, ~\/.config\/tmux\/tmux.conf \(ALL of these load/);
  assert.match(p, /→ edit ~\/dotfiles\/tmux\/.config\/tmux\/tmux.conf \(stow pkg tmux\)/);
  assert.match(p, /includes: ~\/.config\/tmux\/theme.conf/);
  assert.match(p, /plugins \(tpm, not installed\): tmux-resurrect/);
  assert.match(p, /apply: tmux source-file ~\/.tmux.conf ~\/.config\/tmux\/tmux.conf/);
});

test("no absolute home path ever reaches the prompt or the detail file", async () => {
  const h = home({ ...STOW, ".config/nvim/init.lua": "", ".config/nvim/lua/plugins/x.lua": "", "src/app/.git/HEAD": "ref: refs/heads/main\n" });
  const m = await map(h, { cwd: path.join(h, "src/app"), env: { EDITOR: "nvim" } });
  assert.ok(!m.prompt.includes(h), m.prompt);
  assert.ok(!m.full.includes(h));
});

test("chezmoi: an edit goes to the source file, templates flagged", async () => {
  const h = home({
    ".local/share/chezmoi/dot_config/tmux/tmux.conf.tmpl": "set -g prefix C-a\n",
    ".local/share/chezmoi/private_dot_ssh/private_config": "Host nas\n",
    ".config/tmux/tmux.conf": "set -g prefix C-a\n",
  });
  assert.equal(chezmoiTargetName("private_dot_ssh"), ".ssh");
  assert.equal(chezmoiTargetName("executable_dot_local.tmpl"), ".local");
  const m = await map(h, { env: { TMUX: "" } });
  const tmux = m.data.targets.find((t) => t.id === "tmux");
  if (tmux) {
    assert.equal(tmux.files[0].prov.via, "chezmoi");
    assert.match(m.prompt, /→ edit ~\/.local\/share\/chezmoi\/dot_config\/tmux\/tmux.conf.tmpl \(template — then: chezmoi apply\)/);
  }
  assert.match(m.prompt, /chezmoi — source ~\/.local\/share\/chezmoi: edit the source/);
});

test("nix: a store symlink is read-only — the map points at the nix config", async () => {
  const h = home({ ".config/home-manager/home.nix": "{ }\n", ".tmux.conf": { link: "/nix/store/abc-home-manager-files/.tmux.conf" } });
  const m = await map(h);
  assert.match(m.prompt, /home-manager — config ~\/.config\/home-manager\/home.nix; apply: home-manager switch/);
  const tmux = m.data.targets.find((t) => t.id === "tmux");
  if (tmux) assert.equal(tmux.files.length, 0);   // dangling into a store that isn't here: not a loaded file
});

test("bash: a login file that skips ~/.bashrc is called out", async () => {
  const h = home({ ".bash_profile": "export PATH=$HOME/bin:$PATH\n", ".bashrc": "alias ll='ls -l'\n" });
  const m = await map(h, { shell: "bash" });
  assert.match(m.prompt, /⚠ ~\/.bash_profile does not source ~\/.bashrc/);
  const ok = home({ ".bash_profile": "[ -f ~/.bashrc ] && . ~/.bashrc\n", ".bashrc": "alias ll='ls -l'\n" });
  assert.doesNotMatch((await map(ok, { shell: "bash" })).prompt, /does not source/);
});

test("fish: conf.d before config.fish, function files, fisher", async () => {
  const h = home({
    ".config/fish/config.fish": "starship init fish | source\nfish_add_path ~/bin\n",
    ".config/fish/conf.d/abbr.fish": "abbr -a gco git checkout\n",
    ".config/fish/functions/mkcd.fish": "function mkcd\nend\n",
    ".config/fish/fish_plugins": "jorgebucaran/fisher\n",
  });
  const m = await map(h, { shell: "fish" });
  assert.match(m.prompt, /startup: ~\/.config\/fish\/conf.d\/abbr.fish \(conf.d \(before config.fish\)\) → ~\/.config\/fish\/config.fish/);
  assert.match(m.prompt, /functions → ~\/.config\/fish\/functions\/<name>.fish \(1\)/);
  assert.match(m.prompt, /active hooks: starship/);
  assert.match(m.prompt, /fisher — plugin list/);
});

test("git: parsed directly — includeIf, which file --global writes, no personal identity", async () => {
  if (!has("git")) return;
  const h = home({
    ".config/git/config": '[user]\n\temail = me@example.com\n[core]\n\tpager = delta\n[alias]\n\tlg = log --graph\n[includeIf "gitdir:~/work/"]\n\tpath = work.inc\n',
    ".config/git/work.inc": "[user]\n\temail = me@work.example\n",
  });
  const m = await map(h);
  assert.match(m.prompt, /git: ~\/.config\/git\/config · git config --global writes ~\/.config\/git\/config/);
  assert.match(m.prompt, /includeIf gitdir:~\/work\/ → ~\/.config\/git\/work.inc/);
  assert.match(m.prompt, /core.pager delta/);
  assert.match(m.prompt, /git aliases: lg/);
  assert.ok(!m.prompt.includes("example.com") && !m.full.includes("example"));
  // With a ~/.gitconfig present, that's where --global writes.
  fs.writeFileSync(path.join(h, ".gitconfig"), "[core]\n");
  assert.match((await map(h)).prompt, /git config --global writes ~\/.gitconfig/);
});

test("cache: reused until a witnessed path changes — including one that didn't exist", async () => {
  const h = home(STOW);
  const a = await map(h);
  assert.equal(a.fresh, true);
  const b = await map(h);
  assert.equal(b.fresh, false);
  // Creating a candidate that was checked and absent invalidates.
  fs.mkdirSync(path.join(h, ".config/wezterm"), { recursive: true });
  fs.writeFileSync(path.join(h, ".config/wezterm/wezterm.lua"), "return {}\n");
  const c = await map(h, { term: "WezTerm" });
  assert.equal(c.fresh, true);
  assert.match(c.prompt, /WezTerm \[in use\]: ~\/.config\/wezterm\/wezterm.lua · apply: reloads automatically on save/);
  // Re-pointing a symlink invalidates too.
  const d = await map(h, { term: "WezTerm" });
  assert.equal(d.fresh, false);
  fs.writeFileSync(path.join(h, "dotfiles/tmux/.config/tmux/other.conf"), "");
  fs.rmSync(path.join(h, ".config/tmux/tmux.conf"));
  fs.symlinkSync("../../dotfiles/tmux/.config/tmux/other.conf", path.join(h, ".config/tmux/tmux.conf"));
  assert.equal(stale(d.data.witness), true);
});

test("an in-use tool with no config says where to create one", async () => {
  const h = home({});
  const m = await map(h, { term: "ghostty" });
  assert.match(m.prompt, /Ghostty \[in use\]: no config yet — create ~\/.config\/ghostty\/config/);
});

test("LIL_MAP=0 sends only the boss's notes; LIL_MAP_SKIP drops sections", async () => {
  const h = home({ ...STOW, ".config/lil/notes.md": "- the NAS is nas.lan\n" });
  const off = await map(h, { env: { LIL_MAP: "0" } });
  assert.doesNotMatch(off.prompt, /LOCAL MAP|tmux/);
  assert.match(off.prompt, /THE BOSS'S NOTES[^\n]*\n- the NAS is nas.lan/);
  const skip = await map(h, { env: { LIL_MAP_SKIP: "tmux,here" } });
  assert.doesNotMatch(skip.prompt, /^tmux:|## HERE/m);
  assert.match(skip.prompt, /shell: zsh/);
});

// --- parsers -----------------------------------------------------------------

test("include syntax per family", () => {
  assert.deepEqual(includeTargets("source-file -q ~/a.conf\n# source-file ~/no\nsource '~/b.conf'\n", "tmux"), ["~/a.conf", "~/b.conf"]);
  assert.deepEqual(includeTargets("Include config.d/* ~/.ssh/work\n", "ssh"), ["~/.ssh/config.d/*", "~/.ssh/work"]);
  assert.deepEqual(includeTargets("include theme.conf\nglobinclude kitty.d/*.conf\n", "kitty"), ["theme.conf", "kitty.d/*.conf"]);
  assert.deepEqual(includeTargets('config-file = ?"themes/dark"\n', "ghostty"), ["themes/dark"]);
  assert.deepEqual(includeTargets('import = [\n  "~/.config/alacritty/theme.toml",\n]\n', "alacritty"), ["~/.config/alacritty/theme.toml"]);
  assert.deepEqual(includeTargets('[ -f ~/.fzf.zsh ] && source ~/.fzf.zsh\n. "$HOME/.cargo/env"\nsource <(kubectl completion zsh)\n', "sh"), ["~/.fzf.zsh", "$HOME/.cargo/env"]);
});

test("path expansion: ~, $HOME, ${VAR:-default}, unknowns are unknowable", () => {
  const o = { home: "/h", vars: { ZDOTDIR: "/h/.config/zsh" }, base: "/h/.config/tmux" };
  assert.equal(expandPath("~/x", o), "/h/x");
  assert.equal(expandPath('"$HOME/x"', o), "/h/x");
  assert.equal(expandPath("${XDG_CONFIG_HOME:-$HOME/.config}/zsh/a.zsh", o), "/h/.config/zsh/a.zsh");
  assert.equal(expandPath("$ZDOTDIR/a.zsh", o), "/h/.config/zsh/a.zsh");
  assert.equal(expandPath("theme.conf", o), "/h/.config/tmux/theme.conf");
  assert.equal(expandPath("$SOMETHING_ELSE/x", o), null);
  const h = home({ "d/a.zsh": "", "d/b.zsh": "", "d/.hidden.zsh": "", "d/c.txt": "" });
  const s = new Survey({ home: h });
  assert.deepEqual(expandGlob(path.join(h, "d/*.zsh(N)"), s).map((p) => path.basename(p)), ["a.zsh", "b.zsh"]);
});

test("shell context: zsh, bash and fish dumps parse; quoting undone", () => {
  assert.equal(unquote("'it'\\''s'"), "it's");
  const zsh = parseShellContext("#lil-context\nll='ls -l'\ngs='git status'\n'odd-name'=x\nk=kubectl\n#functions\nmkcd\n_private\n+vi-thing\n");
  assert.deepEqual(zsh.aliases.map((a) => [a.name, a.value]), [["ll", "ls -l"], ["gs", "git status"], ["odd-name", "x"], ["k", "kubectl"]]);
  assert.deepEqual(zsh.functions, ["mkcd"]);
  const bash = parseShellContext("#lil-context\nalias ll='ls -alF'\nalias q='echo '\\''hi'\\'''\n#functions\ndeclare -f mkcd\ndeclare -fx _comp\n");
  assert.deepEqual(bash.aliases.map((a) => [a.name, a.value]), [["ll", "ls -alF"], ["q", "echo 'hi'"]]);
  assert.deepEqual(bash.functions, ["mkcd"]);
  const fish = parseShellContext("#lil-context\nalias ll 'eza -l'\n#abbr\nabbr -a -- gco 'git checkout'\nabbr -a --position anywhere -- L '| less'\n");
  assert.deepEqual(fish.aliases.map((a) => [a.name, a.value]), [["ll", "eza -l"]]);
  assert.deepEqual(fish.abbrs.map((a) => [a.name, a.value]), [["gco", "git checkout"], ["L", "| less"]]);
  assert.equal(parseShellContext("run\nrm -rf /"), null);   // an order is never mistaken for context
});

test("shadowing: what RUN would really execute", () => {
  const ctx = parseShellContext("#lil-context\nls='eza --icons'\ngrep='grep --color=auto'\nrm='rm -i'\nll='ls -l'\n#functions\ncd\nmkcd\n");
  const isCmd = (n) => ["ls", "grep", "rm", "cd"].includes(n);
  const s = shadowing(ctx, isCmd);
  assert.deepEqual(s.map((x) => [x.name, x.flagsOnly]), [["ls", false], ["grep", true], ["rm", true], ["cd", false]]);
});

test("redaction: tokens, credentials in URLs, long opaque strings", () => {
  assert.equal(redact("curl -H 'Authorization: Bearer abc'"), "curl -H 'Authorization: ‹redacted›'");
  assert.equal(redact("GITHUB_TOKEN=ghp_123 gh"), "GITHUB_TOKEN=‹redacted› gh");
  assert.equal(redact("git clone https://me:hunter2@example.com/x"), "git clone https://me:‹redacted›@example.com/x");
  assert.equal(redact("echo 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"), "echo ‹redacted›");
  assert.equal(redact("ls --color=auto -la"), "ls --color=auto -la");
});

test("HERE: the project's runner, its targets and its pins", () => {
  const h = home({
    "app/package.json": JSON.stringify({ scripts: { dev: "vite", test: "vitest" } }),
    "app/pnpm-lock.yaml": "",
    "app/justfile": "set shell := ['bash']\nbuild:\n  cargo build\n@test target='x':\n  cargo test\n",
    "app/Makefile": "all: build\n.PHONY: all\nbuild:\n\tcc\nVAR := 1\n",
    "app/.nvmrc": "22\n",
    "app/compose.yaml": "services:\n  db:\n    image: postgres\n  web:\n    build: .\n",
    "app/.git/HEAD": "ref: refs/heads/feat/map\n",
  });
  const facts = project(path.join(h, "app"));
  assert.ok(facts.includes("js: pnpm — scripts: dev test"), facts);
  assert.ok(facts.includes("make — targets: all build"), facts);
  assert.ok(facts.includes("just — recipes: build test"), facts);
  assert.ok(facts.includes("pins: node 22"), facts);
  assert.ok(facts.includes("docker compose (compose.yaml) — services: db web"), facts);
  const lines = here({ cwd: path.join(h, "app"), home: h, env: { VIRTUAL_ENV: "/x/.venv" } });
  assert.equal(lines[0], "cwd: ~/app · git repo app, branch feat/map");
  assert.ok(lines.includes("python venv active: .venv"));
  assert.deepEqual(here({ cwd: h, home: h, env: {} }), ["cwd: ~ (home)"]);
});

test("--map screen shows the same lines, minus the model-only ones", async () => {
  setCaps({ color: false });
  const h = home(STOW);
  const m = await map(h);
  const screen = mapScreen(m, { cols: 200 });
  assert.match(screen, /LOCAL MAP · surveyed just now · watching \d+ paths/);
  assert.match(screen, /tmux: ~\/.tmux.conf, ~\/.config\/tmux\/tmux.conf/);
  assert.doesNotMatch(screen, /the read tool takes ~ paths/);
  assert.match(screen, /tokens ride along with every question/);
});

test("tmux: the running server's own account of what it loaded", { skip: !has("tmux") }, async () => {
  const h = home({ ".tmux.conf": "set -g prefix C-a\nset -g mode-keys vi\n" });
  const sock = path.join(h, "tmux.sock");
  const tenv = { HOME: h, PATH: process.env.PATH, TMUX: "" };
  const start = spawnSync("tmux", ["-S", sock, "-f", path.join(h, ".tmux.conf"), "new-session", "-d", "sleep 30"], { env: tenv });
  if (start.status !== 0) return;
  const saved = process.env.TMUX;
  process.env.TMUX = `${sock},1,0`;
  try {
    const m = await map(h, { env: { TMUX: process.env.TMUX } });
    assert.match(m.prompt, /tmux \[in use\]: ~\/.tmux.conf/);
    assert.match(m.prompt, /live: prefix C-a · mode-keys vi · mouse off · base-index 0/);
    assert.match(m.prompt, /confirmed by the running server/);
  } finally {
    if (saved === undefined) delete process.env.TMUX; else process.env.TMUX = saved;
    spawnSync("tmux", ["-S", sock, "kill-server"]);
  }
});

// --- through the engine ----------------------------------------------------------

function lil(args, h, extra = {}) {
  const runtime = path.join(h, ".cache", "lil");
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8", input: "", cwd: extra.cwd || h,
    env: {
      PATH: process.env.PATH, HOME: h, LIL_RUNTIME: runtime, COLUMNS: "100", LIL_NERD_FONT: "1", SHELL: "/bin/zsh",
      LIL_PI_BIN: path.join(here_, "fake-pi.mjs"), DEEPSEEK_API_KEY: "test", LIL_AUTO_UPDATE: "0", ...extra,
    },
  });
}

test("engine: the map rides in the system prompt; shell context is read, then the handoff cleared", () => {
  const h = home({ ...STOW, "app/package.json": '{"scripts":{"t":"x"}}' });
  const handoff = path.join(h, "handoff");
  fs.writeFileSync(handoff, "#lil-context\nls='eza --icons'\n#functions\nmkcd\n");
  const argsOut = path.join(h, "args.json");
  const r = lil(["where", "is", "my", "tmux", "config"], h, { LIL_SHELL: "zsh", LIL_HANDOFF: handoff, FAKE_PI_ARGS_OUT: argsOut, cwd: path.join(h, "app") });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const { argv } = JSON.parse(fs.readFileSync(argsOut, "utf8"));
  const sys = argv[argv.indexOf("--append-system-prompt") + 1];
  assert.match(sys, /^## ENVIRONMENT FINGERPRINT/);
  assert.match(sys, /## LOCAL MAP/);
  assert.match(sys, /commands that are NOT the real program here: ls → eza --icons/);
  assert.match(sys, /## HERE[^]*cwd: ~\/app[^]*js: npm — scripts: t/);
  assert.ok(sys.indexOf("## LOCAL MAP") < sys.indexOf("## SHELL STATE") && sys.indexOf("## SHELL STATE") < sys.indexOf("## HERE"));
  assert.ok(!fs.existsSync(handoff) || fs.readFileSync(handoff, "utf8") === "");
});

test("engine: this run's own detail file for local_map, gone when lil exits", () => {
  const h = home(STOW);
  const handoff = path.join(h, "handoff");
  fs.writeFileSync(handoff, "#lil-context\nls='eza --icons'\n");
  const argsOut = path.join(h, "args.json");
  const r = lil(["hi"], h, { LIL_SHELL: "zsh", LIL_HANDOFF: handoff, FAKE_PI_ARGS_OUT: argsOut });
  assert.equal(r.status, 0, r.stderr);
  const seen = JSON.parse(fs.readFileSync(argsOut, "utf8"));
  assert.match(seen.LIL_MAP_FILE, /map\.full\.\d+\.txt$/);
  assert.match(seen.mapFileText, /### aliases\nls = eza --icons/);
  assert.ok(!fs.existsSync(seen.LIL_MAP_FILE));
  // Map off: pi is told there is no detail at all.
  const off = lil(["hi"], h, { LIL_MAP: "0", FAKE_PI_ARGS_OUT: argsOut });
  assert.equal(off.status, 0);
  assert.equal(JSON.parse(fs.readFileSync(argsOut, "utf8")).mapFileText, null);
});

test("cli: --map --raw is the exact prompt text; --note appends a fact", () => {
  const h = home(STOW);
  let r = lil(["--note", "backups", "run", "at", "3am"], h);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(path.join(h, ".config/lil/notes.md"), "utf8"), "- backups run at 3am\n");
  r = lil(["--map", "--raw"], h);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, fs.readFileSync(path.join(h, ".cache/lil/map.txt"), "utf8"));
  assert.match(r.stdout, /THE BOSS'S NOTES[^\n]*\n- backups run at 3am/);
  r = lil(["--map"], h);
  assert.match(r.stdout, /LOCAL MAP/);
});

test("a broken survey never costs the answer", () => {
  const h = home({ ".zshenv": "x" });
  // HOME that cannot be read as a directory tree: the engine must still answer.
  const r = lil(["hello"], h, { XDG_CONFIG_HOME: path.join(h, ".zshenv") });
  assert.equal(r.status, 0, r.stderr + r.stdout);
});

// --- regressions from review ----------------------------------------------------

test("a FIFO at a config path is never opened (it would block forever)", () => {
  const h = home({});
  if (spawnSync("mkfifo", [path.join(h, ".tmux.conf")]).status !== 0) return;
  fs.mkdirSync(path.join(h, "app"));
  if (spawnSync("mkfifo", [path.join(h, "app", "package.json")]).status !== 0) return;
  const code = `import("${path.join(path.dirname(here_), "src/map/index.mjs")}").then(async ({ localMap }) => {
    const m = await localMap({ runtime: "${h}/.c", env: { PATH: process.env.PATH, HOME: "${h}", TMUX: "x" }, shell: "zsh", cwd: "${h}/app" });
    console.log(m.prompt.includes("tmux [in use]: no config yet") ? "ok" : m.prompt);
  })`;
  const r = spawnSync(process.execPath, ["-e", code], { encoding: "utf8", timeout: 10000, env: { PATH: process.env.PATH } });
  assert.equal(r.signal, null, "survey hung on a FIFO");
  assert.equal(r.stdout.trim(), "ok", r.stderr);
});

test("stow: a package needs a path boundary; a folded directory link still counts", async () => {
  const h = home({
    "dotfiles/.git": { dir: true },
    "dotfiles/macos.zshrc": "alias x=y\n",
    ".zshrc": { link: "dotfiles/macos.zshrc" },
    "dotfiles/nvim/.config/nvim/init.lua": "",
    ".config/nvim": { link: "../dotfiles/nvim/.config/nvim" },
  });
  const m = await map(h, { env: { EDITOR: "nvim" } });
  assert.match(m.prompt, /~\/.zshrc → edit ~\/dotfiles\/macos.zshrc \(symlink\)/);
  assert.doesNotMatch(m.prompt, /stow pkg macos/);
  const nvim = m.data.targets.find((t) => t.id === "nvim");
  assert.equal(nvim.files[0].prov.via, "stow:nvim");
});

test("HOME with a trailing slash, or a bare home path, never leaks", async () => {
  const h = home(STOW);
  const runtime = path.join(h, ".cache", "lil");
  fs.mkdirSync(runtime, { recursive: true });
  const m = await localMap({
    runtime, env: { PATH: process.env.PATH, HOME: `${h}/` }, shell: "zsh", cwd: h,
    shellCtx: { aliases: [{ name: "proj", value: `cd ${h}` }, { name: "ls", value: "eza" }], abbrs: [], functions: [] },
  });
  assert.ok(!m.prompt.includes(h) && !m.full.includes(h));
  assert.match(m.full, /^proj = cd ~$/m);
});

test("LIL_MAP_SKIP and LIL_MAP=0 govern the detail file too", async () => {
  const h = home({ ".ssh/config": "Host nas\n", ".zshrc": "alias a=b\n" });
  const ctx = parseShellContext("#lil-context\na=b\n");
  const skip = await map(h, { env: { LIL_MAP_SKIP: "ssh,aliases" }, shellCtx: ctx });
  assert.doesNotMatch(skip.full, /### ssh hosts|### aliases|nas/);
  const off = await map(h, { env: { LIL_MAP: "0" }, shellCtx: ctx });
  assert.equal(off.full, "");
  assert.ok(!fs.existsSync(path.join(h, ".cache/lil/map.full.txt")));
});

test("bare dotfiles repo: tracked files found whatever the current directory", { skip: !has("git") }, async () => {
  const h = home({ ".zshrc": "alias config='git --git-dir=$HOME/.cfg --work-tree=$HOME'\n", "code/proj/f": "" });
  const git = (...a) => spawnSync("git", a, { cwd: h, env: { ...process.env, HOME: h, GIT_CONFIG_NOSYSTEM: "1" } });
  git("init", "-q", "--bare", path.join(h, ".cfg"));
  git("--git-dir", path.join(h, ".cfg"), "--work-tree", h, "add", ".zshrc", "code/proj/f");
  const was = process.cwd();
  process.chdir(path.join(h, "code/proj"));
  try {
    const m = await map(h, { shell: "zsh" });
    assert.match(m.prompt, /bare git repo ~\/.cfg — tracks 2 files in place \(use the boss's `config` alias/);
    assert.match(m.prompt, /~\/.zshrc \(tracked in place by config\)/);
  } finally { process.chdir(was); }
});

test("compose services and Taskfile tasks stop at the next top-level key", () => {
  const h = home({
    "compose.yaml": "services:\n  web:\n    image: x\nvolumes:\n  data:\nnetworks:\n  front:\n",
    "Taskfile.yml": "version: '3'\ntasks:\n  build:\n    cmds: [x]\nvars:\n  FOO: bar\n",
  });
  const facts = project(h);
  assert.ok(facts.includes("docker compose (compose.yaml) — services: web"), facts);
  assert.ok(facts.includes("task (go-task) — tasks: build"), facts);
});

test("redaction: the formats people actually put in aliases", () => {
  const cases = {
    "mysql -u root -phunter2 db": "mysql -u root -p‹redacted› db",
    "sshpass -p hunter2 ssh nas": "sshpass -p ‹redacted› ssh nas",
    "curl -u bob:pass123 https://x": "curl -u bob:‹redacted› https://x",
    "DB_PASS=foo psql": "DB_PASS=‹redacted› psql",
    'API_TOKEN="my secret phrase" cmd': "API_TOKEN=‹redacted› cmd",
    "slack xoxb-1234-5678-abcdef": "slack ‹redacted›",
    "cd ~/code/project-2024/frontend-application-v2/src": "cd ~/code/project-2024/frontend-application-v2/src",
    "mkdir -p build": "mkdir -p build",
  };
  for (const [input, want] of Object.entries(cases)) assert.equal(redact(input), want, input);
  const t = Date.now();
  redact("a/".repeat(60000));
  assert.ok(Date.now() - t < 500, "redaction is linear");
});

test("a multi-line alias stays one alias", () => {
  const ctx = parseShellContext("#lil-context\nx='one\nb=c'\ny=z\n");
  assert.deepEqual(ctx.aliases.map((a) => a.name), ["x", "y"]);
});
