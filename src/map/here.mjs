// here.mjs — where the boss is standing when they ask: the project in the
// current directory (how it builds, what it runs, what it pins) and the live
// session around it (venv, nix shell, kube context). Recomputed every run;
// reads only the top level of cwd and of its git root.

import fs from "node:fs";
import path from "node:path";

import { tilde } from "./survey.mjs";

// Regular files only: opening a FIFO would block this process for good.
const read = (p, max = 64 * 1024) => {
  try {
    if (!fs.statSync(p).isFile()) return "";
    const fd = fs.openSync(p, "r");
    try { const b = Buffer.alloc(max); return b.subarray(0, fs.readSync(fd, b, 0, max, 0)).toString("utf8"); } finally { fs.closeSync(fd); }
  } catch { return ""; }
};
const list = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
const cap = (arr, n) => (arr.length > n ? [...arr.slice(0, n), `+${arr.length - n}`] : arr);

function gitInfo(cwd, home) {
  let dir = cwd;
  for (;;) {
    const dotgit = path.join(dir, ".git");
    let st = null;
    try { st = fs.statSync(dotgit); } catch { /* keep walking */ }
    if (st) {
      let gitdir = dotgit;
      let kind = "";
      if (st.isFile()) {
        const m = read(dotgit, 4096).match(/^gitdir:\s*(.+)$/m);
        if (m) gitdir = path.resolve(dir, m[1].trim());
        kind = /\/worktrees\//.test(gitdir) ? "worktree" : "submodule";
      }
      const head = read(path.join(gitdir, "HEAD"), 512).trim();
      const ref = head.match(/^ref: refs\/heads\/(.+)$/);
      const branch = ref ? ref[1] : head ? `detached ${head.slice(0, 7)}` : "";
      const op = fs.existsSync(path.join(gitdir, "rebase-merge")) || fs.existsSync(path.join(gitdir, "rebase-apply")) ? "REBASE IN PROGRESS"
        : fs.existsSync(path.join(gitdir, "MERGE_HEAD")) ? "MERGE IN PROGRESS" : "";
      return { root: dir, branch, kind, op };
    }
    if (dir === home || dir === path.dirname(dir)) return null;
    dir = path.dirname(dir);
  }
}

// A top-level YAML key's block: from `key:` up to the next top-level key.
const section = (yaml, key) => (yaml.split(new RegExp(`^${key}:\\s*$`, "m"))[1] || "").split(/^\S/m)[0];

// One project directory → its build/run facts.
export function project(dir) {
  const files = new Set(list(dir));
  const has = (f) => files.has(f);
  const facts = [];

  if (has("package.json")) {
    let pkg = {};
    try { pkg = JSON.parse(read(path.join(dir, "package.json"))); } catch { /* malformed */ }
    const pm = String(pkg.packageManager || "").split("@")[0]
      || (has("pnpm-lock.yaml") ? "pnpm" : has("bun.lockb") || has("bun.lock") ? "bun" : has("yarn.lock") ? "yarn" : has("package-lock.json") ? "npm" : "npm");
    const scripts = Object.keys(pkg.scripts || {});
    const ws = has("pnpm-workspace.yaml") || pkg.workspaces ? " workspace" : "";
    facts.push(`js: ${pm}${ws}${scripts.length ? ` — scripts: ${cap(scripts, 14).join(" ")}` : ""}`);
  }
  if (has("deno.json") || has("deno.jsonc")) {
    let tasks = [];
    try { tasks = Object.keys(JSON.parse(read(path.join(dir, has("deno.json") ? "deno.json" : "deno.jsonc")).replace(/^\s*\/\/.*$/gm, "")).tasks || {}); } catch { /* jsonc */ }
    facts.push(`deno${tasks.length ? ` — tasks: ${cap(tasks, 12).join(" ")}` : ""}`);
  }
  for (const mk of ["Makefile", "makefile", "GNUmakefile"]) {
    if (!has(mk)) continue;
    const targets = [...new Set([...read(path.join(dir, mk)).matchAll(/^([A-Za-z0-9][\w./-]*)\s*:(?!=)/gm)].map((m) => m[1]))];
    facts.push(`make${targets.length ? ` — targets: ${cap(targets, 14).join(" ")}` : ""}`);
    break;
  }
  for (const jf of ["justfile", "Justfile", ".justfile"]) {
    if (!has(jf)) continue;
    const recipes = [...read(path.join(dir, jf)).matchAll(/^@?([A-Za-z_][\w-]*)(?:\s+[^:\n]*)?:(?!=)/gm)]
      .map((m) => m[1]).filter((n) => !["set", "alias", "import", "mod", "export"].includes(n));
    facts.push(`just${recipes.length ? ` — recipes: ${cap(recipes, 14).join(" ")}` : ""}`);
    break;
  }
  for (const tf of ["Taskfile.yml", "Taskfile.yaml", "taskfile.yml"]) {
    if (!has(tf)) continue;
    const body = section(read(path.join(dir, tf)), "tasks");
    const tasks = [...body.matchAll(/^ {2}([\w:.-]+):/gm)].map((m) => m[1]);
    facts.push(`task (go-task)${tasks.length ? ` — tasks: ${cap(tasks, 14).join(" ")}` : ""}`);
    break;
  }
  if (has("Cargo.toml")) facts.push(`rust: cargo${/^\[workspace\]/m.test(read(path.join(dir, "Cargo.toml"))) ? " workspace" : ""}`);
  if (has("go.mod")) facts.push(`go: module ${(read(path.join(dir, "go.mod"), 2048).match(/^module\s+(\S+)/m) || [])[1] || "?"}`);
  if (has("pyproject.toml") || has("requirements.txt") || has("setup.py") || has("Pipfile")) {
    const tool = has("uv.lock") ? "uv" : has("poetry.lock") ? "poetry" : has("pdm.lock") ? "pdm" : has("Pipfile") ? "pipenv"
      : /^\[tool\.poetry\]/m.test(read(path.join(dir, "pyproject.toml"))) ? "poetry"
      : /^\[tool\.hatch/m.test(read(path.join(dir, "pyproject.toml"))) ? "hatch" : "pip";
    const venv = [".venv", "venv"].find((v) => has(v));
    facts.push(`python: ${tool}${venv ? ` (venv ${venv}/)` : ""}`);
  }
  if (has("CMakeLists.txt")) facts.push(`cmake${has("CMakePresets.json") ? " (presets)" : ""}`);
  if (has("meson.build")) facts.push("meson");
  if (has("build.zig")) facts.push("zig build");
  if (has("gradlew") || has("build.gradle") || has("build.gradle.kts")) facts.push(`gradle${has("gradlew") ? " (use ./gradlew)" : ""}`);
  if (has("pom.xml")) facts.push(`maven${has("mvnw") ? " (use ./mvnw)" : ""}`);
  if (has("Gemfile")) facts.push(`ruby: bundler${has("Rakefile") ? " + rake" : ""}`);
  if (has("mix.exs")) facts.push("elixir: mix");
  if (has("composer.json")) facts.push("php: composer");
  if (has("Package.swift")) facts.push("swift package");
  if ([...files].some((f) => /\.(sln|csproj|fsproj)$/.test(f))) facts.push("dotnet");
  if (has("flake.nix")) facts.push("nix flake");
  else if (has("shell.nix") || has("default.nix")) facts.push("nix");
  const compose = ["compose.yaml", "compose.yml", "docker-compose.yml", "docker-compose.yaml"].find(has);
  if (compose) {
    const body = section(read(path.join(dir, compose)), "services");
    const services = [...body.matchAll(/^ {2}([\w.-]+):/gm)].map((m) => m[1]);
    facts.push(`docker compose (${compose})${services.length ? ` — services: ${cap(services, 10).join(" ")}` : ""}`);
  } else if (has("Dockerfile")) facts.push("Dockerfile");
  if (has(".envrc")) facts.push("direnv .envrc");

  const pins = [];
  const pin = (file, label) => {
    if (!has(file)) return;
    const v = read(path.join(dir, file), 2048).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    if (v.length) pins.push(label ? `${label} ${v[0]}` : v.slice(0, 6).join(", "));
  };
  pin(".nvmrc", "node"); pin(".node-version", "node"); pin(".python-version", "python"); pin(".ruby-version", "ruby");
  pin("rust-toolchain", "rust"); pin(".tool-versions", "");
  for (const f of [".mise.toml", "mise.toml"]) if (has(f)) pins.push(`mise (${f})`);
  if (has("rust-toolchain.toml")) pins.push("rust (rust-toolchain.toml)");
  if (pins.length) facts.push(`pins: ${pins.join(" · ")}`);
  if (has(".github")) {
    const wf = list(path.join(dir, ".github", "workflows")).filter((f) => /\.ya?ml$/.test(f));
    if (wf.length) facts.push(`ci: GitHub Actions (${wf.length} workflow${wf.length > 1 ? "s" : ""})`);
  } else if (has(".gitlab-ci.yml")) facts.push("ci: GitLab CI");
  return facts;
}

// The session around the shell: things that change what a command does.
export function session(env) {
  const out = [];
  if (env.VIRTUAL_ENV) out.push(`python venv active: ${path.basename(env.VIRTUAL_ENV)}`);
  if (env.CONDA_DEFAULT_ENV && env.CONDA_DEFAULT_ENV !== "base") out.push(`conda env: ${env.CONDA_DEFAULT_ENV}`);
  if (env.IN_NIX_SHELL) out.push(`inside nix shell (${env.IN_NIX_SHELL})`);
  if (env.DIRENV_DIR) out.push("direnv environment loaded");
  if (env.AWS_PROFILE) out.push(`AWS_PROFILE=${env.AWS_PROFILE}`);
  if (env.SSH_CONNECTION || env.SSH_TTY) out.push("connected over SSH");
  if (fs.existsSync("/.dockerenv") || env.container) out.push("running inside a container");
  return out;
}

export function here({ cwd, home, env }) {
  const lines = [];
  const where = tilde(cwd, home);
  if (cwd === home) lines.push("cwd: ~ (home)");
  else {
    const git = gitInfo(cwd, home);
    const head = [`cwd: ${where}`];
    if (git) {
      const name = path.basename(git.root);
      head.push(`git ${git.kind ? `${git.kind} ` : ""}repo ${name}${git.root !== cwd ? ` (root ${tilde(git.root, home)})` : ""}${git.branch ? `, branch ${git.branch}` : ""}${git.op ? ` — ${git.op}` : ""}`);
    }
    lines.push(head.join(" · "));
    const facts = project(cwd);
    if (git && git.root !== cwd && git.root !== home) {
      const rootFacts = project(git.root).filter((f) => !facts.includes(f));
      if (rootFacts.length) facts.push(...rootFacts.map((f) => `(root) ${f}`));
    }
    lines.push(...facts);
  }
  lines.push(...session(env));
  return lines;
}
