// targets.mjs — where each tool looks for its configuration, in the order it
// looks, and how a change is applied. This table is the knowledge; survey.mjs
// and index.mjs only execute it.
//
//   id       stable key (also the LIL_MAP_SKIP name)
//   group    shell · mux · terminal · editor · prompt · vcs · net · desktop · tool
//   label    what the human calls it
//   bin      the executable whose presence makes the tool relevant
//   paths(c) candidate files, in the tool's own lookup order
//   loads    "first": the first existing file wins · "all": every existing
//            file loads, in order, later ones overriding earlier
//   inc      include syntax family (survey.includeTargets)
//   reload   how to apply an edit ("{files}" = the loaded files)
//   always   show even with no config on disk (with where to create one)
//   facts(c, s, files) → extra one-line facts

import path from "node:path";

const j = path.join;

// c: { home, xdg, env, mac, shell, term, editor, which }
export const TARGETS = [
  // --- multiplexers ---------------------------------------------------------
  {
    // Verified against tmux 3.4: EVERY existing file in this list is loaded,
    // in order — the man page's "or" undersells it.
    id: "tmux", group: "mux", label: "tmux", bin: "tmux", loads: "all", inc: "tmux",
    paths: (c) => [j(c.home, ".tmux.conf"), c.env.XDG_CONFIG_HOME && j(c.env.XDG_CONFIG_HOME, "tmux/tmux.conf"), j(c.home, ".config/tmux/tmux.conf")],
    reload: (files) => `tmux source-file ${files.join(" ")}`,
    always: (c) => Boolean(c.env.TMUX),
    facts: (c, s, files) => {
      const text = files.map((f) => s.read(f)).join("\n");
      const plugins = [...text.matchAll(/^\s*set(?:-option)?\s+-g\s+@plugin\s+["']([^"']+)["']/gm)].map((m) => m[1].split("/").pop());
      const out = [];
      if (plugins.length) {
        const tpm = s.first([c.env.TMUX_PLUGIN_MANAGER_PATH && j(c.env.TMUX_PLUGIN_MANAGER_PATH, "tpm"),
          j(c.home, ".tmux/plugins/tpm"), j(c.xdg, "tmux/plugins/tpm")]);
        out.push(`plugins (tpm${tpm ? ` at ${tpm}` : ", not installed"}): ${plugins.filter((p) => p !== "tpm").join(", ")} — install new ones with prefix + I`);
      }
      return out;
    },
  },
  {
    id: "zellij", group: "mux", label: "zellij", bin: "zellij", loads: "first",
    paths: (c) => [c.env.ZELLIJ_CONFIG_FILE, c.env.ZELLIJ_CONFIG_DIR && j(c.env.ZELLIJ_CONFIG_DIR, "config.kdl"),
      j(c.xdg, "zellij/config.kdl"), c.mac && j(c.home, "Library/Application Support/org.Zellij-Contributors.Zellij/config.kdl")],
    reload: () => "reloads live on save (0.41+)",
    always: (c) => Boolean(c.env.ZELLIJ),
  },
  {
    id: "screen", group: "mux", label: "GNU screen", bin: "screen", loads: "first",
    paths: (c) => [c.env.SCREENRC, j(c.home, ".screenrc")],
    reload: (files) => `screen -X source ${files[0]}`,
  },

  // --- terminals ------------------------------------------------------------
  {
    // WezTerm exports the file it loaded as WEZTERM_CONFIG_FILE to its children.
    id: "wezterm", group: "terminal", label: "WezTerm", bin: "wezterm", loads: "first", term: /wezterm/i,
    paths: (c) => [c.env.WEZTERM_CONFIG_FILE, c.env.XDG_CONFIG_HOME && j(c.env.XDG_CONFIG_HOME, "wezterm/wezterm.lua"),
      j(c.home, ".config/wezterm/wezterm.lua"), j(c.home, ".wezterm.lua")],
    reload: () => "reloads automatically on save",
  },
  {
    id: "kitty", group: "terminal", label: "kitty", bin: "kitty", loads: "first", inc: "kitty", term: /kitty/i,
    paths: (c) => [c.env.KITTY_CONFIG_DIRECTORY && j(c.env.KITTY_CONFIG_DIRECTORY, "kitty.conf"), j(c.xdg, "kitty/kitty.conf"),
      c.mac && j(c.home, "Library/Preferences/kitty/kitty.conf")],
    reload: (_, c) => (c.mac ? "⌃⌘, in kitty, or: kill -USR1 $KITTY_PID" : "ctrl+shift+F5 in kitty, or: kill -USR1 $KITTY_PID"),
  },
  {
    id: "ghostty", group: "terminal", label: "Ghostty", bin: "ghostty", loads: "all", inc: "ghostty", term: /ghostty/i,
    paths: (c) => [j(c.xdg, "ghostty/config"), j(c.xdg, "ghostty/config.ghostty"),
      c.mac && j(c.home, "Library/Application Support/com.mitchellh.ghostty/config"),
      c.mac && j(c.home, "Library/Application Support/com.mitchellh.ghostty/config.ghostty")],
    reload: (_, c) => (c.mac ? "⌘⇧, in Ghostty (reload_config)" : "ctrl+shift+, in Ghostty (reload_config)"),
  },
  {
    id: "alacritty", group: "terminal", label: "Alacritty", bin: "alacritty", loads: "first", inc: "alacritty", term: /alacritty/i,
    paths: (c) => [j(c.xdg, "alacritty/alacritty.toml"), j(c.home, ".config/alacritty/alacritty.toml"), j(c.home, ".alacritty.toml"),
      j(c.xdg, "alacritty/alacritty.yml"), j(c.home, ".alacritty.yml")],
    reload: () => "reloads live on save (live_config_reload)",
  },
  {
    id: "foot", group: "terminal", label: "foot", bin: "foot", loads: "first", inc: "ini", term: /^foot/i,
    paths: (c) => [j(c.xdg, "foot/foot.ini")],
    reload: () => "applies to new windows",
  },
  {
    id: "iterm2", group: "terminal", label: "iTerm2", loads: "all", term: /iterm/i, mac: true,
    paths: (c) => [j(c.home, "Library/Preferences/com.googlecode.iterm2.plist")],
    reload: () => "edit in iTerm2 → Settings (the plist is rewritten on quit)",
    facts: (c, s) => {
      const dyn = j(c.home, "Library/Application Support/iTerm2/DynamicProfiles");
      return [s.isDir(dyn) ? `dynamic profiles (JSON, live-reloaded): ${dyn}` : `scriptable profiles: drop JSON into ${dyn} (live-reloaded)`];
    },
  },
  {
    id: "apple-terminal", group: "terminal", label: "Terminal.app", loads: "all", term: /apple_terminal/i, mac: true,
    paths: (c) => [j(c.home, "Library/Preferences/com.apple.Terminal.plist")],
    reload: () => "edit in Terminal → Settings",
  },
  {
    id: "konsole", group: "terminal", label: "Konsole", bin: "konsole", loads: "all", term: /konsole/i,
    paths: (c) => [j(c.xdg, "konsolerc")],
    reload: () => "profiles live in ~/.local/share/konsole/*.profile",
  },
  {
    id: "gnome-terminal", group: "terminal", label: "GNOME Terminal", bin: "gnome-terminal", loads: "all", term: /^vte$/i,
    paths: () => [],
    reload: () => "settings live in dconf: dconf dump /org/gnome/terminal/",
  },

  // --- editors --------------------------------------------------------------
  {
    id: "nvim", group: "editor", label: "Neovim", bin: "nvim", loads: "first", editor: /^n?vim$|^nvim/,
    paths: (c) => {
      const dir = j(c.xdg, c.env.NVIM_APPNAME || "nvim");
      return [j(dir, "init.lua"), j(dir, "init.vim")];
    },
    reload: () => "restart nvim (:Lazy sync for plugin changes)",
    facts: (c, s, files) => {
      const dir = path.dirname(files[0]);
      const out = [];
      const distro = s.exists(j(dir, "lazyvim.json")) ? "LazyVim"
        : s.exists(j(dir, "lua/chadrc.lua")) ? "NvChad"
        : s.exists(j(dir, "lua/community.lua")) || /AstroNvim/.test(s.read(j(dir, "lazy-lock.json"))) ? "AstroNvim"
        : /kickstart/i.test(s.read(files[0], 8192)) ? "kickstart.nvim" : "";
      const mgr = s.exists(j(dir, "lazy-lock.json")) ? "lazy.nvim" : s.exists(j(dir, "rocks.toml")) ? "rocks.nvim"
        : s.isDir(j(c.home, ".local/share/nvim/site/pack/packer")) ? "packer" : "";
      if (distro || mgr) out.push([distro && `distro ${distro}`, mgr && `plugins via ${mgr}`].filter(Boolean).join(" · "));
      const specs = s.list(j(dir, "lua/plugins")).filter((f) => f.endsWith(".lua"));
      if (specs.length) out.push(`plugin specs: ${j(dir, "lua/plugins")}/ (${specs.length} files — add a plugin as a new file there)`);
      return out;
    },
  },
  {
    id: "vim", group: "editor", label: "Vim", bin: "vim", loads: "first", editor: /^vim?$/,
    paths: (c) => [j(c.home, ".vimrc"), j(c.home, ".vim/vimrc"), j(c.xdg, "vim/vimrc")],
    reload: () => ":source $MYVIMRC",
  },
  {
    id: "helix", group: "editor", label: "Helix", bin: "hx", loads: "first", editor: /^(hx|helix)$/,
    paths: (c) => [j(c.xdg, "helix/config.toml")],
    reload: () => ":config-reload",
    facts: (c, s) => (s.exists(j(c.xdg, "helix/languages.toml")) ? [`languages: ${j(c.xdg, "helix/languages.toml")}`] : []),
  },
  {
    id: "emacs", group: "editor", label: "Emacs", bin: "emacs", loads: "first", editor: /^emacs(client)?$/,
    paths: (c) => [j(c.home, ".emacs"), j(c.home, ".emacs.el"), j(c.home, ".emacs.d/init.el"), j(c.xdg, "emacs/init.el")],
    reload: () => "M-x eval-buffer, or restart",
    facts: (c, s) => {
      const doom = s.first([c.env.DOOMDIR, j(c.xdg, "doom"), j(c.home, ".doom.d")]);
      return doom ? [`Doom: your config is ${doom}/config.el (packages.el → doom sync)`] : [];
    },
  },
  {
    id: "vscode", group: "editor", label: "VS Code", bin: "code", loads: "first", editor: /^code(-insiders)?$/,
    paths: (c) => [c.mac ? j(c.home, "Library/Application Support/Code/User/settings.json") : j(c.xdg, "Code/User/settings.json")],
    reload: () => "applies on save",
  },
  {
    id: "nano", group: "editor", label: "nano", bin: "nano", loads: "first", editor: /^nano$/,
    paths: (c) => [j(c.home, ".nanorc"), j(c.xdg, "nano/nanorc")],
    reload: () => "applies next launch",
  },
  {
    id: "micro", group: "editor", label: "micro", bin: "micro", loads: "first", editor: /^micro$/,
    paths: (c) => [j(c.env.MICRO_CONFIG_HOME || j(c.xdg, "micro"), "settings.json")],
    reload: () => "applies next launch",
  },

  // --- prompt and shell add-ons ---------------------------------------------
  {
    id: "starship", group: "prompt", label: "starship", bin: "starship", loads: "first",
    paths: (c) => [c.env.STARSHIP_CONFIG, j(c.xdg, "starship.toml")],
    reload: () => "applies at the next prompt",
  },
  {
    id: "p10k", group: "prompt", label: "powerlevel10k", loads: "first",
    paths: (c) => [j(c.env.ZDOTDIR || c.home, ".p10k.zsh"), j(c.home, ".p10k.zsh")],
    reload: () => "exec zsh (or: p10k configure)",
  },
  {
    id: "oh-my-posh", group: "prompt", label: "oh-my-posh", bin: "oh-my-posh", loads: "first",
    paths: (c) => [c.env.POSH_THEME],
    reload: () => "applies at the next prompt",
  },
  {
    id: "atuin", group: "tool", label: "atuin", bin: "atuin", loads: "first",
    paths: (c) => [j(c.env.ATUIN_CONFIG_DIR || j(c.xdg, "atuin"), "config.toml")],
    reload: () => "applies next shell",
  },
  {
    id: "readline", group: "tool", label: "readline", loads: "first",
    paths: (c) => [c.env.INPUTRC, j(c.home, ".inputrc")],
    reload: () => "bind -f ~/.inputrc (bash), or a new shell",
  },
  {
    id: "direnv", group: "tool", label: "direnv", bin: "direnv", loads: "all",
    paths: (c) => [j(c.xdg, "direnv/direnv.toml"), j(c.xdg, "direnv/direnvrc")],
    reload: () => "direnv reload",
  },

  // --- vcs, net ---------------------------------------------------------------
  // git is surveyed by asking git itself (index.mjs); these are its candidates.
  {
    id: "git", group: "vcs", label: "git", bin: "git", loads: "all",
    paths: (c) => [c.env.GIT_CONFIG_GLOBAL, j(c.home, ".gitconfig"), j(c.env.XDG_CONFIG_HOME || j(c.home, ".config"), "git/config")],
    reload: () => "applies immediately",
  },
  {
    id: "lazygit", group: "vcs", label: "lazygit", bin: "lazygit", loads: "first",
    paths: (c) => [c.env.CONFIG_DIR && j(c.env.CONFIG_DIR, "config.yml"), j(c.xdg, "lazygit/config.yml"),
      c.mac && j(c.home, "Library/Application Support/lazygit/config.yml")],
    reload: () => "applies next launch",
  },
  {
    id: "gh", group: "vcs", label: "GitHub CLI", bin: "gh", loads: "first",
    paths: (c) => [c.env.GH_CONFIG_DIR && j(c.env.GH_CONFIG_DIR, "config.yml"), j(c.xdg, "gh/config.yml")],
    reload: () => "applies immediately",
  },
  {
    id: "ssh", group: "net", label: "ssh", bin: "ssh", loads: "all", inc: "ssh",
    paths: (c) => [j(c.home, ".ssh/config")],
    reload: () => "applies to new connections",
  },

  // --- desktop / window managers ----------------------------------------------
  {
    id: "hyprland", group: "desktop", label: "Hyprland", bin: "Hyprland", loads: "first", inc: "hypr",
    paths: (c) => [j(c.xdg, "hypr/hyprland.conf")], reload: () => "reloads automatically on save (or: hyprctl reload)",
  },
  {
    id: "sway", group: "desktop", label: "sway", bin: "sway", loads: "first", inc: "wm",
    paths: (c) => [j(c.home, ".sway/config"), j(c.xdg, "sway/config")], reload: () => "swaymsg reload",
  },
  {
    id: "i3", group: "desktop", label: "i3", bin: "i3", loads: "first", inc: "wm",
    paths: (c) => [j(c.home, ".i3/config"), j(c.xdg, "i3/config")], reload: () => "i3-msg reload",
  },
  {
    id: "waybar", group: "desktop", label: "waybar", bin: "waybar", loads: "first",
    paths: (c) => [j(c.xdg, "waybar/config.jsonc"), j(c.xdg, "waybar/config")], reload: () => "pkill -SIGUSR2 waybar",
  },
  {
    id: "aerospace", group: "desktop", label: "AeroSpace", bin: "aerospace", loads: "first", mac: true,
    paths: (c) => [j(c.home, ".aerospace.toml"), j(c.xdg, "aerospace/aerospace.toml")], reload: () => "aerospace reload-config",
  },
  {
    id: "yabai", group: "desktop", label: "yabai", bin: "yabai", loads: "first", mac: true,
    paths: (c) => [j(c.xdg, "yabai/yabairc"), j(c.home, ".yabairc")], reload: () => "yabai --restart-service",
  },
  {
    id: "skhd", group: "desktop", label: "skhd", bin: "skhd", loads: "first", mac: true,
    paths: (c) => [j(c.xdg, "skhd/skhdrc"), j(c.home, ".skhdrc")], reload: () => "skhd --reload",
  },
  {
    id: "karabiner", group: "desktop", label: "Karabiner", loads: "first", mac: true,
    paths: (c) => [j(c.xdg, "karabiner/karabiner.json")], reload: () => "reloads automatically on save",
  },
  {
    id: "hammerspoon", group: "desktop", label: "Hammerspoon", loads: "first", mac: true,
    paths: (c) => [j(c.home, ".hammerspoon/init.lua")], reload: () => "hs -c 'hs.reload()' (or the menu-bar Reload Config)",
  },

  // --- everyday tools ---------------------------------------------------------
  {
    id: "bat", group: "tool", label: "bat", bin: "bat", loads: "first",
    paths: (c) => [c.env.BAT_CONFIG_PATH, j(c.xdg, "bat/config")], reload: () => "applies immediately",
  },
  {
    id: "btop", group: "tool", label: "btop", bin: "btop", loads: "first",
    paths: (c) => [j(c.xdg, "btop/btop.conf")], reload: () => "applies next launch",
  },
  {
    id: "htop", group: "tool", label: "htop", bin: "htop", loads: "first",
    paths: (c) => [j(c.xdg, "htop/htoprc")], reload: () => "htop rewrites this on exit — change settings inside htop (F2)",
  },
  {
    id: "k9s", group: "tool", label: "k9s", bin: "k9s", loads: "first",
    paths: (c) => [c.env.K9S_CONFIG_DIR && j(c.env.K9S_CONFIG_DIR, "config.yaml"), j(c.xdg, "k9s/config.yaml"),
      c.mac && j(c.home, "Library/Application Support/k9s/config.yaml")],
    reload: () => "applies next launch",
  },
  {
    id: "yazi", group: "tool", label: "yazi", bin: "yazi", loads: "first",
    paths: (c) => [j(c.env.YAZI_CONFIG_HOME || j(c.xdg, "yazi"), "yazi.toml")], reload: () => "applies next launch",
  },
  {
    id: "npm", group: "tool", label: "npm", bin: "npm", loads: "first",
    paths: (c) => [c.env.NPM_CONFIG_USERCONFIG, j(c.home, ".npmrc")], reload: () => "applies immediately",
  },
  {
    id: "pip", group: "tool", label: "pip", bin: "pip3", loads: "first",
    paths: (c) => [c.env.PIP_CONFIG_FILE, j(c.xdg, "pip/pip.conf"), c.mac && j(c.home, "Library/Application Support/pip/pip.conf"), j(c.home, ".pip/pip.conf")],
    reload: () => "applies immediately",
  },
  {
    id: "cargo", group: "tool", label: "cargo", bin: "cargo", loads: "first",
    paths: (c) => [j(c.env.CARGO_HOME || j(c.home, ".cargo"), "config.toml"), j(c.env.CARGO_HOME || j(c.home, ".cargo"), "config")],
    reload: () => "applies immediately",
  },
  {
    id: "docker", group: "tool", label: "docker", bin: "docker", loads: "first",
    paths: (c) => [j(c.env.DOCKER_CONFIG || j(c.home, ".docker"), "config.json")], reload: () => "applies immediately",
  },
];

// Shells get a deeper survey than the table can describe: the startup-file
// chain, what each file pulls in, and where the boss keeps what.
export function shellFiles(shell, c, s) {
  const h = c.home;
  if (shell === "zsh") {
    // ZDOTDIR is usually exported from ~/.zshenv; read it from there if the
    // engine did not inherit it.
    let zdot = c.env.ZDOTDIR || "";
    if (!zdot) {
      const m = s.read(j(h, ".zshenv")).match(/^\s*(?:export\s+)?ZDOTDIR=["']?([^"'\s]+)/m);
      if (m) zdot = m[1].replace(/^~(?=\/)/, h).replace(/\$\{?HOME\}?/g, h).replace(/\$\{XDG_CONFIG_HOME:-[^}]*\}|\$\{?XDG_CONFIG_HOME\}?/g, c.xdg);
    }
    zdot = zdot || h;
    const chain = [
      { p: j(h, ".zshenv"), role: "every zsh" },
      zdot !== h && { p: j(zdot, ".zshenv"), role: "every zsh" },
      { p: j(zdot, ".zprofile"), role: "login" },
      { p: j(zdot, ".zshrc"), role: "interactive", primary: true },
      { p: j(zdot, ".zlogin"), role: "login, after .zshrc" },
    ].filter(Boolean);
    return { chain, vars: { ZDOTDIR: zdot, XDG_CONFIG_HOME: c.xdg }, zdot, reload: "exec zsh" };
  }
  if (shell === "bash") {
    const login = s.first([j(h, ".bash_profile"), j(h, ".bash_login"), j(h, ".profile")]) || j(h, ".bash_profile");
    return {
      chain: [
        { p: login, role: `login (the first of .bash_profile/.bash_login/.profile)${c.mac ? " — macOS terminals open login shells" : ""}` },
        { p: j(h, ".bashrc"), role: "interactive", primary: true },
      ],
      vars: { XDG_CONFIG_HOME: c.xdg }, reload: "exec bash",
    };
  }
  if (shell === "fish") {
    const dir = j(c.xdg, "fish");
    const confd = s.list(j(dir, "conf.d")).filter((f) => f.endsWith(".fish")).map((f) => ({ p: j(dir, "conf.d", f), role: "conf.d (before config.fish)" }));
    return {
      chain: [...confd, { p: j(dir, "config.fish"), role: "every fish", primary: true }],
      vars: { XDG_CONFIG_HOME: c.xdg, __fish_config_dir: dir }, reload: "exec fish", fishDir: dir,
    };
  }
  return null;
}

// Shell hooks that make a tool active in this shell, as written in rc files:
//   eval "$(starship init zsh)" · zoxide init fish | source · source <(fzf --zsh)
export const HOOK_RE = /(?:eval\s+["']?\$\(\s*|source\s+<\(\s*|^\s*)(?:command\s+)?(?:[\w./~-]*\/)?([\w.+-]+)\s+(?:init|activate|hook|shellenv|setup|--zsh|--bash|--fish)\b/;

// What a line of rc file does, for the "conventions" summary.
export const CONVENTIONS = {
  aliases: /^\s*(?:alias|abbr(?:\s+-a|\s+--add)?)\s+\S/,
  path: /(?:^|\s|;)(?:export\s+)?PATH=|^\s*path(?:\+?=|\s*\+=)\s*\(|^\s*typeset\s+-U\s+path|fish_add_path|^\s*set\s+-[gUxp]+\s+(?:fish_user_paths|PATH)\b/,
  env: /^\s*(?:export\s+(?!PATH=)[A-Za-z_]\w*=|set\s+-[gUx]*x[gUx]*\s+(?!PATH\b)[A-Za-z_]\w*\s)/,
  functions: /^\s*(?:function\s+[\w:.+-]+|[\w:.+-]+\s*\(\)\s*\{?\s*$|[\w:.+-]+\s*\(\)\s*\{)/,
  keys: /^\s*(?:bindkey|bind)\s/,
};

// zsh plugin managers and frameworks, as their rc lines and files reveal them.
export function zshFramework(text, c, s) {
  const out = [];
  const omz = c.env.ZSH || (s.isDir(j(c.home, ".oh-my-zsh")) ? j(c.home, ".oh-my-zsh") : "");
  if (/oh-my-zsh\.sh/.test(text) && omz) {
    const custom = c.env.ZSH_CUSTOM || j(omz, "custom");
    const plugins = (text.match(/^\s*plugins=\(([^)]*)\)/m) || [])[1];
    out.push(`oh-my-zsh at ${omz} — custom *.zsh in ${custom} load automatically${plugins ? `; plugins: ${plugins.trim().split(/\s+/).join(" ")}` : ""}`);
  }
  const zdot = c.env.ZDOTDIR || c.home;
  if (/antidote/.test(text)) out.push(`antidote — plugin list ${s.first([j(zdot, ".zsh_plugins.txt"), j(c.home, ".zsh_plugins.txt")]) || "~/.zsh_plugins.txt"}`);
  if (/zinit/.test(text)) out.push("zinit — plugins declared inline in .zshrc (zinit light …)");
  if (/sheldon/.test(text)) out.push(`sheldon — plugin list ${j(c.xdg, "sheldon/plugins.toml")}`);
  if (/zplug/.test(text)) out.push("zplug — plugins declared inline (zplug …)");
  if (/antigen/.test(text)) out.push("antigen — plugins declared inline (antigen bundle …)");
  if (/zimfw|\.zim/.test(text)) out.push(`zim — module list ${s.first([j(zdot, ".zimrc"), j(c.home, ".zimrc")]) || "~/.zimrc"} (then: zimfw install)`);
  if (/prezto/.test(text)) out.push(`prezto — modules in ${j(zdot, ".zpreztorc")}`);
  return out;
}
