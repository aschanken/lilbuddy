# Architecture

Lil Buddy is three small things stacked on one big one:

| Layer | Where | Job |
|---|---|---|
| Shell function | `shell/lil.{zsh,bash,fish}` | Start the engine; carry out RUN and EDIT in your shell |
| Engine | `src/` | Everything you see: snapshots, the panel, rendering, the scratchpad |
| pi config | `pi/` | Persona, model, the tools the model is allowed to have |
| [pi] | installed separately | The agent loop and the conversation with DeepSeek |

The engine is plain ESM with **zero npm dependencies**. That is a rule, not
an accident: `install.sh` assumes there is nothing to `npm install`, and Node
is guaranteed to be present because pi needs it.

## One invocation

```mermaid
sequenceDiagram
    autonumber
    participant S as Your shell
    participant E as Engine (node)
    participant P as pi
    participant M as DeepSeek

    S->>E: lil how do I …  (LIL_HANDOFF=tmpfile)
    E->>E: snapshot clipboard + scrollback, fingerprint
    E->>P: spawn pi --mode json … "question"
    P->>M: persona + fingerprint + question
    M-->>P: reasoning, tool calls, text
    P-->>E: JSONL events on stdout
    E->>E: panel ← events · answer ← text
    Note over E: panel powers off, scratchpad opens
    E->>S: writes "run\n<cmd>" to the handoff file, exits
    S->>S: eval "<cmd>" (history, aliases, cwd)
```

In words:

1. **`cli.mjs`** parses the first argument (`--demo`, `--doctor`, `--update`,
   `--help`, `--version`); otherwise everything is the question. It creates
   an `App`.
2. **`App.run()`** deletes the previous session file, runs a preflight (is pi
   there? is the key set?), shows any pending update notice, and may start
   the detached daily update check.
3. **`App.turn()`** takes the snapshots and fingerprint, starts pi, and runs
   a 30 fps loop that feeds events to the panel and reveals answer lines.
4. When pi exits, the panel signs off and powers down, and the turn resolves
   to the raw answer and the extracted command.
5. **`App.scratchpad()`** waits for a key. A follow-up loops back to step 3
   with the same session. RUN or EDIT writes the handoff and exits.

## Module map

```
src/
├─ cli.mjs        entry point; flags; exit codes
├─ app.mjs        one invocation: turn → scratchpad → handoff; the line editor
├─ pi.mjs         spawn pi; EventTranslator; replay() for demos
├─ platform.mjs   OS detection, clipboard, scrollback capture, fingerprint, Nerd Font
├─ render.mjs     Markdown → ANSI (Renderer, AnswerStream), scratchpad box, legend
├─ lilcmd.mjs     the answer contract: find the command block; destructive patterns
├─ demo.mjs       scripted event timelines for --demo
├─ doctor.mjs     --doctor
├─ sayings.mjs    the sayings pool and its background refresh
├─ update.mjs     the forward-only self-update
└─ ui/
   ├─ ansi.mjs    palettes, width-aware string helpers
   ├─ term.mjs    Live (redrawable region) and Keys (raw key reader)
   ├─ panel.mjs   the live panel and the header
   ├─ sprite.mjs  Lil Buddy: pixels, poses, moods, tint
   └─ decrypt.mjs the decryption-line animation

pi/
├─ SYSTEM.md               persona + answer contract
├─ settings.json           default provider / model / thinking level
├─ models.json             the DeepSeek provider, models, prices
├─ probe-guard.ts          the read-only guard (pure, unit-tested)
└─ extensions/
   └─ lil-context.ts       read_clipboard, read_terminal, probe; pins the tool set
```

## Design decisions

### The engine is a subprocess, so "run" is a handoff

RUN has to execute in your interactive shell — your aliases, your `cd`, your
history. A child process can't do any of that. So:

- the shell function creates a temp file and passes it as `LIL_HANDOFF`;
- on RUN or EDIT the engine writes `run\n<cmd>` or `edit\n<cmd>` there and
  exits;
- the function reads the file, deletes it, and either `eval`s the command
  (after adding it to history) or puts it on the prompt.

The shell functions are kept tiny and — in zsh — free of `emulate -L`,
because the command must run under *your* options, not a sanitised set. Their
local variables are prefixed `_lil_` because the `eval`'d command can see
them.

Without a handoff file (the bare `bin/lil` launcher), RUN falls back to
`$SHELL -c`.

### Everything animated is transient

`Live` (`src/ui/term.mjs`) manages a redrawable region at the bottom of the
scrollback. Two operations matter:

- `draw(lines)` replaces the region;
- `commit(permanent, lines)` prints lines *above* the region, where they
  become ordinary output, then redraws the region.

The panel lives in the region and is gone before the prompt returns. Answer
lines are committed. Two rules keep the cursor arithmetic honest:

- **every live line is clipped to the terminal width** — a wrapped line would
  occupy two rows and break the "move up N" calculation;
- frames are wrapped in synchronized-output escapes so a redraw never
  flickers.

### The panel shows real events only

Mood, speech, ticker, tool rows and the pulse are all driven by pi's JSON
stream. There are no timers that fake progress. The only time-driven
behaviours are cosmetic and honest about it: blinking, the sayings dwell, and
`[HEAVY LOAD]`, which is literally "this has taken a while".

### The answer screen is frozen

`tests/golden/*.ans` were produced by the original zsh implementation.
`render()` and `AnswerStream` must reproduce them **byte for byte**,
including one quirk: empty source lines are dropped (zsh's `"${(f)text}"`
does that), which is why paragraphs sit flush.

The deliberate deviations are listed at the top of `src/render.mjs`, each
with its own test: styled spans that survive a wrap, tables, blank lines kept
inside code fences, and so on.

Two palettes follow from this:

| Palette | Used for | Why |
|---|---|---|
| `PAL` — fixed 256-colour escapes | The answer screen, only | Bytes must match the goldens |
| `rgb()` / `mix()` — truecolor | The transient panel | Smooth phosphor fades; degrades to the nearest 256 colour |

### Snapshot at invocation

Clipboard and scrollback are captured *before* pi starts and written to
`clip.txt` and `term.txt`. The extension's tools only read those files. There
is no live capture inside pi — otherwise the model would see Lil Buddy's own
panel instead of your terminal.

### Isolation

pi is always run with `PI_CODING_AGENT_DIR=<checkout>/pi`. Lil Buddy's
persona, model and extension never leak into your own pi setup, and nothing
is ever written to `~/.pi/agent`.

## The pi invocation

```
PI_CODING_AGENT_DIR=<checkout>/pi  LIL_RUNTIME=…  LIL_ASK_DIR=…
pi --mode json -nc
   --exclude-tools bash,edit,write
   --session <runtime>/session
   --append-system-prompt "<fingerprint>"
   "<question>"                                    stdin: closed
```

Each detail is load-bearing:

| Detail | Why |
|---|---|
| `--mode json` | pi emits one JSON event per line on stdout |
| stdin closed | In json mode pi blocks forever on an open, non-tty stdin |
| split on LF only | Not `readline`: it also splits on Unicode separators that are legal inside JSON strings |
| prompt is a bare positional | pi 0.82 rejects a `--` separator. A question starting with `-` gets a leading space instead. |
| `--session` | Follow-ups reuse the file; it is deleted at the start of each invocation |
| cwd is the runtime directory | pi's own droppings stay out of your working directory |

Raw stdout and stderr are also teed to `last.out` and `last.err` for
debugging.

## The event stream

`EventTranslator` (`src/pi.mjs`) reduces pi's events to the handful the UI
cares about:

| pi event | Becomes | Drives |
|---|---|---|
| `message_start` (assistant) | `response` | Banks the token count for a new model call |
| `message_update` → `thinking_*` | `stage: thinking`, `thinking` | Mood, thought ticker, pulse |
| `message_update` → `text_delta` | `stage: writing`, `text` | The answer, pulse |
| `message_update` → `text_start` | `text_break` | A line break between text blocks |
| `message_update` → `toolcall_start` | `stage: tool:<name>` | The speech line |
| `message_update.usage` | `usage` | Live token count |
| `tool_execution_start` / `_end` | `tool_start` / `tool_end` | Tool rows; `blocked` and `denied` are read from the result text |
| `message_end.usage` | `spend` | The usage meter (tokens and cost) |
| `message_end` with `stopReason: error` | failure text | The error line |
| `auto_retry_start` | `retry` | `LINK DROPPED — RETRY n/m` |
| `agent_end`, `agent_settled` | `stage: done` | End of turn |

If a provider never streams text deltas, the full text is recovered from
`agent_end.messages`.

`replay()` feeds a scripted timeline through the *same* translator. That is
all `--demo` is, which is why a demo exercises the real renderer and UI.

## The answer contract

The persona must end an answer with **at most one** fenced block tagged
`lilcmd`, and nothing after it:

````
```lilcmd
ss -ltnp 'sport = :8080'
```
````

`lilcmd.mjs` takes the **last** such block as the command and strips it from
the displayed answer. It also accepts `<lilcmd>…</lilcmd>` tags, multi-line
or on a single line, because the model emits them in the wild regardless of
instructions.

While streaming, `AnswerStream` holds a block back the moment it sees an
opening marker, so the command never flashes up as part of the prose. If the
block turns out not to be the last one, it is released and rendered as an
ordinary code block.

The contract has two sides — `pi/SYSTEM.md` and `src/lilcmd.mjs`. Change one,
change both.

## The fingerprint

`fingerprint()` in `platform.mjs` builds a short text block and caches it in
`fingerprint.txt` for 24 hours (or until you invoke `lil` from a different
shell). For example:

```
## ENVIRONMENT FINGERPRINT (auto-generated; trust these versions)
os: Ubuntu 24.04.1 LTS
arch: x86_64
kernel: Linux 6.8.0-45-generic
shell: zsh 5.9
userland: ls (GNU coreutils) 9.4
tmux: 3.4
terminal: WezTerm
pkgmgr: apt 2.7.14 (amd64)
init: systemd 255 (255.4-1ubuntu8.4)
session: wayland (GNOME)
clipboard: wl-clipboard
node: v22.19.0
python3: Python 3.12.3
git: git version 2.43.0
bun:
```

It is passed with `--append-system-prompt`, and the persona is told to obey
it: this package manager, this shell's syntax, BSD versus GNU flags, launchd
versus systemd.

## Approvals

The probe tool can't prompt — pi's stdin is closed — so approval is a file
handshake between the tool (inside pi) and the engine:

```mermaid
sequenceDiagram
    participant T as probe tool (in pi)
    participant D as $LIL_ASK_DIR
    participant E as Engine
    participant H as You

    T->>D: write <id>.req  {id, command}
    E->>D: poll (every ~120 ms)
    E->>H: show the command, wait
    H->>E: y  (or anything else)
    E->>D: write <id>.ans  "yes" | "no"
    T->>D: read <id>.ans, delete both
    Note over T: approved → run · else DENIED
```

`LIL_ASK_DIR` is only set when someone can answer (interactive terminal,
motion on, not a demo). Without it the tool reports the request as
unavailable and the probe is blocked. The time you spend deciding is added
back to the run's deadline.

See [Safety model](safety.md) for the guard itself.

## The usage meter

`spend` events carry `message_end.usage` for each assistant message:
`totalTokens` and `cost.total`, where the cost is pi's own figure from the
`cost` table in `pi/models.json`. The engine sums them across the whole
conversation. The panel's live token count is a separate, rougher number and
is never used for the meter.

## Background jobs

Two things happen in detached child processes that are never waited on:

| Job | When | Does |
|---|---|---|
| `sayings.mjs --refresh` | Every 5th run, if a key is set | Asks DeepSeek for five new sayings, rotates the pool. Guarded by a lock directory. |
| `update.mjs --background` | At most daily | `git fetch origin main` then `merge --ff-only`, only on `main` with a clean tree |

Both log to the runtime directory and truncate their logs at 10 kB.

## Compatibility notes

- **pi 0.82.1 through 1.6.1.** The flags relied on (`--mode json`, `-nc`,
  `--exclude-tools`, `--session`, `--append-system-prompt`) and
  `PI_CODING_AGENT_DIR` exist in both. Check any new flag against the oldest
  version before using it.
- **Kitty keyboard protocol is not used.** It isn't reliable inside tmux.
  `⌘` chords are resolved by the terminal (the WezTerm snippet) into the same
  bytes as `Ctrl+R` and `Ctrl+Y`.
- **Three shells.** zsh on macOS, bash on most Linux, fish anywhere. The
  shell tests skip shells that aren't installed.

[pi]: https://github.com/earendil-works/pi
