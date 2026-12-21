# Development

Lil Buddy is small on purpose. Read [Architecture](architecture.md) first;
`CLAUDE.md` at the repo root is the condensed version of the same ground
rules.

## Setup

```sh
git clone https://github.com/aschanken/lilbuddy
```

```sh
cd lilbuddy && npm test
```

There is nothing to install. The engine needs Node ≥ 20 and no packages, and
**it must stay that way**: `install.sh` assumes there is nothing to
`npm install`. The probe-guard tests import TypeScript directly, which needs
Node 22.18+ (type stripping).

To run your working copy without installing it:

```sh
node src/cli.mjs --demo port
```

Or source the shell function straight from the checkout:

```sh
source shell/lil.zsh
```

## Tests

```sh
npm test
```

Everything runs headless: no API key, no network, no real pi.

| File | Covers |
|---|---|
| `render.test.mjs` | The answer screen against `tests/golden/`, whole and streamed a few characters at a time; each deliberate deviation |
| `lilcmd.test.mjs` | Finding the command block; fences and tags; destructive patterns |
| `pi.test.mjs` | The stage machine and the contract with the pi binary, against `fake-pi.mjs` |
| `app.test.mjs` | Whole invocations of the CLI: piped output, preflight, failures, demos |
| `probe-guard.test.mjs` | The verdict table for the read-only guard |
| `shells.test.mjs` | The zsh / bash / fish functions, the launcher, and `install.sh` |
| `platform.test.mjs` | Fingerprint caching, OSC 52, the WezTerm user variable, the sayings pool, width helpers |
| `decrypt.test.mjs` | The structure of the decryption line |
| `update.test.mjs` | Self-update, against real throwaway git repos |

The guard table runs on its own, too:

```sh
node tests/probe-guard.test.mjs
```

Shell tests skip shells that aren't installed. One caveat: the installer test
that wires "zsh, bash and fish" assumes all three are present, and fails on a
machine without zsh.

### The stand-in pi

`tests/fake-pi.mjs` replays a JSONL fixture on stdout the way `pi --mode
json` would. Point the engine at it with `LIL_PI_BIN`.

| Variable | Effect |
|---|---|
| `FAKE_PI_SCRIPT` | The fixture to replay (default `tests/fixtures/pi-run.jsonl`) |
| `FAKE_PI_DELAY` | Milliseconds between records |
| `FAKE_PI_ARGS_OUT` | Write the argv and relevant environment here as JSON |
| `FAKE_PI_EXIT` | Exit code |
| `FAKE_PI_STDERR` | Text to print on stderr |

```sh
LIL_PI_BIN=$PWD/tests/fake-pi.mjs DEEPSEEK_API_KEY=x node src/cli.mjs anything | cat
```

### Checking the UI by hand

```sh
lil --demo port
```

```sh
lil --demo danger ; lil --demo blocked ; lil --demo error
```

```sh
LIL_MOTION=compact lil --demo port
```

```sh
lil 'what does lsof -i do, one liner' < /dev/null | cat
```

Interactive keys can be exercised headlessly by driving the CLI in a pty and
sending `r`, `c`, `\x05`, `Esc`. Two things can only be verified by a human:
the WezTerm `⌘` chords, and real clipboard managers. Report those as
"implemented, unverified interactively" unless you actually tried them.

## Rules that aren't negotiable

1. **Never re-enable `bash`, `edit` or `write`.** Not in `pi.mjs`, not in
   the extension.
2. **A probe is "ask" unless proven read-only.** See below.
3. **The answer screen is frozen.** `render()` and `AnswerStream` must
   reproduce `tests/golden/*.ans` byte for byte. Don't regenerate the goldens
   to make a change pass. A deliberate deviation gets listed at the top of
   `src/render.mjs` and gets its own test.
4. **The answer screen uses only `PAL`.** Truecolor is for the transient
   panel.
5. **The panel shows real events only.** No timers that fake progress.
6. **Every live line is clipped to the terminal width.**
7. **No npm dependencies.**
8. **Never write to `~/.pi/agent`.** Never commit a literal API key;
   `apiKey` in `pi/models.json` stays `"$DEEPSEEK_API_KEY"`.
9. **Self-update stays forward-only.** No reset, rebase, stash or checkout.
10. **Shell functions stay tiny**, and the zsh one stays free of
    `emulate -L`.

## Common changes

### Extending the probe allowlist

1. Add the command to `ALLOWLIST` in `pi/probe-guard.ts`.
2. Work out every way it can write, change state, hang, or run another
   program: flags, subcommands, output files, pagers, `--exec`-style hooks.
3. Narrow it — with `SUBCMD` (an allowed set of subcommands), `DENY_FLAGS`
   (a pattern of forbidden flags), or a `case` in `guardProbe()`.
4. **Add a case to `tests/probe-guard.test.mjs` for every one of those
   ways**, and for the read-only forms that must keep working.

If you can't enumerate how a command writes, it doesn't belong on the list.
"ask" is a perfectly good home for it.

### Changing the answer contract

The contract has two sides. Change `pi/SYSTEM.md` (what the model is told)
and `src/lilcmd.mjs` (what the engine parses) together, and extend
`tests/lilcmd.test.mjs`. `AnswerStream` in `src/render.mjs` holds the block
back during streaming and uses the same patterns.

### Editing the persona

`pi/SYSTEM.md` is taste work. Keep the voice punchy, one gag at most per
answer, and remember the line it already contains: accuracy outranks charm.

### Adding a demo

Add an entry to `SCENARIOS` in `src/demo.mjs`. A scenario is a question, a
one-line description and a `build()` that returns a timeline of
`[delayMs, rawPiEvent]` pairs in the exact shape pi emits. The `Script`
helper has `think()`, `tool()`, `say()`, `fail()` and `end()`.

### Adding a mood

Poses are composed from layers in `src/ui/sprite.mjs`: a fixed shell plus
eyes, mouth, feet and antenna. Add a function to `MOODS` that returns a pose
for a time `t`, then decide in `Panel.tick()` (`src/ui/panel.mjs`) which
*real* event puts him in it.

### Supporting a new pi flag

Check it against the oldest supported pi (0.82.1) before using it. The
prompt, in particular, must stay a bare positional argument.

### Changing prices or the model

`pi/models.json` holds the `cost` table the usage meter is computed from.
`pi/settings.json` picks the default model. `defaultThinkingLevel` can't go
below `high`.

## UI copy

House voice: caps for system stamps (`AWAITING ORDERS`), "boss" sparingly,
never apologetic.

## Commits and pull requests

- Conventional commits: `feat:`, `fix:`, `docs:`, `chore:`. The body says
  *why*.
- The smallest diff that does the job. If you spot an unrelated improvement,
  note it; don't fold it in.
- pi's runtime droppings inside `pi/` (`sessions/`, caches, `auth.json`) are
  gitignored. Keep them that way.

## Screenshots

The images in `assets/` are renders of the real engine, not mock-ups. Each
was made by running the CLI in a pseudo-terminal, recording its output with
timestamps, replaying the bytes into a terminal emulator in a headless
browser, and capturing a frame.

- `demo.gif`, `panel.png`, `answer.png`, `concept.png`, `danger.png`,
  `blocked.png`, `error.png` and `compact.png` are `lil --demo` runs.
- `ask.png` and `table.png` are real (non-demo) runs against a scripted
  stand-in for pi, set with `LIL_PI_BIN`. The approval in `ask.png` goes
  through the real guard and file handshake.
- `doctor.png` is `lil --doctor` on a machine with nothing set up.
- `map.png` is `lil --map` in a scripted home (stow-managed dotfiles, ZDOTDIR,
  both tmux files, a pnpm project) with a handoff file carrying aliases.

All were taken with `LIL_NERD_FONT=0`, at 100 columns.
