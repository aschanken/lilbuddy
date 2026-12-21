# Configuration

Lil Buddy has no config file of his own. He is tuned with environment
variables, and his model, persona and prices live in the repo's `pi/`
directory.

## Environment variables

### Tuning

| Variable | Default | Effect |
|---|---|---|
| `LIL_MOTION` | `full` | `full`: the panel. `compact`: a single decrypting line. `off`: no animation; the answer is printed when complete. Compact is automatic under 64 columns or 14 rows; off is automatic when output is piped or `TERM=dumb`. |
| `LIL_RAMP` | phosphor | `classic` brings back the original rainbow ramp on the decrypt line |
| `LIL_PARA_GAP` | off | `1` puts a blank line between paragraphs in answers |
| `LIL_NERD_FONT` | detected | `1` forces the Nerd Font robot glyph in the header, `0` forces the plain `◉` |
| `LIL_TIMEOUT_SECS` | `120` | Stop a run after this many seconds. Time spent waiting for you to approve a command doesn't count. |
| `LIL_HEAVY_SECS` | `25` | When to show `[HEAVY LOAD]` and the red antenna |
| `LIL_AUTO_UPDATE` | on | `0` turns off the daily background update check |
| `LIL_DEMO_SPEED` | `1` | Playback speed for `lil --demo` |
| `LIL_MAP` | on | `0` stops sending the [local map](#the-local-map); your notes still go |
| `LIL_MAP_SKIP` | none | Comma-separated map sections to leave out (see [below](#the-local-map)) |
| `NO_COLOR` | unset | Set (to anything) for no colour at all |
| `FORCE_COLOR`, `CLICOLOR_FORCE` | unset | Keep colour when output is piped |
| `COLORTERM` | from terminal | `truecolor` or `24bit` enables smooth fades in the panel |

Set them in your shell rc, or for one run:

```sh
LIL_MOTION=compact lil how do I list open files
```

### Required

| Variable | Effect |
|---|---|
| `DEEPSEEK_API_KEY` | Your DeepSeek key. Read by pi (through `pi/models.json`) and by the sayings refresh. Lil Buddy refuses to start a run without it. |

### Locations

| Variable | Default | Effect |
|---|---|---|
| `LIL_HOME` | where the shell function lives | The checkout to run. Ignored unless it contains a `pi/` directory. |
| `LIL_RUNTIME` | `${XDG_CACHE_HOME:-~/.cache}/lil` | The runtime directory (below) |
| `LIL_PI_BIN` | `pi` on `PATH`, then `~/.local/bin/pi` | Use a specific pi binary. The tests use this to substitute a stand-in. |

### Internal

Set by the shell function or the engine. Listed so you know what they are
when you see them; don't set them yourself.

| Variable | Set by | Meaning |
|---|---|---|
| `LIL_SHELL` | shell function | `zsh`, `bash` or `fish`: the shell the command will run in. Goes into the fingerprint so answers use that shell's syntax. |
| `LIL_HANDOFF` | shell function | The temp file the engine writes RUN and EDIT orders to. On the way in it carries your aliases and functions (first line `#lil-context`); the engine reads them, then clears the file. |
| `LIL_EDIT` | shell function | `1` when this shell can put a command on the prompt |
| `LIL_ASK_DIR` | engine, for pi | Where the probe tool leaves approval requests. Empty when nobody can answer. |
| `LIL_MAP_FILE` | engine, for pi | This run's map detail for the `local_map` tool. Empty when the map is off or the survey failed. |
| `PI_CODING_AGENT_DIR` | engine, for pi | Always `<checkout>/pi`. This is what keeps him out of your `~/.pi/agent`. |

## The runtime directory

Everything Lil Buddy writes outside the checkout goes to `~/.cache/lil`. All
of it is disposable; deleting the directory costs you nothing but a slightly
slower next run.

| File | What |
|---|---|
| `clip.txt`, `term.txt` | Clipboard and scrollback snapshots from the latest run |
| `fingerprint.txt` | The machine fingerprint. Regenerated when older than 24 hours or when you switch shells. |
| `glyphs` | Cached Nerd Font detection result |
| `session` | The current conversation's pi session. Deleted at the start of every invocation. |
| `last.out`, `last.err` | Raw stdout (the JSON event stream) and stderr of the latest pi run |
| `ask/` | Approval handshake files; exist only for the moment a request is pending |
| `sayings.txt` | The live sayings pool |
| `sayings.uses`, `sayings.log`, `sayings.lock` | Run counter, refresh log and lock for the pool |
| `update.checked`, `update.log`, `update.notice` | Last-check stamp, log, and the pending "you were updated" line |
| `map.json` | The cached survey, with the signature of every path it looked at |
| `map.txt` | The map text sent with the latest question (`lil --map --raw`) |
| `map.full.txt` | The full detail from the latest survey (absent with `LIL_MAP=0`) |
| `map.full.<pid>.txt` | The copy one run hands to its `local_map` tool; deleted when that `lil` exits |
| `map.err` | Why the latest survey failed, if it did (the question still went) |

To see exactly what he knows about your machine:

```sh
cat ~/.cache/lil/fingerprint.txt
```

To force a fresh fingerprint (say, right after installing a new package
manager):

```sh
rm ~/.cache/lil/fingerprint.txt
```

## The local map

`lil --map` shows what he knows about your setup; `lil --map --raw` prints
the exact text sent. How it's built is in
[architecture](architecture.md#the-local-map).

It needs no tending. The survey reruns by itself when any file it looked at
changes (or appears), when a directory on your `PATH` changes, when Lil
Buddy itself is updated, and at least daily.

**Sections** you can leave out with `LIL_MAP_SKIP` (comma-separated):

| Name | What |
|---|---|
| `dotfiles` | Dotfiles repos and managers |
| `places` | Code, download and document directories, cloud drives, Obsidian vaults |
| `path` | Your own directories on `PATH` |
| `shell` | Startup files, what they source, where you keep what |
| any tool id | `tmux`, `wezterm`, `kitty`, `ghostty`, `nvim`, `starship`, `ssh`, `hyprland`, … (`src/map/targets.mjs`) |
| `git`, `kube` | Global git config; kubectl's current context |
| `runtimes`, `packages`, `services`, `tools` | Version managers, Homebrew/Brewfile, user services, installed CLIs |
| `aliases` | Your live aliases, functions and abbreviations |
| `here` | The current directory's project |
| `notes` | Your notes |

**Notes** live in `${XDG_CONFIG_HOME:-~/.config}/lil/notes.md` — plain
Markdown, one fact per line, at most 4,000 characters sent. `lil --note
<fact>` appends; `lil --note` opens the file in `$VISUAL`/`$EDITOR`.

**Adding a tool** is one entry in the `TARGETS` table in
`src/map/targets.mjs`: its candidate paths in the tool's own lookup order,
whether the first or every existing file loads, its include syntax, and how a
change is applied.

## The model

`pi/settings.json` picks the model:

```json
{
  "defaultProvider": "deepseek",
  "defaultModel": "deepseek-v4-flash",
  "defaultThinkingLevel": "high"
}
```

`pi/models.json` defines the provider, the models and their prices. Two are
defined:

| Model | Input | Cached input | Output |
|---|---|---|---|
| `deepseek-v4-flash` (default) | $0.14 | $0.0028 | $0.28 |
| `deepseek-v4-pro` | $0.435 | $0.003625 | $0.87 |

Prices are US dollars per million tokens, as written in the file. They are
what the [usage meter](usage.md#the-usage-meter) is computed from, so if
DeepSeek changes its prices, that table is the thing to update.

Things to know before editing:

- **`apiKey` must stay `"$DEEPSEEK_API_KEY"`.** That form tells pi to read
  the environment. Never put a literal key in the file — it is tracked by
  git.
- **Thinking level must be `high` or `max`.** These models offer nothing
  lower, and pi rejects a lower setting.
- **Editing tracked files pauses self-update.** The updater skips a checkout
  with local changes. That is deliberate; see [Updates](#updates).

To try the bigger model, change `defaultModel` to `deepseek-v4-pro`.

## The persona

`pi/SYSTEM.md` is his entire personality and the answer contract: the voice,
the ground rules ("you LOOK, the human ACTS"), when to use each tool, and the
strict output format that the engine parses.

You can edit the voice freely. Be careful with the *Answer format* section:
the engine depends on the answer ending with at most one fenced `lilcmd`
block. If you change that contract, `src/lilcmd.mjs` has to change with it.

## Sayings

While he works, a stage message that has sat for two seconds is replaced by a
random line from the sayings pool.

- The pool is `~/.cache/lil/sayings.txt`, seeded on first run from the
  repo's `sayings.txt`.
- Every fifth run, a detached background process asks DeepSeek for five new
  lines, drops the five oldest and appends the new ones. The pool never
  grows. The process is never waited on and fails silently into
  `sayings.log`.

**The register is deliberately vulgar** — a profane, fed-up vault operator.
It is confined to this one rotating line; answers are unaffected. There is no
switch for it yet. If it isn't for you:

- `LIL_MOTION=off` shows no panel, so no sayings.
- You can replace the lines in `~/.cache/lil/sayings.txt`, but the refresh
  will rotate profane ones back in, five at a time. Changing the register for
  good means editing `SAYINGS_PROMPT` in `src/sayings.mjs` and the seed
  `sayings.txt`.

## Updates

A git checkout keeps itself current.

- At most once a day, a `lil` run starts a detached process that fetches
  `origin/main` and fast-forwards the checkout.
- It is never waited on, so it cannot slow an answer down.
- The run *after* an update ends with one grey line saying what changed.

It only ever moves forward. It is skipped — and the reason logged — when:

- the code is not a git checkout (re-run `install.sh` to update instead);
- you are on a branch other than `main`;
- any tracked file is modified.

It never merges, rebases, resets, stashes or checks anything out.

| | |
|---|---|
| Update now | `lil --update` |
| Turn the background check off | `LIL_AUTO_UPDATE=0` |
| See what happened | `~/.cache/lil/update.log` |

## WezTerm chords

`Ctrl+R` and `Ctrl+Y` work in every terminal. In WezTerm you can also have
`⌘⏎` run and `⌘C` copy while the scratchpad is open.

Paste the two entries from
[`integrations/wezterm-lil.lua`](../integrations/wezterm-lil.lua) into the
`keys` table of your `wezterm.lua`. They check a user variable,
`LIL_SCRATCHPAD`, that the engine sets while the scratchpad is open, so the
chords behave normally the rest of the time (fullscreen toggle, clipboard
copy).

- **Inside tmux** the variable has to pass through to WezTerm:

  ```
  set -g allow-passthrough on
  ```

  `lil --doctor` checks this.
- **On Linux** `⌘` is the Super key, which most desktops keep for themselves.
  Swap `mods = 'CMD'` for `mods = 'CTRL|SHIFT'` in both entries.
- The legend under the scratchpad advertises the chords on macOS only.
