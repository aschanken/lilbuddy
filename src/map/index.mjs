// map/index.mjs — the LOCAL MAP: what Lil Buddy knows about the boss's setup.
//
// The fingerprint says what the machine IS (OS, shell version, pkg manager).
// The map says where things LIVE and how this boss does things:
//
//   static  config files as each tool resolves them, what they include, who
//           manages them (stow / chezmoi / yadm / bare repo / nix), where an
//           edit belongs, how it is applied; dotfiles, places, tools,
//           runtimes, services. Cached in $LIL_RUNTIME/map.json and rebuilt
//           the moment any file the survey looked at changes (survey.mjs).
//   live    the running tmux server, the shell's aliases and functions (from
//           the shell function), the project in cwd, the boss's notes.
//
// Rendered twice: a compact block appended to the system prompt (stable parts
// first, so the provider's prefix cache keeps hitting) and a full detail file
// the model can pull on demand with the `local_map` tool.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { Survey, stale, tilde, expandPath, includeGraph, provenance } from "./survey.mjs";
import { TARGETS, shellFiles, HOOK_RE, CONVENTIONS, zshFramework } from "./targets.mjs";
import { shadowing, redact } from "./shellctx.mjs";
import { here } from "./here.mjs";
import { which, run, osKind } from "../platform.mjs";
import { fileURLToPath } from "node:url";

export const MAP_VERSION = 1;
const MAX_AGE = 86_400_000;
const j = path.join;

// Notable CLIs, so answers use what is actually installed (rg over grep -r,
// fd over find, the boss's container runtime, their cloud CLI…).
const TOOLS = [
  "rg", "fd", "fzf", "bat", "eza", "lsd", "zoxide", "jq", "yq", "sd", "delta", "difft", "lazygit", "gh", "glab", "tig",
  "btop", "htop", "ncdu", "dust", "duf", "procs", "tldr", "xh", "http", "curl", "wget", "aria2c", "rsync", "rclone",
  "mosh", "tailscale", "docker", "podman", "colima", "orb", "nerdctl", "kubectl", "helm", "k9s", "kind", "minikube",
  "terraform", "tofu", "ansible", "aws", "gcloud", "az", "flyctl", "doctl", "just", "make", "cmake", "ninja", "task",
  "entr", "watchexec", "hyperfine", "shellcheck", "shfmt", "ffmpeg", "magick", "pandoc", "sqlite3", "psql", "mysql",
  "redis-cli", "trash", "trash-put", "op", "bw", "pass", "gpg", "age", "sops", "restic", "borg", "topgrade", "mas",
  "yazi", "ranger", "lf", "nnn", "glow", "stow", "chezmoi", "yadm", "direnv", "atuin", "starship", "pnpm", "yarn",
  "bun", "deno", "uv", "pipx", "poetry", "cargo", "go", "zig", "java", "ruby", "gcc", "clang",
];

export function notesFile(env = process.env) {
  const home = env.HOME || os.homedir();
  return j(env.XDG_CONFIG_HOME || j(home, ".config"), "lil", "notes.md");
}

function context(env, shell, term) {
  const home = path.resolve(env.HOME || os.homedir());   // no trailing slash, ever
  const xdg = env.XDG_CONFIG_HOME || j(home, ".config");
  const ed = (env.VISUAL || env.EDITOR || "").trim().split(/\s+/)[0];
  return { home, xdg, env, mac: osKind() === "mac", shell, term, editor: ed ? path.basename(ed) : "" };
}

// The environment the static survey depends on. A change re-surveys.
const ENV_KEYS = ["HOME", "PATH", "XDG_CONFIG_HOME", "SCREENRC", "BAT_CONFIG_PATH", "ATUIN_CONFIG_DIR",
  "MICRO_CONFIG_HOME", "GH_CONFIG_DIR", "K9S_CONFIG_DIR", "YAZI_CONFIG_HOME", "NPM_CONFIG_USERCONFIG", "PIP_CONFIG_FILE",
  "CONFIG_DIR", "ZDOTDIR", "SHELL", "VISUAL", "EDITOR", "KITTY_CONFIG_DIRECTORY",
  "WEZTERM_CONFIG_FILE", "STARSHIP_CONFIG", "GIT_CONFIG_GLOBAL", "KUBECONFIG", "NVIM_APPNAME", "ZSH", "ZSH_CUSTOM",
  "TMUX_PLUGIN_MANAGER_PATH", "ZELLIJ_CONFIG_FILE", "ZELLIJ_CONFIG_DIR", "POSH_THEME", "DOOMDIR", "HOMEBREW_BUNDLE_FILE",
  "MISE_GLOBAL_CONFIG_FILE", "NVM_DIR", "PYENV_ROOT", "VOLTA_HOME", "CARGO_HOME", "DOCKER_CONFIG", "INPUTRC"];
// Inside tmux / zellij or not (not which session: that would rebuild per pane).
const envKey = (c) => JSON.stringify([MAP_VERSION, c.shell, c.term, process.platform, Boolean(c.env.TMUX), Boolean(c.env.ZELLIJ),
  ...ENV_KEYS.map((k) => c.env[k] || "")]);

async function lsFiles(gitDir, home) {
  // -C home: ls-files is relative to (and limited to) the current directory.
  const out = await run("git", ["-C", home, "--git-dir", gitDir, "--work-tree", home, "ls-files"], { timeout: 2500 });
  return new Set(out.split("\n").filter(Boolean));
}

// --- dotfiles -----------------------------------------------------------------

async function detectDotfiles(c, s) {
  const { home } = c;
  const dot = { repos: new Map(), chezmoi: null, yadm: null, bare: null, nix: null };

  let cm = j(home, ".local/share/chezmoi");
  for (const f of ["chezmoi.toml", "chezmoi.yaml", "chezmoi.json"]) {
    const m = s.read(j(c.xdg, "chezmoi", f)).match(/sourceDir["']?\s*[:=]\s*["']([^"']+)["']/);
    if (m) cm = expandPath(m[1], { home }) || cm;
  }
  if (s.isDir(cm)) dot.chezmoi = { dir: cm, git: s.exists(j(cm, ".git")) };

  const yrepo = s.first([j(home, ".local/share/yadm/repo.git"), j(c.xdg, "yadm/repo.git"), j(home, ".yadm/repo.git")]);
  if (yrepo) { s.watch(j(yrepo, "index")); dot.yadm = { dir: yrepo, files: await lsFiles(yrepo, home) }; }

  for (const d of [".dotfiles", ".cfg", ".dots", ".dotfiles.git", ".cfg.git", ".myconf"].map((n) => j(home, n))) {
    if (!s.isDir(d) || !s.exists(j(d, "HEAD")) || !/bare\s*=\s*true/.test(s.read(j(d, "config")))) continue;
    s.watch(j(d, "index"));
    const rcs = [".zshrc", ".bashrc", ".config/fish/config.fish", ".bash_aliases", ".aliases"].map((f) => s.read(j(c.env.ZDOTDIR && f === ".zshrc" ? c.env.ZDOTDIR : home, f))).join("\n");
    const alias = (rcs.match(/^\s*alias\s+([\w-]+)=?\s*['"]?[^'"\n]*--git-dir[= ]/m) || [])[1] || "";
    dot.bare = { dir: d, files: await lsFiles(d, home), alias };
    break;
  }

  const hm = s.first([j(c.xdg, "home-manager/flake.nix"), j(c.xdg, "home-manager/home.nix"), j(c.xdg, "nixpkgs/home.nix")]);
  const darwin = c.mac ? s.first([j(c.xdg, "nix-darwin/flake.nix"), "/etc/nix-darwin/flake.nix"]) : "";
  const nixos = !c.mac ? s.first(["/etc/nixos/flake.nix", "/etc/nixos/configuration.nix"]) : "";
  if (hm || darwin || nixos) {
    dot.nix = {
      hm, darwin, nixos, edit: hm || darwin || nixos,
      apply: hm ? (hm.endsWith("flake.nix") ? `home-manager switch --flake ${tilde(path.dirname(hm), home)}` : "home-manager switch")
        : darwin ? `darwin-rebuild switch --flake ${tilde(path.dirname(darwin), home)}`
        : nixos.endsWith("flake.nix") ? "sudo nixos-rebuild switch --flake /etc/nixos" : "sudo nixos-rebuild switch",
    };
  }

  for (const d of ["dotfiles", ".dotfiles", "src/dotfiles", "code/dotfiles", "dev/dotfiles", "projects/dotfiles",
    "git/dotfiles", "repos/dotfiles", "Developer/dotfiles", "Projects/dotfiles", ".config"]) {
    const p = j(home, d);
    if (s.exists(j(p, ".git"))) dot.repos.set(p, { linked: 0, stow: new Set() });
  }
  return dot;
}

function attribute(p, s, dot) {
  const prov = provenance(p, s, dot);
  const root = prov.repo;
  if (root) {
    if (!dot.repos.has(root)) dot.repos.set(root, { linked: 0, stow: new Set() });
    const r = dot.repos.get(root);
    if (prov.via !== "git") r.linked++;
    if (prov.via.startsWith("stow:")) r.stow.add(prov.via.slice(5));
  }
  return prov;
}

function dotfilesSummary(c, s, dot) {
  const { home } = c;
  const out = [];
  for (const [dir, r] of dot.repos) {
    if (dir === home) continue;
    const marks = [];
    if (r.stow.size || s.exists(j(dir, ".stowrc")) || s.exists(j(dir, ".stow-local-ignore"))) {
      marks.push(`GNU stow${r.stow.size ? ` (packages: ${[...r.stow].sort().join(" ")}) — new file: put it under ${tilde(dir, home)}/<pkg>/ mirroring ~, then stow -d ${tilde(dir, home)} -t ~ <pkg>` : ""}`);
    }
    if (s.exists(j(dir, "install.conf.yaml"))) marks.push("dotbot — re-link with ./install");
    if (s.exists(j(home, ".rcrc"))) marks.push("rcm — re-link with rcup");
    if (s.exists(j(dir, "flake.nix"))) marks.push("nix flake");
    const inst = ["install.sh", "install", "setup.sh", "bootstrap.sh", "Makefile", "justfile"].find((f) => s.exists(j(dir, f)));
    if (inst && !marks.some((m) => m.startsWith("dotbot"))) marks.push(`installer ./${inst}`);
    if (s.exists(j(dir, "Brewfile"))) marks.push("has a Brewfile");
    const what = dir === j(home, ".config") ? "~/.config is itself a git repo" : `${tilde(dir, home)} (git)`;
    out.push(`${what}${marks.length ? ` — ${marks.join(" · ")}` : ""}${r.linked ? ` · ${r.linked} live config${r.linked > 1 ? "s" : ""} link here` : ""}`);
  }
  if (dot.chezmoi) out.push(`chezmoi — source ${tilde(dot.chezmoi.dir, home)}${dot.chezmoi.git ? " (git)" : ""}: edit the source (or chezmoi edit <file>), then chezmoi apply; editing ~ directly is overwritten`);
  if (dot.yadm) out.push(`yadm — tracks ${dot.yadm.files.size} files in place (yadm add / yadm commit)`);
  if (dot.bare) out.push(`bare git repo ${tilde(dot.bare.dir, home)} — tracks ${dot.bare.files.size} files in place${dot.bare.alias ? ` (use the boss's \`${dot.bare.alias}\` alias for git commands)` : ""}`);
  if (dot.nix) {
    const what = dot.nix.hm ? "home-manager" : dot.nix.darwin ? "nix-darwin" : "NixOS";
    out.push(`${what} — config ${tilde(dot.nix.edit, home)}; apply: ${dot.nix.apply}`);
  }
  return out;
}

// --- shell --------------------------------------------------------------------

function surveyShell(c, s, dot) {
  const sf = shellFiles(c.shell, c, s);
  const login = path.basename(c.env.SHELL || "");
  if (!sf) return { name: c.shell, login };
  const { home } = c;
  const files = sf.chain.filter((f) => s.isFile(f.p)).map((f) => ({ p: f.p, role: f.role, primary: Boolean(f.primary), prov: attribute(f.p, s, dot) }));
  const primary = sf.chain.find((f) => f.primary);
  const edges = [];
  for (const f of files) edges.push(...includeGraph(f.p, "sh", s, { home, vars: sf.vars }).filter((e) => !edges.some((x) => x.to === e.to)));
  const all = [...new Set([...files.map((f) => f.p), ...edges.map((e) => e.to)])];
  const included = edges.map((e) => ({ p: e.to, from: e.from, prov: attribute(e.to, s, dot) }));

  // Where does the boss keep what? Count it.
  const counts = {};
  const hooks = new Set();
  let text = "";
  for (const p of all) {
    const t = s.read(p);
    text += `\n${t}`;
    for (const line of t.split("\n")) {
      if (/^\s*#/.test(line)) continue;
      for (const [k, re] of Object.entries(CONVENTIONS)) {
        if (re.test(line)) { counts[k] ??= {}; counts[k][p] = (counts[k][p] || 0) + 1; }
      }
      const h = line.match(HOOK_RE);
      if (h && !["command", "eval", "source", "exec", "git", "npm", "cargo", "go"].includes(h[1])) hooks.add(h[1]);
    }
  }
  const conventions = {};
  for (const [k, per] of Object.entries(counts)) {
    conventions[k] = Object.entries(per).sort((a, b) => b[1] - a[1]).map(([p, n]) => ({ p, n }));
  }

  const notes = [];
  if (c.shell === "bash") {
    const loginFile = files.find((f) => f.role.startsWith("login"));
    const rc = j(home, ".bashrc");
    if (loginFile && s.isFile(rc) && !edges.some((e) => e.from === loginFile.p && e.to === rc)) {
      notes.push(`${tilde(loginFile.p, home)} does not source ~/.bashrc — login shells${c.mac ? " (every new macOS terminal tab)" : ""} skip it`);
    }
  }
  const frameworks = c.shell === "zsh" ? zshFramework(text, c, s) : [];
  let fishFunctions = [];
  if (c.shell === "fish") {
    fishFunctions = s.list(j(sf.fishDir, "functions")).filter((f) => f.endsWith(".fish")).map((f) => f.slice(0, -5));
    if (s.isFile(j(sf.fishDir, "fish_plugins"))) {
      const plugins = s.read(j(sf.fishDir, "fish_plugins")).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
      frameworks.push(`fisher — plugin list ${tilde(j(sf.fishDir, "fish_plugins"), home)} (${plugins.length}); fisher update after editing`);
    }
  }
  return {
    name: c.shell, login, zdot: sf.zdot && sf.zdot !== home ? sf.zdot : "",
    files, included, conventions, hooks: [...hooks].sort(), frameworks, notes, reload: sf.reload,
    missing: s.isFile(primary.p) ? "" : primary.p, fishDir: sf.fishDir || "", fishFunctions,
  };
}

// --- config targets ---------------------------------------------------------------

function preferredCreate(cands, c) {
  return cands.find((p) => p.startsWith(c.xdg + "/")) || cands[0] || "";
}

function surveyTargets(c, s, dot) {
  const out = [];
  for (const t of TARGETS) {
    if (t.mac && !c.mac) continue;
    if (t.id === "git") continue;            // surveyGit asks git's own rules
    const cands = [...new Set((t.paths(c) || []).filter(Boolean))];
    const existing = cands.filter((p) => s.isFile(p));
    const loaded = t.loads === "first" ? existing.slice(0, 1) : existing;
    const inUse = Boolean((t.term && t.term.test(c.term)) || (t.editor && c.editor && t.editor.test(c.editor)) || (t.always && t.always(c)));
    const installed = !t.bin || t.group === "terminal" || t.id === "vscode" || Boolean(which(t.bin));
    if (!(inUse || (loaded.length && installed))) continue;
    const includes = [];
    if (t.inc) {
      for (const f of loaded) {
        for (const e of includeGraph(f, t.inc, s, { home: c.home, vars: { XDG_CONFIG_HOME: c.xdg } })) {
          if (!includes.some((i) => i.p === e.to)) includes.push({ p: e.to, prov: attribute(e.to, s, dot) });
        }
      }
    }
    const create = loaded.length ? "" : preferredCreate(cands, c);
    const all = [...loaded, ...includes.map((i) => i.p)];
    let facts = [];
    try { if (t.facts) facts = t.facts(c, s, all.length ? all : [create]) || []; } catch { /* a fact is never worth a crash */ }
    out.push({
      id: t.id, group: t.group, label: t.label, inUse, loads: t.loads,
      files: loaded.map((p) => ({ p, prov: attribute(p, s, dot) })), includes, create, checked: cands,
      reload: t.reload ? t.reload(loaded.length ? loaded.map((p) => tilde(p, c.home)) : [tilde(create, c.home)], c) : "",
      facts,
      ...(t.id === "ssh" ? { hosts: sshHostsFrom(all, s) } : {}),
    });
  }
  return out;
}

// git config, parsed directly: deterministic, witnessed, no subprocess.
function parseGitConfig(text) {
  const out = [];
  let sec = "";
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^\s+/, "");
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const h = line.match(/^\[\s*([\w.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\]/);
    if (h) { sec = h[2] !== undefined ? `${h[1].toLowerCase()}.${h[2]}` : h[1].toLowerCase(); continue; }
    const kv = line.match(/^([\w-]+)\s*(?:=\s*(.*))?$/);
    if (!kv || !sec) continue;
    let v = (kv[2] ?? "true").replace(/\s+[#;].*$/, "").trim();
    v = v.replace(/^"(.*)"$/, "$1");
    out.push({ key: `${sec}.${kv[1].toLowerCase()}`, value: v });
  }
  return out;
}

function surveyGit(c, s, dot) {
  if (!which("git")) return null;
  const { home } = c;
  const xdgGit = j(c.env.XDG_CONFIG_HOME || j(home, ".config"), "git");
  const global = c.env.GIT_CONFIG_GLOBAL ? [c.env.GIT_CONFIG_GLOBAL] : [j(xdgGit, "config"), j(home, ".gitconfig")];
  const files = [];
  const includeIf = [];
  const entries = [];
  const visit = (p, depth) => {
    if (!s.isFile(p) || files.some((f) => f.p === p) || depth > 3) return;
    files.push({ p, prov: attribute(p, s, dot) });
    for (const e of parseGitConfig(s.read(p))) {
      const inc = e.key.match(/^include(?:if\.(.+))?\.path$/i);
      if (inc) {
        const target = expandPath(e.value, { home, base: path.dirname(p) });
        if (!target) continue;
        if (inc[1]) includeIf.push({ cond: inc[1], p: target, exists: s.isFile(target) });
        else visit(target, depth + 1);
        continue;
      }
      entries.push({ ...e, file: p });
    }
  };
  for (const p of global) visit(p, 0);
  for (const i of includeIf) if (i.exists && !files.some((f) => f.p === i.p)) files.push({ p: i.p, prov: attribute(i.p, s, dot), cond: i.cond });

  const get = (k) => [...entries].reverse().find((e) => e.key === k)?.value || "";
  const interesting = ["core.editor", "core.pager", "core.hookspath", "init.defaultbranch", "pull.rebase", "push.autosetupremote",
    "merge.conflictstyle", "diff.tool", "merge.tool", "commit.gpgsign", "gpg.format", "credential.helper", "rerere.enabled", "fetch.prune"];
  const settings = interesting.map((k) => [k, get(k)]).filter(([, v]) => v);
  const excludes = expandPath(get("core.excludesfile") || "", { home, base: home }) || j(xdgGit, "ignore");
  // `git config --global` writes to ~/.gitconfig when it exists, else to the XDG file.
  const writes = c.env.GIT_CONFIG_GLOBAL || (s.isFile(j(home, ".gitconfig")) || !s.isFile(j(xdgGit, "config")) ? j(home, ".gitconfig") : j(xdgGit, "config"));
  const aliases = entries.filter((e) => e.key.startsWith("alias.")).map((e) => ({ name: e.key.slice(6), value: e.value }));
  return { files, includeIf, settings, excludes, excludesExists: s.isFile(excludes), writes, aliases };
}

function surveyKube(c, s) {
  if (!which("kubectl")) return null;
  const files = (c.env.KUBECONFIG ? c.env.KUBECONFIG.split(":") : [j(c.home, ".kube/config")]).filter(Boolean);
  for (const f of files) {
    const t = s.read(f);
    const ctx = (t.match(/^current-context:\s*["']?([^"'\n]*)["']?\s*$/m) || [])[1];
    if (ctx !== undefined) return { file: f, context: ctx, contexts: (t.match(/^- context:/gm) || []).length };
  }
  return null;
}

// --- places, tools, runtimes, packages, services ------------------------------------

function countRepos(dir, depth) {
  let n = 0;
  let budget = 600;
  const walk = (d, left) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith(".") || --budget < 0) continue;
      const p = j(d, e.name);
      if (fs.existsSync(j(p, ".git"))) n++;
      else if (left > 1) walk(p, left - 1);
    }
  };
  walk(dir, depth);
  return n;
}

function surveyPlaces(c, s) {
  const { home } = c;
  const out = [];
  const ud = s.read(j(c.xdg, "user-dirs.dirs"));
  const xdgDirs = {};
  for (const m of ud.matchAll(/^XDG_(\w+)_DIR="([^"]+)"/gm)) xdgDirs[m[1]] = m[2].replace("$HOME", home);
  const std = { DOWNLOAD: "Downloads", DOCUMENTS: "Documents", DESKTOP: "Desktop", PICTURES: "Pictures", VIDEOS: "Videos", MUSIC: "Music" };
  for (const [k, def] of Object.entries(std)) {
    const p = xdgDirs[k] || j(home, def);
    const moved = xdgDirs[k] && xdgDirs[k] !== j(home, def);
    if ((k === "DOWNLOAD" || k === "DOCUMENTS" || moved) && s.isDir(p)) out.push(`${def.toLowerCase()} ${tilde(p, home)}${moved ? " (relocated)" : ""}`);
  }
  for (const d of ["code", "Code", "src", "dev", "projects", "Projects", "work", "Developer", "repos", "git", "workspace", "source", "github"]) {
    const p = j(home, d);
    if (!s.isDir(p)) continue;
    const n = countRepos(p, 2);
    if (n) out.push(`code ${tilde(p, home)} (${n} git repos)`);
  }
  const ghq = s.isDir(j(home, "ghq")) ? j(home, "ghq") : "";
  if (ghq) out.push(`code ${tilde(ghq, home)} (ghq layout: host/owner/repo)`);
  const bins = [j(home, ".local/bin"), j(home, "bin"), j(home, ".bin")].filter((p) => s.isDir(p));
  if (bins.length) out.push(`personal scripts ${bins.map((b) => tilde(b, home)).join(", ")}`);

  // Cloud drives — by provider; account names never leave the machine.
  if (c.mac) {
    const icloud = j(home, "Library/Mobile Documents/com~apple~CloudDocs");
    if (s.isDir(icloud)) out.push(`iCloud Drive ${tilde(icloud, home)}`);
    const providers = new Set(s.list(j(home, "Library/CloudStorage")).map((n) => n.split("-")[0]));
    for (const p of providers) out.push(`${p} ~/Library/CloudStorage/${p}-*`);
  }
  for (const d of ["Dropbox", "Nextcloud", "OneDrive", "pCloudDrive", "Google Drive", "Sync"]) {
    if (s.isDir(j(home, d))) out.push(`${d} ~/${d}`);
  }
  // Obsidian vaults: a directory holding .obsidian/.
  const vaultRoots = [home, j(home, "Documents"), j(home, "notes"), j(home, "Notes"), j(home, "Obsidian"), j(home, "vaults"),
    j(home, "Library/Mobile Documents/iCloud~md~obsidian/Documents")];
  const vaults = [];
  for (const r of vaultRoots) {
    if (fs.existsSync(j(r, ".obsidian")) && r !== home) vaults.push(r);
    let kids = [];
    try { kids = fs.readdirSync(r, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".")).slice(0, 80); } catch { continue; }
    for (const k of kids) if (fs.existsSync(j(r, k.name, ".obsidian"))) vaults.push(j(r, k.name));
  }
  if (vaults.length) out.push(`obsidian vault${vaults.length > 1 ? "s" : ""} ${[...new Set(vaults)].slice(0, 4).map((v) => tilde(v, home)).join(", ")}`);
  return out;
}

function surveyTools() {
  return TOOLS.filter((t) => which(t));
}

function surveyRuntimes(c, s) {
  const { home } = c;
  const out = [];
  const t = (p) => tilde(p, home);
  if (which("mise")) out.push(`mise (global ${t(s.first([c.env.MISE_GLOBAL_CONFIG_FILE, j(c.xdg, "mise/config.toml")]) || j(c.xdg, "mise/config.toml"))})`);
  if (which("asdf") || s.isDir(j(home, ".asdf"))) out.push(`asdf (${t(j(home, ".tool-versions"))})`);
  const nvm = c.env.NVM_DIR || j(home, ".nvm");
  if (s.isDir(nvm)) out.push(`nvm (${t(nvm)}; a shell function, not a binary)`);
  if (which("fnm")) out.push("fnm");
  if (which("volta") || s.isDir(c.env.VOLTA_HOME || j(home, ".volta"))) out.push("volta");
  if (which("pyenv") || s.isDir(c.env.PYENV_ROOT || j(home, ".pyenv"))) out.push("pyenv");
  if (which("rbenv")) out.push("rbenv");
  if (which("nodenv")) out.push("nodenv");
  if (which("rustup")) out.push("rustup");
  if (which("uv")) out.push("uv");
  if (s.isDir(j(home, ".sdkman"))) out.push("sdkman");
  const conda = ["miniconda3", "anaconda3", "miniforge3", "mambaforge"].map((d) => j(home, d)).find((d) => s.isDir(d));
  if (which("conda") || conda) out.push(`conda${conda ? ` (${t(conda)})` : ""}`);
  if (s.isDir(j(home, ".ghcup"))) out.push("ghcup");
  return out;
}

function surveyPackages(c, s, dot) {
  const { home } = c;
  const out = [];
  const brew = which("brew");
  if (brew) {
    let prefix = path.dirname(path.dirname(brew));
    try { prefix = path.dirname(path.dirname(fs.realpathSync(brew))); } catch { /* keep */ }
    if (prefix.endsWith("/Homebrew")) prefix = path.dirname(prefix);
    const arch = prefix === "/opt/homebrew" ? " (Apple Silicon)" : prefix === "/usr/local" && c.mac ? " (Intel / Rosetta)" : "";
    const repoBrewfiles = [...dot.repos.keys()].map((r) => j(r, "Brewfile"));
    const bf = s.first([c.env.HOMEBREW_BUNDLE_FILE, j(home, "Brewfile"), j(home, ".Brewfile"), j(c.xdg, "homebrew/Brewfile"), ...repoBrewfiles]);
    out.push(`brew prefix ${prefix}${arch}${bf ? ` · Brewfile ${tilde(bf, home)} (brew bundle --file ${tilde(bf, home)})` : ""}`);
  }
  return out;
}

function surveyServices(c, s) {
  if (c.mac) {
    const agents = s.list(j(c.home, "Library/LaunchAgents")).filter((f) => f.endsWith(".plist")).map((f) => f.slice(0, -6));
    return agents.length ? { kind: "LaunchAgents (~/Library/LaunchAgents)", names: agents } : null;
  }
  const units = s.list(j(c.xdg, "systemd/user")).filter((f) => /\.(service|timer|socket|path|target)$/.test(f));
  return units.length ? { kind: `systemd --user (${tilde(j(c.xdg, "systemd/user"), c.home)})`, names: units } : null;
}

// --- build + cache -------------------------------------------------------------------

export async function surveyStatic(c) {
  const s = new Survey({ home: c.home, env: c.env });
  const dot = await detectDotfiles(c, s);
  const data = { version: MAP_VERSION };
  data.shell = surveyShell(c, s, dot);
  data.targets = surveyTargets(c, s, dot);
  data.git = surveyGit(c, s, dot);
  data.kube = surveyKube(c, s);
  data.places = surveyPlaces(c, s);
  data.tools = surveyTools();
  data.runtimes = surveyRuntimes(c, s);
  data.packages = surveyPackages(c, s, dot);
  data.services = surveyServices(c, s);
  data.dotfiles = dotfilesSummary(c, s, dot);
  // A new binary anywhere on PATH moves that directory's mtime.
  for (const d of (c.env.PATH || "").split(":")) if (d) s.watch(d);
  // And the survey witnesses its own code: an update that teaches it
  // something new re-surveys on the next run.
  const self = path.dirname(fileURLToPath(import.meta.url));
  for (const f of fs.readdirSync(self)) s.watch(j(self, f));
  data.witness = s.record();
  return data;
}

async function loadStatic(c, runtime, { refresh = false } = {}) {
  const file = j(runtime, "map.json");
  const key = envKey(c);
  if (!refresh) {
    try {
      const cached = JSON.parse(fs.readFileSync(file, "utf8"));
      if (cached.key === key && Date.now() - cached.built < MAX_AGE && !stale(cached.data.witness)) return { data: cached.data, built: cached.built, fresh: false };
    } catch { /* rebuild */ }
  }
  const data = await surveyStatic(c);
  const built = Date.now();
  try { fs.mkdirSync(runtime, { recursive: true }); writeAtomic(file, JSON.stringify({ key, built, data })); } catch { /* cache is optional */ }
  return { data, built, fresh: true };
}

async function tmuxLive(env) {
  if (!env.TMUX || !which("tmux")) return null;
  const fmt = ["config_files", "prefix", "prefix2", "mode-keys", "mouse", "base-index", "default-terminal", "status-position"].map((k) => `#{${k}}`).join("\t");
  const out = (await run("tmux", ["display-message", "-p", fmt], { timeout: 800 })).replace(/\n$/, "");
  if (!out) return null;
  const [files, prefix, prefix2, keys, mouse, base, term, status] = out.split("\t");
  const flag = (v) => (v === "1" ? "on" : v === "0" ? "off" : v);
  return { files: files ? files.split(",") : [], prefix, prefix2: prefix2 === "None" ? "" : prefix2, keys, mouse: flag(mouse), base, term, status };
}

// Everything the engine needs, in one call. `shellCtx` is the parsed dump
// from the shell function (shellctx.mjs), or null.
export async function localMap({ runtime, env = process.env, shell = "", term = "", cwd = process.cwd(), shellCtx = null, refresh = false }) {
  const sh = shell || path.basename(env.SHELL || "sh");
  const c = context(env, sh, term);
  const { data, built, fresh } = await loadStatic(c, runtime, { refresh });
  const live = {
    tmux: await tmuxLive(env),
    shellCtx,
    shadows: shadowing(shellCtx),
    here: here({ cwd, home: c.home, env }),
    userPath: (env.PATH || "").split(":").filter((d, i, a) => d && a.indexOf(d) === i && d.startsWith(c.home + "/")),
  };
  const notes = readNotes(env);
  const skip = new Set((env.LIL_MAP_SKIP || "").split(",").map((x) => x.trim()).filter(Boolean));
  const view = { c, data, live, notes, skip, built, fresh };
  const off = env.LIL_MAP === "0";
  const prompt = off ? homeless(notesBlock(view), c.home) : renderPrompt(view);
  const full = off ? "" : renderFull(view);
  writeAtomic(j(runtime, "map.txt"), prompt);
  if (full) writeAtomic(j(runtime, "map.full.txt"), full);
  else fs.rmSync(j(runtime, "map.full.txt"), { force: true });
  return { ...view, prompt, full };
}

export function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); } catch { fs.rmSync(tmp, { force: true }); }
}

export function readNotes(env = process.env) {
  try { return fs.readFileSync(notesFile(env), "utf8").slice(0, 4000).trim(); } catch { return ""; }
}

// --- rendering ----------------------------------------------------------------------

const VIA = {
  chezmoi: "chezmoi source", yadm: "yadm", "bare-git": "bare repo", git: "in a git repo", nix: "nix", symlink: "symlink",
};
function provText(p, prov, home) {
  const t = (x) => tilde(x, home);
  if (!prov || !prov.via) return t(p);
  if (prov.via === "nix") return `${t(p)} → nix store (read-only) — edit ${prov.edit ? t(prov.edit) : "your nix config"} instead`;
  if (prov.via === "chezmoi") return `${t(p)} → edit ${t(prov.edit)} (${prov.note})`;
  if (prov.via === "yadm" || prov.via === "bare-git") return `${t(p)} (${prov.note})`;
  if (prov.via === "git") return `${t(p)} (${VIA.git} ${t(prov.repo)})`;
  const how = prov.via.startsWith("stow:") ? `stow pkg ${prov.via.slice(5)}` : VIA[prov.via] || prov.via;
  return `${t(p)} → edit ${t(prov.edit)} (${how})`;
}

const short = (p, home) => tilde(p, home);

function shellLines(v) {
  const { data, c } = v;
  const sh = data.shell;
  const home = c.home;
  if (!sh || !sh.files) return sh?.name ? [`shell: ${sh.name} — no startup files surveyed`] : [];
  const out = [];
  out.push(`shell: ${sh.name}${sh.login && sh.login !== sh.name ? ` (login shell is ${sh.login})` : ""}${sh.zdot ? ` — ZDOTDIR ${short(sh.zdot, home)}` : ""}`);
  if (sh.files.length) out.push(`  startup: ${sh.files.map((f) => `${short(f.p, home)} (${f.role})`).join(" → ")}`);
  if (sh.missing) out.push(`  no ${short(sh.missing, home)} yet — create it for interactive settings`);
  for (const f of [...sh.files, ...sh.included]) if (f.prov?.via) out.push(`  ${provText(f.p, f.prov, home)}`);
  if (sh.included.length) out.push(`  sources: ${sh.included.map((i) => short(i.p, home)).join(", ")}`);
  const conv = [];
  const label = { aliases: "aliases", path: "PATH edits", env: "exports", functions: "functions", keys: "key bindings" };
  for (const [k, name] of Object.entries(label)) {
    const top = sh.conventions[k];
    if (top?.length) conv.push(`${name} → ${top.slice(0, 2).map((x) => `${short(x.p, home)} (${x.n})`).join(", ")}`);
  }
  if (sh.fishFunctions?.length) conv.push(`functions → ${short(j(sh.fishDir, "functions"), home)}/<name>.fish (${sh.fishFunctions.length})`);
  if (conv.length) out.push(`  the boss keeps: ${conv.join(" · ")}`);
  if (sh.hooks.length) out.push(`  active hooks: ${sh.hooks.join(" ")}`);
  for (const f of sh.frameworks) out.push(`  ${f}`);
  for (const n of sh.notes) out.push(`  ⚠ ${n}`);
  out.push(`  apply: ${sh.reload}`);
  return out;
}

function targetLines(t, v) {
  const home = v.c.home;
  const tmux = t.id === "tmux" ? v.live.tmux : null;
  const head = `${t.label}${t.inUse ? " [in use]" : ""}`;
  const out = [];
  if (!t.files.length && !t.create) {
    out.push(`${head}: ${t.reload}`);
  } else if (!t.files.length) {
    out.push(`${head}: no config yet — create ${short(t.create, home)}${t.reload ? ` · apply: ${t.reload}` : ""}`);
  } else if (t.files.length === 1 && !t.includes.length && !t.facts.length && !tmux) {
    out.push(`${head}: ${provText(t.files[0].p, t.files[0].prov, home)} · apply: ${t.reload}`);
    return out;
  } else {
    const multi = t.files.length > 1 ? ` (ALL of these load, in order — later wins)` : "";
    out.push(`${head}: ${t.files.map((f) => short(f.p, home)).join(", ")}${multi}`);
    for (const f of [...t.files, ...t.includes]) if (f.prov?.via) out.push(`  ${provText(f.p, f.prov, home)}`);
    if (t.includes.length) out.push(`  includes: ${t.includes.map((i) => short(i.p, home)).join(", ")}`);
  }
  if (tmux) {
    const disk = t.files.map((f) => f.p);
    const same = tmux.files.length === disk.length && tmux.files.every((f, i) => f === disk[i]);
    const loaded = tmux.files.length ? (same ? "confirmed by the running server" : `the running server loaded ${tmux.files.map((f) => short(f, home)).join(", ") || "nothing"} at startup`) : "";
    out.push(`  live: prefix ${tmux.prefix}${tmux.prefix2 ? ` (also ${tmux.prefix2})` : ""} · mode-keys ${tmux.keys} · mouse ${tmux.mouse} · base-index ${tmux.base} · status ${tmux.status}${loaded ? ` · ${loaded}` : ""}`);
  }
  for (const f of t.facts) out.push(`  ${f}`);
  if (t.files.length) out.push(`  apply: ${t.reload}`);
  return out;
}

function gitLines(g, home) {
  if (!g) return [];
  const out = [];
  if (!g.files.length) out.push(`git: no global config yet — git config --global writes ${short(g.writes, home)}`);
  else {
    out.push(`git: ${g.files.filter((f) => !f.cond).map((f) => short(f.p, home)).join(", ")} · git config --global writes ${short(g.writes, home)}`);
    for (const f of g.files) if (f.prov?.via) out.push(`  ${provText(f.p, f.prov, home)}`);
  }
  for (const i of g.includeIf) out.push(`  includeIf ${i.cond} → ${short(i.p, home)}${i.exists ? "" : " (missing)"}`);
  const set = g.settings.map(([k, val]) => `${k} ${redact(val)}`);
  set.push(`excludesfile ${short(g.excludes, home)}${g.excludesExists ? "" : " (default, not created)"}`);
  out.push(`  ${set.join(" · ")}`);
  if (g.aliases.length) out.push(`  git aliases: ${g.aliases.map((a) => a.name).slice(0, 30).join(" ")}`);
  return out;
}

const GROUPS = [["mux", "multiplexer"], ["terminal", "terminal"], ["editor", "editor"], ["prompt", "prompt"], ["vcs", ""], ["net", ""], ["desktop", "desktop"], ["tool", ""]];

function staticLines(v) {
  const { data, c, skip, live } = v;
  const home = c.home;
  const out = [];
  const on = (id) => !skip.has(id);
  if (on("dotfiles") && data.dotfiles.length) out.push(...data.dotfiles.map((d, i) => `${i ? "         " : "dotfiles:"} ${d}`));
  if (on("places") && data.places.length) out.push(`places: ${data.places.join(" · ")}`);
  if (on("path") && live.userPath.length) out.push(`the boss's own PATH dirs (in order): ${live.userPath.map((p) => short(p, home)).join(" ")}`);
  if (on("shell")) out.push(...shellLines(v));
  for (const [g] of GROUPS) {
    for (const t of data.targets.filter((x) => x.group === g && on(x.id))) {
      out.push(...(t.id === "ssh" ? sshLines(t, home, 20) : targetLines(t, v)));
    }
    if (g === "vcs" && on("git")) out.push(...gitLines(data.git, home));
  }
  if (on("kube") && data.kube) out.push(`kubectl: ${short(data.kube.file, home)} — current-context ${data.kube.context || "(none)"} (${data.kube.contexts} contexts)`);
  if (on("runtimes") && data.runtimes.length) out.push(`runtime managers: ${data.runtimes.join(" · ")}`);
  if (on("packages")) out.push(...data.packages);
  if (on("services") && data.services) out.push(`user services, ${data.services.kind}: ${capList(data.services.names, 15)}`);
  if (on("tools") && data.tools.length) out.push(`installed tools: ${data.tools.join(" ")}`);
  return out;
}

function sshLines(t, home, cap) {
  const files = [...t.files, ...t.includes];
  if (!files.length) return [`ssh: no ~/.ssh/config yet`];
  const out = [`ssh: ${files.map((f) => short(f.p, home)).join(", ")} · apply: ${t.reload}`];
  for (const f of files) if (f.prov?.via) out.push(`  ${provText(f.p, f.prov, home)}`);
  const hosts = t.hosts || [];
  if (hosts.length) out.push(`  hosts: ${capList(hosts, cap)}`);
  return out;
}

const capList = (arr, n) => (arr.length > n ? `${arr.slice(0, n).join(" ")} (+${arr.length - n} more)` : arr.join(" "));

function shellStateLines(v) {
  const { live, data } = v;
  const ctx = live.shellCtx;
  if (!ctx) return [];
  const out = [];
  const shadows = live.shadows.filter((s) => !s.flagsOnly || /\s-[a-zA-Z]*[iIf]\b|--interactive/.test(s.value));
  if (shadows.length) {
    out.push(`commands that are NOT the real program here: ${shadows.slice(0, 25).map((s) => (s.kind === "alias" ? `${s.name} → ${redact(s.value).slice(0, 120)}` : `${s.name} (function)`)).join(" · ")}`);
    out.push("  in a lilcmd that depends on the real tool's flags or output, write `command <name>`");
  }
  const shown = new Set(shadows.map((s) => s.name));
  const named = ctx.aliases.filter((a) => !shown.has(a.name));
  if (named.length) out.push(`${shown.size ? "other " : ""}aliases (${named.length}): ${capList(named.map((a) => a.name), 60)}`);
  if (ctx.abbrs.length) out.push(`abbreviations (${ctx.abbrs.length}): ${capList(ctx.abbrs.map((a) => a.name), 60)}`);
  const fns = (data.shell?.name === "fish" ? data.shell.fishFunctions : ctx.functions).filter((f) => !shown.has(f));
  if (fns?.length) out.push(`functions: ${capList(fns, 40)}`);
  if (out.length) out.push("  (full definitions: local_map topic \"aliases\")");
  return out;
}

function notesBlock(v) {
  if (!v.notes || v.skip.has("notes")) return "";
  return [`## THE BOSS'S NOTES (written by the boss in ${tilde(notesFile(v.c.env), v.c.home)} — they outrank everything above)`, v.notes, ""].join("\n");
}

// Belt and braces: no absolute home path (it carries the username) leaves
// the machine, whichever line produced it.
// The home path counts only on a boundary (/home/al must not eat /home/alice);
// a symlinked home's real path is scrubbed too, since cwd arrives physical.
function homeless(text, home) {
  if (!home || home === "/") return text;
  const homes = [home];
  try { const real = fs.realpathSync(home); if (real !== home) homes.push(real); } catch { /* keep one */ }
  for (const h of homes) text = text.replace(new RegExp(`${h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[^\\w.-])`, "gm"), "~");
  return text;
}

// One argv string may not exceed 128 KiB on Linux; the map stays far below.
const PROMPT_CAP = 24 * 1024;

export function renderPrompt(v) {
  const out = [
    "## LOCAL MAP — this boss's actual setup, surveyed from disk (trust it over any default path)",
    "~ is the boss's home; the read tool takes ~ paths. \"→ edit X\" means X is the source of truth: change X, never the symlink or generated copy. \"apply\" is how a change takes effect.",
    ...staticLines(v),
    "",
  ];
  const notes = notesBlock(v);
  if (notes) out.push(notes);
  if (!v.skip.has("aliases")) {
    const st = shellStateLines(v);
    if (st.length) out.push(`## SHELL STATE (live from the boss's ${v.data.shell?.name || "shell"}; RUN executes through these)`, ...st, "");
  }
  if (!v.skip.has("here")) out.push("## HERE (where lil was invoked)", ...v.live.here, "");
  const text = homeless(out.join("\n"), v.c.home);
  return text.length > PROMPT_CAP ? `${text.slice(0, PROMPT_CAP)}\n… (map truncated; local_map has the rest)\n` : text;
}

// Everything, for the local_map tool. Sections start with "### ".
export function renderFull(v) {
  const { data, live, c } = v;
  const home = c.home;
  const out = ["# LOCAL MAP — full detail", ""];
  const sec = (title, lines) => { if (lines.length) out.push(`### ${title}`, ...lines, ""); };
  const on = (id) => !v.skip.has(id);
  sec("overview", staticLines(v));
  const ctx = live.shellCtx;
  if (ctx && on("aliases")) {
    sec("aliases", ctx.aliases.map((a) => `${a.name} = ${redact(a.value)}`));
    sec("abbreviations", ctx.abbrs.map((a) => `${a.name} = ${redact(a.value)}`));
    sec("functions", [capList(ctx.functions, 400)]);
  }
  if (data.shell?.files && on("shell")) {
    const all = [...data.shell.files.map((f) => f.p), ...data.shell.included.map((i) => i.p)];
    sec(`shell files (${data.shell.name})`, all.map((p) => {
      const counts = Object.entries(data.shell.conventions).map(([k, arr]) => [k, arr.find((x) => x.p === p)?.n]).filter(([, n]) => n);
      const from = data.shell.included.find((i) => i.p === p)?.from;
      return `${short(p, home)}${from ? ` (sourced by ${short(from, home)})` : ""}${counts.length ? ` — ${counts.map(([k, n]) => `${k} ${n}`).join(", ")}` : ""}`;
    }));
  }
  const ssh = data.targets.find((t) => t.id === "ssh");
  if (ssh?.hosts?.length && on("ssh")) sec("ssh hosts", [ssh.hosts.join(" ")]);
  if (data.git?.aliases.length && on("git")) sec("git aliases", data.git.aliases.map((a) => `${a.name} = ${redact(a.value)}`));
  sec("config lookup (every candidate checked, in the tool's own order)", data.targets.filter((t) => on(t.id)).map((t) =>
    `${t.label}: ${t.checked.map((p) => `${short(p, home)}${t.files.some((f) => f.p === p) ? " [LOADED]" : " [absent]"}`).join(" · ")}`));
  if (data.services && on("services")) sec("user services", [`${data.services.kind}: ${data.services.names.join(" ")}`]);
  if (on("here")) sec("here", live.here);
  if (v.notes && on("notes")) sec("notes", [v.notes]);
  return homeless(out.join("\n"), home);
}

// ssh hosts are gathered here (they need the include graph).
export function sshHostsFrom(files, s) {
  const hosts = [];
  for (const f of files) {
    for (const m of s.read(f).matchAll(/^\s*Host\s+(.+)$/gim)) {
      for (const h of m[1].trim().split(/\s+/)) if (!/[*?!]/.test(h) && !hosts.includes(h)) hosts.push(h);
    }
  }
  return hosts;
}
