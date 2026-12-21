<h1 align="center">Lil Buddy</h1>

<p align="center">
  <b>A pocket-sized sysadmin with a CRT for a head.</b><br>
  Ask your terminal a question. A small green robot switches on, pokes around your machine<br>
  without touching anything, and hands you the one right command.
</p>

<p align="center">
  <img src="assets/demo.gif" alt="Lil Buddy thinking, probing the machine, then handing over a command in the scratchpad" width="820">
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#sixty-second-tour">Tour</a> ·
  <a href="#keys">Keys</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="docs/safety.md">How he's kept on a leash</a>
</p>

---

```sh
lil what is hogging port 8080
```

That's the whole interface. `lil`, then a question, in plain words, no quotes.

Lil Buddy is a quick-reference guru for shells, CLIs and \*nix operations —
"what was that `tar` flag", "why is this unit failing", "how do I do X on
*this* box". He is [pi] running DeepSeek V4 Flash behind a Pip-Boy-flavoured
persona, wrapped in a terminal UI with far more personality than a sysadmin
tool has any right to. macOS and Linux; zsh, bash and fish.

He is **not** a coding agent. He looks, he explains, he recommends. *You* pull
the trigger.

No API key handy? `lil --demo` plays the whole show offline.

## Sixty-second tour

### He shows his work

While the model runs you get a live panel, and nothing on it is canned
animation — every row is driven by a real event from pi's stream.

<p align="center"><img src="assets/panel.png" alt="The live panel: the robot, a decrypting status line, his reasoning scrolling past, a probe command with its timing, and a token pulse" width="760"></p>

| Row | What it is |
|---|---|
| `☢ OVERSEER IS THINKING ▊` | What he says: the stage he's in, decrypting out of glyph junk |
| `┊ …so the PID is real, not a guess.` | What he thinks: the model's actual reasoning, as it's generated |
| `▸ PROBE ss -ltnp … ✓ 340ms` | What he touches: every command he runs on your machine |
| `▁▂▅▇▃ 00:03 98 tok v4-flash` | Pulse of streamed output, the clock, tokens, the model |

He has moods, too: eyes up while thinking, a visor sweep while probing, a
chatty mouth while writing, a wink when he's done, a squint and a red antenna
when things drag. Press a key while he's busy and he will tell you what he
thinks of that.

### Then he hands you a command

The answer decrypts onto the screen line by line, the panel switches off like
an old CRT, and what's left in your scrollback is a clean answer. If the
answer boils down to something runnable, it arrives in the **scratchpad**:

<p align="center"><img src="assets/answer.png" alt="A finished answer with the command offered in a framed scratchpad box stamped AWAITING ORDERS" width="760"></p>

**Run** it in *this* shell (your aliases, your `cd`, your history), **copy**
it, **edit** it on your prompt, **dismiss** it — or just start typing to ask a
follow-up in the same conversation.

### This one bites

Ask for something destructive and the box turns red. RUN needs a second tap,
and the first one stands down by itself after four seconds.

<p align="center"><img src="assets/danger.png" alt="A red scratchpad around a recursive rm command, stamped PRESS RUN AGAIN TO CONFIRM" width="760"></p>

### He looks. You decide.

He can inspect your machine, and that is all he can do. Read-only commands
just run. Anything else stops and shows you the exact command, and runs only
if you press `y`:

<p align="center"><img src="assets/ask.png" alt="The robot, wide-eyed, asking permission to run nginx -t, with y allow and n deny" width="760"></p>

And when nobody's there to ask — or he tries his luck with `sudo` — the guard
simply says no:

<p align="center"><img src="assets/blocked.png" alt="A probe row reading brew install eza, marked BLOCKED in red, the robot wide-eyed" width="760"></p>

This isn't the persona being polite. pi's `bash`, `edit` and `write` tools are
switched off in two separate places, and the one tool he has left runs through
a guard with its own test suite. The details are in
[docs/safety.md](docs/safety.md).

### Answers that fit your box

Every question travels with a fingerprint of this machine — OS, shell,
userland, init system, package manager, tool versions — so you get `ss` on
Linux and `lsof` on a Mac, `apt` or `brew` or `pacman`, bash syntax or fish
syntax, without having to say so. Comparisons come back as real tables, and a
cell that names a colour is painted in it:

<p align="center"><img src="assets/table.png" alt="An answer rendered as an aligned table whose colour-name cells are shown in those colours, with a token and cost meter under the scratchpad" width="760"></p>

That `3,920 tok  $0.0006` in the corner is the whole conversation's bill so
far. He is cheap to keep around.

### He knows *your* setup

Not where tmux's config usually lives — where yours does. Every question also
carries a **local map**: the config file each tool actually loads (tmux loads
`~/.tmux.conf` *and* `~/.config/tmux/tmux.conf`, and he knows it), what it
sources, whether it's a symlink into your stow-managed dotfiles or a chezmoi
template or a read-only nix store path, which file you keep your aliases in,
which of your aliases shadow real commands, and what project you're standing
in. So "add an alias for this" lands in *your* aliases file, and "run the
tests" is `pnpm test` because that's what your project uses.

```sh
lil --map                                  # what he knows (and sends)
lil --note "the NAS is nas.lan"            # what the disk can't tell him
```

<p align="center"><img src="assets/map.png" alt="lil --map: a stow-managed dotfiles repo, zsh with ZDOTDIR and where aliases and PATH edits live, tmux loading two files with the edit pointed at the stow source, live aliases that shadow real commands, and the pnpm project in the current directory" width="760"></p>

It re-surveys the moment a file it looked at changes, and never sends your
home path, file contents or anything that looks like a secret.
[More](docs/usage.md#what-he-knows-about-your-setup).

## Install

```sh
curl -fsSL https://raw.githubusercontent.com/aschanken/lilbuddy/main/install.sh | sh
```

or from a clone:

```sh
git clone https://github.com/aschanken/lilbuddy && sh lilbuddy/install.sh
```

One POSIX-sh installer for every platform and shell. It checks for Node and
[pi] (and installs pi for you, without sudo), wires up the shells you use, and
drops a `lil` launcher in `~/.local/bin`. It asks before anything that needs
your password, and it's idempotent — run it again whenever.

Then give him a key and take him for a spin:

```sh
export DEEPSEEK_API_KEY=sk-…        # fish: set -Ux DEEPSEEK_API_KEY sk-…
```

```sh
lil --doctor
```

```sh
lil --demo
```

**You'll need:** macOS or Linux (WSL and Termux are detected too) · Node ≥ 20
for Lil Buddy himself, 22.19+ for current pi · a [DeepSeek API key][deepseek].
A Nerd Font and a clipboard tool are nice-to-haves; he copes without either.

Full walkthrough, options and uninstall:
[docs/getting-started.md](docs/getting-started.md).

## Keys

**While he works**

| Key | Does |
|---|---|
| `Esc` / `Ctrl+C` | Stand him down |
| `y` / anything else | Allow / deny a command he's asked to run |
| any other key | Poke him. He won't like it. |

**While the scratchpad is open**

| Key | Does |
|---|---|
| `⏎` / `Esc` / `q` | Dismiss, back to your shell |
| `Ctrl+R` / `r` | Run the command in this shell, history included |
| `Ctrl+Y` / `c` / `y` | Copy it |
| `Ctrl+E` | Put it on your prompt to edit |
| anything else | Start typing a follow-up question |

In WezTerm on macOS, `⌘⏎` and `⌘C` work too
([docs/configuration.md](docs/configuration.md#wezterm-chords)).

## More things he does

- **`lil` on its own** opens an input line — no shell quoting to fight. In
  zsh, `lil what does *.log match?` just works anyway.
- **"What does this error mean?"** Your clipboard and terminal scrollback are
  snapshotted the moment you hit Enter; he reads them only if the question
  needs them.
- **Follow-ups** keep the same conversation. A new command shelves the old
  box (`SHELVED`), so it's always clear which one is live.
- **Pipes are plain.** `lil '…' | cat` prints clean, uncoloured text and
  never waits on a keypress.
- **He keeps himself current.** A git checkout fast-forwards itself in the
  background, at most once a day. Forward only; it never touches local changes.
- **He stays out of your pi.** His config lives in this repo's `pi/`
  directory. Your own `~/.pi/agent` is never read or written.
- **He mutters.** After a couple of seconds on one stage he starts rotating
  through a pool of idle sayings. Fair warning: they are *extremely* not safe
  for work. The answers themselves are perfectly civil.

<p align="center"><img src="assets/doctor.png" alt="lil --doctor on a machine that isn't set up yet: a worried robot beside a checklist and a list of one-line fixes" width="760"></p>

<p align="center"><sub><code>lil --doctor</code> on a machine that isn't set up yet. He's not happy about it either.</sub></p>

## Documentation

| | |
|---|---|
| [Getting started](docs/getting-started.md) | Requirements, install options, what the installer touches, uninstall |
| [Using Lil Buddy](docs/usage.md) | Asking, the panel, the scratchpad, follow-ups, pipes, demos, exit codes |
| [Configuration](docs/configuration.md) | Every environment variable, the cache directory, model, persona, sayings, updates |
| [Safety model](docs/safety.md) | What he can and can't do, the probe guard, approvals, what leaves your machine |
| [Architecture](docs/architecture.md) | How the pieces fit: engine, pi, event stream, renderer, the shell handoff |
| [Troubleshooting](docs/troubleshooting.md) | When the vault link drops |
| [Development](docs/development.md) | Tests, the frozen answer screen, extending the guard, conventions |

## Under the hood, briefly

```
lil "…"            a ~40-line shell function (zsh / bash / fish)
  └─ node src/cli.mjs          the engine: plain ESM, zero npm dependencies
       ├─ snapshot clipboard + scrollback, fingerprint the machine, map the setup
       ├─ pi --mode json  →  DeepSeek V4 Flash  →  pi/SYSTEM.md persona
       │      tools: read · probe (guarded) · read_clipboard · read_terminal · local_map
       ├─ JSON events → live panel;  text → answer, rendered line by line
       ├─ the last ```lilcmd block is held back for the scratchpad
       └─ RUN / EDIT → written to a handoff file → your shell evals it
```

The engine is a child process, and a child can't `cd` your shell or see your
aliases — so RUN is a handoff: the engine writes the order to a temp file and
exits, and the shell function carries it out. That one trick is why the
command runs as if you'd typed it. The rest is in
[docs/architecture.md](docs/architecture.md).

## Tests

```sh
npm test
```

Renderer parity against golden files, the pi event contract, the shell
integrations, the installer and the probe guard — all headless, no key needed.

## Uninstall

```sh
sh install.sh --uninstall
```

Removes the shell integrations and the launcher. The checkout and
`~/.cache/lil/` are left for you to delete.

## License

MIT — see [LICENSE](LICENSE).

<p align="center"><sub>Remember: a clean <code>$PATH</code> is a happy <code>$PATH</code>!</sub></p>

[pi]: https://github.com/earendil-works/pi
[deepseek]: https://platform.deepseek.com/
