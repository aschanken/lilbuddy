# Using Lil Buddy

## Asking

```sh
lil how do I find what is listening on port 8080
```

Everything after `lil` is the question. No quotes needed, with two caveats
that belong to your shell rather than to Lil Buddy:

- An apostrophe (`what's`) opens a quote. Write `what is`, or use the input
  line below.
- In bash and fish, glob characters (`*`, `?`) are expanded before `lil` sees
  them. In zsh the function is wrapped in `noglob`, so
  `lil what does *.log match?` works as typed.

### The input line

```sh
lil
```

On its own, `lil` opens an input line under the header. Nothing you type
there passes through the shell, so anything goes.

| Key | Does |
|---|---|
| `⏎` | Ask |
| `Esc` / `Ctrl+C` / `Ctrl+D` | Bail |
| `←` `→` `Home` `End` / `Ctrl+A` `Ctrl+E` | Move |
| `Ctrl+U` / `Ctrl+K` | Delete to the start / end of the line |
| `Ctrl+W` | Delete the previous word |
| `↑` `↓` | Recall earlier questions from this conversation |
| paste | Bracketed paste is supported; newlines become spaces |

The same editor is used for follow-up questions.

### Flags

Only the *first* argument is ever treated as a flag, so
`lil what does -l do in ls` needs no escaping.

| Command | Does |
|---|---|
| `lil --demo [name]` | Play a scripted run. No pi, no key, no network. |
| `lil --doctor` | Check this machine ([details](getting-started.md#check-the-machine)) |
| `lil --update` | Update the checkout now |
| `lil --map` | Show what he knows about your setup ([details](#what-he-knows-about-your-setup)) |
| `lil --map --raw` | Print exactly the map text that goes to the model |
| `lil --note <fact>` | Teach him something about your setup; bare `--note` opens your notes in `$EDITOR` |
| `lil --version`, `-V` | Print the version |
| `lil --help`, `-h` | Print a summary |
| `lil -- --weird question` | Treat everything after `--` as the question |

## The panel

<p align="center"><img src="../assets/panel.png" alt="The live panel" width="760"></p>

The panel exists only while the model is working. Every row reports something
real.

**The speech line** (`☢ …`) names the current stage, decrypting out of glyph
junk:

| Message | Stage |
|---|---|
| `ESTABLISHING VAULT LINK` | pi has started; nothing back from the model yet |
| `OVERSEER IS THINKING` | Reasoning tokens are arriving |
| `ACCESSING PROBE` (or `CLIPBOARD`, `TERMINAL`, `READ`) | A tool call is in flight |
| `DECRYPTING RESPONSE` | The answer is being written |
| `PERMISSION TO PROCEED, BOSS?` | He's waiting for you to approve a command |
| `LINK DROPPED — RETRY 1/3` | pi is retrying a failed request |
| `TRANSMISSION COMPLETE` / `LINK SEVERED` | Finished / failed |
| `… [HEAVY LOAD]` | The run has passed 25 seconds |

Once a stage message has locked and sat for two seconds, a line from the
[sayings pool](configuration.md#sayings) takes its place until the stage
changes.

**The thought ticker** (`┊ …`) is the model's reasoning as it is generated.
It fades out about 2.5 seconds after the last reasoning token.

**Tool rows** (`▸ …`) show the last two tool calls:

| Row ends with | Meaning |
|---|---|
| a spinner | Running |
| `✓ 340ms` | Finished, and how long it took |
| `✗ BLOCKED` | The read-only guard refused it |
| `✗ DENIED` | You said no |
| `✗ failed` | The tool returned an error |

**The meter** is a pulse of streamed characters, the elapsed time, a token
count and the model. The live token count is an estimate (about four
characters per token) until the provider reports real usage. The figure under
the answer, described below, is the accurate one.

### Moods

| When | He |
|---|---|
| Starting up | Powers on like a CRT, eyes opening |
| Thinking | Looks up and around, taps a foot, antenna sparking |
| Running a tool | Sweeps a visor back and forth |
| Writing | Smiles and talks |
| Waiting on you, or just blocked | Stares, wide amber eyes |
| Poked | Flinches, then squints at you |
| Past 25 seconds | Squints, fidgets, antenna goes red |
| Done | Winks, then grins |
| Failed | X-eyes |

### Keys while he works

| Key | Does |
|---|---|
| `Esc` / `Ctrl+C` | Stand him down. Nothing is sent to your shell. |
| any other key | Poke him |

When he asks to run a command:

<p align="center"><img src="../assets/ask.png" alt="An approval request above the panel" width="760"></p>

| Key | Does |
|---|---|
| `y` | Allow that exact command, once |
| `n`, `q`, `Esc`, `⏎` | Deny it; he carries on without it |
| `Ctrl+C` | Deny it and stand him down |

Only an explicit `y` lets a command through. If you don't answer within 90
seconds it counts as a no. Time you spend deciding is not counted against the
run's timeout. More in [Safety model](safety.md#approvals).

### Compact mode and no motion

<p align="center"><img src="../assets/compact.png" alt="Compact mode: a single decrypting line under the header" width="760"></p>

Under 64 columns or 14 rows — or with `LIL_MOTION=compact` — the panel
collapses to its speech line. With `LIL_MOTION=off`, on a dumb terminal, or
when output is piped, there is no animation at all and the answer is printed
when it's complete.

## The answer

<p align="center"><img src="../assets/concept.png" alt="A conceptual answer with a header, bold and italic text, bullets and a code block" width="760"></p>

Answers are Markdown rendered for the terminal: headers, **bold**, *italic*,
`inline code`, bullets, numbered lists, fenced code and tables.

<p align="center"><img src="../assets/table.png" alt="A table answer with coloured cells" width="760"></p>

A table cell that is only a colour name ("bold blue", "magenta / purple") is
shown in that colour.

Each line decrypts in as the model writes it. When the answer is complete the
panel powers off and what remains is ordinary scrollback.

## The scratchpad

<p align="center"><img src="../assets/answer.png" alt="The scratchpad" width="760"></p>

When an answer resolves to a runnable command, the command is lifted out of
the answer and offered in a box. Conceptual answers get no box, only the
legend.

| Key | Does |
|---|---|
| `⏎` / `Esc` / `Ctrl+C` / `Ctrl+D` | Dismiss |
| `q` | Dismiss, when there is a command (otherwise it starts a follow-up, like any letter) |
| `Ctrl+R` / `r` | Run |
| `Ctrl+Y` / `c` / `y` | Copy |
| `Ctrl+E` | Edit |
| any other character, or a paste | Begin a follow-up question |

**Run** executes the command in the shell you called `lil` from: your
aliases and functions are available, a `cd` sticks, and the command goes into
your history as though you had typed it. If you called the bare
`~/.local/bin/lil` launcher instead of the shell function, RUN falls back to
`$SHELL -c`, a child shell with none of that.

**Copy** uses the first clipboard tool that works (`pbcopy`, `wl-copy`,
`xclip`, `xsel`, `termux-clipboard-set`, `win32yank.exe`, `clip.exe`). Over
SSH, or with no tool at all, it sends OSC 52 so the text lands on the
clipboard of the terminal you are sitting at.

**Edit** puts the command where you can change it:

| Shell | Behaviour |
|---|---|
| zsh | On your next prompt, ready to edit |
| fish | On your prompt; older fish versions edit it in place instead |
| bash 4+ | Edited in place with readline, then run and added to history |
| bash 3 (stock macOS), bare launcher | Not offered |

**The box's stamp** tells you its state:

| Stamp | Meaning |
|---|---|
| `AWAITING ORDERS` | Waiting for a key |
| `⚠ THIS ONE BITES` | Waiting, and the command is destructive |
| `PRESS RUN AGAIN TO CONFIRM` | First RUN tap on a destructive command |
| `EXECUTING` | Handed to your shell |
| `COPIED` / `COPY FAILED` | |
| `ON YOUR PROMPT` | Handed over for editing |
| `SHELVED` | Replaced by a follow-up |
| `DISMISSED` | |

### Destructive commands

<p align="center"><img src="../assets/danger.png" alt="A destructive command in a red box" width="760"></p>

Commands matching a list of destructive patterns — `rm -rf`, `dd of=`,
`mkfs`, recursive `chmod`/`chown`, `kill -9`, `git reset --hard`,
`git push --force`, `curl … | sh`, and friends — get a red box and need RUN
pressed twice. The first tap arms it; four seconds later it disarms by
itself.

This is a seatbelt, not a lock. Nothing is blocked, and copy and edit work as
usual. The full list is in [Safety model](safety.md#the-second-tap).

### The usage meter

When there is room, the legend ends with what the conversation has used:

```
4,150 tok  $0.0007
```

Tokens and cost are summed over every model call in the conversation,
follow-ups included. They are pi's own per-call figures, priced from the
`cost` table in `pi/models.json` — not the panel's live estimate. One answer
is usually more than one call: each probe is a round trip, and each round
trip resends the context. Scripted demos make no model calls, so they show no
meter.

## Follow-ups

With the scratchpad open, just start typing. The first character opens the
input line, the old box is stamped `SHELVED`, and the new question goes to
the same pi session — he remembers what you were talking about.

Each `lil` invocation starts a fresh conversation. Nothing carries over
between invocations.

## Context: "this error", "what I just copied"

The moment you press Enter, before pi starts, the engine saves:

- your **clipboard**, and
- the last 200 lines of your **terminal scrollback**, if it can get them:
  inside tmux, WezTerm, kitty (with remote control enabled) or zellij.

The model reads a snapshot only when your question refers to it. Because the
snapshot is taken first, he sees *your* terminal, not his own output.

```sh
lil why did that fail
```

## What he knows about your setup

Every question carries a **local map** of your machine — not where things
*usually* live, but where yours *actually* do:

```sh
lil --map
```

<p align="center"><img src="../assets/map.png" alt="The local map" width="760"></p>

| He knows | How he knows |
|---|---|
| Which config file each tool really loads, in its own lookup order | Each tool's resolution rules, run against your disk: `$ZDOTDIR`, `$XDG_CONFIG_HOME`, `WEZTERM_CONFIG_FILE`, `~/.tmux.conf` *and* `~/.config/tmux/tmux.conf` (tmux loads both) … |
| What those files pull in | `source`, `source-file`, ssh `Include`, kitty `include`, ghostty `config-file`, git `include`/`includeIf`, followed a few levels deep |
| Where an edit belongs | A symlink into a dotfiles repo (and which GNU stow package), a chezmoi source file, a yadm or bare-repo checkout, a read-only `/nix/store` file and the nix config that owns it |
| How you lay things out | Which file holds your aliases, your PATH edits, your exports; which shell hooks are live (starship, zoxide, mise, fzf…); oh-my-zsh, antidote, fisher… |
| How a change takes effect | `exec zsh`, `tmux source-file …`, "reloads on save", `swaymsg reload`, `home-manager switch` |
| Your live shell | Your aliases, functions and fish abbreviations — and which ones **shadow a real command** (`ls → eza`, `rm → rm -i`), because RUN executes through them |
| Where you're standing | The project in the current directory: its runner (pnpm, just, make, cargo, gradle…), scripts and targets, pinned versions, an active venv, the git branch |
| The rest of your setup | Dotfiles repos, code and download directories, your own PATH dirs, runtime managers, a Brewfile, user services, the tmux server's live prefix and plugins, installed tools |

So "turn on mouse mode in tmux" gets a command that edits
`~/dotfiles/tmux/.config/tmux/tmux.conf` — the file your symlink points at —
only if the line isn't there already, then reloads every file tmux loads. And
"run the tests" in a pnpm project is `pnpm test`, not a guess.

The map is cheap. It is cached, and rebuilt the moment any file it looked at
changes — including files that didn't exist yet. A summary (typically
600–1,200 tokens) rides with each question, worded identically run to run so
the provider's prompt cache absorbs it; the full detail (every alias
definition, every ssh host, every path checked) is fetched by the model only
when it needs it.

### Teaching him

Some things aren't on disk. Tell him once:

```sh
lil --note "the NAS is nas.lan; restic backs it up at 3am"
lil --note     # edit the notes in $EDITOR
```

Notes live in `~/.config/lil/notes.md`, go with every question, and outrank
the map. Tell *him* a lasting fact mid-conversation and he'll hand you the
`lil --note …` command to keep it.

### What it doesn't send

Paths only ever leave as `~/…`, so your username and home path don't.
Alias definitions are scrubbed of tokens, credentials in URLs and long
opaque strings. Git identity (`user.*`), file contents and cloud-drive
account names are never included. `LIL_MAP=0` turns the map off (notes still
go); `LIL_MAP_SKIP=ssh,aliases,here` drops sections. See
[configuration](configuration.md#the-local-map).

## Pipes and scripts

```sh
lil 'what does lsof -i do, one liner' < /dev/null | cat
```

When stdout is not a terminal:

- output is plain text, no colour (`FORCE_COLOR=1` overrides);
- there is no panel and no waiting on keys;
- a command, if any, is printed in its box after the answer;
- a probe that would need your approval is blocked instead.

## Demos

```sh
lil --demo port
```

| Name | Shows |
|---|---|
| `port` | Thinking, a probe, then a command in the scratchpad (the default) |
| `concept` | A conceptual answer with no command |
| `danger` | A destructive command and the red box |
| `blocked` | The guard refusing a probe |
| `error` | A failed run |

Demos replay a scripted event timeline through the same translator, renderer
and UI as a real run. `LIL_DEMO_SPEED=2` plays them at double speed.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Answered; dismissed, copied or edited |
| the command's own | After RUN, `lil` returns whatever the command returned |
| `1` | No question given and no terminal to ask on; unknown demo; `--doctor` found a critical problem; `--update` did not end up current |
| `2` | pi missing, API key missing, the run failed, or it timed out |
| `130` | You stood him down |
| `127` | Node is not on `PATH` (reported by the shell function) |
| `70` | The engine itself crashed. Please open an issue. |
