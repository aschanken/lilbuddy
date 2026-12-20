# Getting started

## Requirements

| Need | Why | Notes |
|---|---|---|
| macOS or Linux | | WSL and Termux are detected and handled |
| Node ≥ 20 | The engine | No npm packages. Nothing to `npm install`. |
| Node ≥ 22.19 | Current [pi] | pi 1.6.1 requires it; the installer checks for this version |
| [pi coding agent][pi] | Talks to the model | `@earendil-works/pi-coding-agent`, 0.82.1 through 1.6.1 |
| `DEEPSEEK_API_KEY` | The model | From [platform.deepseek.com](https://platform.deepseek.com/) |
| zsh, bash or fish | Running commands in *your* shell | Other shells work through the `lil` launcher, with a child shell for RUN |

Optional:

- **A Nerd Font**, for the robot glyph in the header. Detected automatically;
  a plain `◉` is used otherwise.
- **A clipboard tool** on Linux: `wl-clipboard` (Wayland), `xclip` or `xsel`
  (X11). Without one, copy uses OSC 52, which is also what makes copy work
  over SSH.
- **A truecolor terminal**, for smooth fades in the panel. On 256 colours the
  fades are just coarser.

## Install

From anywhere:

```sh
curl -fsSL https://raw.githubusercontent.com/aschanken/lilbuddy/main/install.sh | sh
```

From a clone:

```sh
git clone https://github.com/aschanken/lilbuddy && sh lilbuddy/install.sh
```

Piped from `curl`, the code goes to `${XDG_DATA_HOME:-~/.local/share}/lilbuddy`
(set `LIL_HOME` to put it elsewhere). Run from a clone, the installer uses
that clone where it stands.

### What the installer does

1. **Fetches the code** if it isn't running from a checkout: `git clone
   --depth 1`, or a tarball over `curl`/`wget` when there is no git.
2. **Checks dependencies.**
   - *Node*: offers your package manager's command where that gives a recent
     enough Node; otherwise it points you at `fnm`.
   - *pi*: installs it with npm. If the global npm prefix isn't writable it
     uses `npm install -g --prefix ~/.local` instead, so no sudo is involved.
   - *Clipboard tool* (Linux, not over SSH): offers to install one.
3. **Creates the runtime directory** (`~/.cache/lil`) and links
   `~/.local/bin/lil` to the launcher.
4. **Wires your shells.** By default: your login shell, the shell you ran the
   installer from, and any other supported shell you already have a config
   for.

Anything that needs your password is shown to you first and only runs if you
say yes.

### What it touches

| Shell | Change |
|---|---|
| zsh | `~/.oh-my-zsh/custom/lil.zsh` if oh-my-zsh is present, otherwise one marked block in `${ZDOTDIR:-~}/.zshrc` |
| bash | One marked block in `~/.bashrc` (`~/.bash_profile` on macOS) |
| fish | `~/.config/fish/conf.d/lil.fish` |
| anything else | Nothing. Use the `~/.local/bin/lil` launcher. |

The marked block looks like this, and is replaced rather than duplicated on
every run:

```sh
# >>> lilbuddy >>>
. "/path/to/lilbuddy/shell/lil.zsh"
# <<< lilbuddy <<<
```

### Options

```sh
sh install.sh --help
```

| Option | Effect |
|---|---|
| `--shell zsh,fish` | Wire exactly these shells. Also `all` (every supported shell that is installed) or `none`. |
| `--yes`, `-y` | Answer yes to every prompt, sudo package installs included |
| `--no-deps` | Skip the dependency checks |
| `--dry-run` | Print what would happen; change nothing |
| `--uninstall` | Remove the shell integrations and the launcher |

| Environment | Effect |
|---|---|
| `LIL_HOME` | Where to put the code when piped from `curl` |
| `LIL_REPO` | Git URL to clone from |

The installer is idempotent. Run it again after switching shells or moving
the checkout.

## Give him a key

```sh
export DEEPSEEK_API_KEY=sk-…
```

Put that line in your shell's rc file. In fish:

```sh
set -Ux DEEPSEEK_API_KEY sk-…
```

Then open a new shell.

## Check the machine

```sh
lil --doctor
```

<p align="center"><img src="../assets/doctor.png" alt="lil --doctor output on a machine that is not yet set up" width="760"></p>

Each failed check comes with the one command that fixes it. Only four checks
are critical — `node`, `pi`, the API key and the cache directory. The rest
(shell integration, clipboard, truecolor, Nerd Font, tmux passthrough) only
cost you comfort. The exit status is `0` when the critical four pass.

| Check | Passes when |
|---|---|
| `node` | Node 20 or newer |
| `pi` | `pi` is on `PATH`, or in `~/.local/bin` |
| `DEEPSEEK_API_KEY` | The variable named in `pi/models.json` is set |
| `cache dir` | `~/.cache/lil` exists and is writable |
| `shell integration` | You ran `lil` through the shell function, not the bare launcher |
| `clipboard` | A clipboard tool exists, or you're over SSH (OSC 52) |
| `truecolor` | `COLORTERM` is `truecolor` or `24bit` |
| `nerd font` | A Nerd Font is installed, or the terminal bundles the glyphs |
| `tmux passthrough` | Shown inside tmux only: `allow-passthrough` is on |

## First run

No key needed for this one:

```sh
lil --demo
```

Then the real thing:

```sh
lil how do I find what is listening on port 8080
```

Next: [Using Lil Buddy](usage.md).

## Upgrading

A git checkout updates itself — see
[Configuration → Updates](configuration.md#updates). To do it right now:

```sh
lil --update
```

Coming from the zsh-only version? Just pull. The old `source …/lil.zsh` line
still works, and `install.zsh` forwards to `install.sh`.

## Uninstall

```sh
sh install.sh --uninstall
```

This strips the marked blocks, removes the oh-my-zsh and fish files, and
deletes the `~/.local/bin/lil` link. It leaves the checkout and
`~/.cache/lil` alone; delete them yourself if you want them gone. pi is not
uninstalled either.

[pi]: https://github.com/earendil-works/pi
