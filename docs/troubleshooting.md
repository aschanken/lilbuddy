# Troubleshooting

Start here:

```sh
lil --doctor
```

It checks the things that usually go wrong and prints the fix for each. If
the doctor is happy and something still isn't, find your symptom below.

## He won't start

| You see | Cause | Fix |
|---|---|---|
| `lil: command not found` | The shell integration isn't loaded and `~/.local/bin` isn't on `PATH` | Open a new shell after installing, or re-run `sh install.sh` |
| `lil: node is not on PATH` | Node isn't visible to this shell | Install Node 22.19+, or fix `PATH` (a version manager that only loads in interactive shells is a common culprit) |
| `pi isn't on your PATH` | pi isn't installed, or was installed somewhere unusual | `npm install -g @earendil-works/pi-coding-agent`, or re-run `install.sh` |
| `DEEPSEEK_API_KEY isn't set in this shell` | The key isn't exported here | Add `export DEEPSEEK_API_KEY=sk-…` to your rc file and open a new shell |
| `lil needs a prompt, boss` | No question, and no terminal to ask on | Pass the question as arguments when scripting |

## A run fails

| You see | Cause | Fix |
|---|---|---|
| `The vault link dropped before an answer came back` | The model call failed. The grey line under it is the provider's reason. | See the next table |
| `pi exited (N)` | pi itself crashed or rejected its arguments | Read `~/.cache/lil/last.err` |
| `Timed out after 120s` | The run exceeded `LIL_TIMEOUT_SECS` | Retry, or raise the limit |
| `Stood down` | You pressed `Esc` or `Ctrl+C` | Working as intended |
| `lil tripped over its own feet` | A bug in the engine (exit code 70) | Please report it, with the stack trace |

Common reasons on the grey line:

| Reason | Meaning |
|---|---|
| `401 Authentication Fails` | The key is wrong or revoked |
| `402` / insufficient balance | The DeepSeek account is out of credit |
| `429` | Rate limited. pi retries a few times on its own (`LINK DROPPED — RETRY n/m`). |
| a thinking-level error | `defaultThinkingLevel` in `pi/settings.json` is lower than `high`. These models only offer `high` and `max`. |

To see what actually happened, the last run's raw streams are kept:

```sh
tail -n 20 ~/.cache/lil/last.err
```

```sh
tail -n 5 ~/.cache/lil/last.out
```

To rule Lil Buddy out and test pi alone, from the checkout:

```sh
PI_CODING_AGENT_DIR=$PWD/pi pi --list-models | head -20
```

## The answer is wrong for this machine

He answers for the machine in the fingerprint, which is cached for 24 hours.
If you've just installed a package manager, changed distro release or
switched tools, refresh it:

```sh
rm ~/.cache/lil/fingerprint.txt
```

Check what he believes:

```sh
cat ~/.cache/lil/fingerprint.txt
```

If the `shell:` line is wrong, you're probably calling the bare launcher
rather than the shell function — the function is what tells him which shell
the command will run in.

## The scratchpad

| Symptom | Cause | Fix |
|---|---|---|
| RUN doesn't `cd`, can't see aliases, isn't in history | You're on the bare launcher; RUN is using a child shell | Load the shell integration: re-run `install.sh`, open a new shell. `lil --doctor` shows which you have. |
| No `^E edit` in the legend | bash older than 4 (stock macOS bash is 3.2), or the bare launcher | Use zsh, fish or a newer bash |
| No scratchpad at all | The answer had no `lilcmd` block — he judged the question conceptual | Ask for the command explicitly as a follow-up |
| The command shows up inside the answer text instead of the box | The model broke the answer contract | Rare. Ask again. If it's repeatable, it's worth an issue with `last.out` attached. |
| `⌘⏎` / `⌘C` do nothing | The WezTerm snippet isn't installed, or tmux isn't passing the user variable through | See [WezTerm chords](configuration.md#wezterm-chords). `Ctrl+R` / `Ctrl+Y` always work. |

## Copying

| Symptom | Cause | Fix |
|---|---|---|
| `COPIED`, but nothing on the clipboard, on Linux | No clipboard tool, and the terminal ignores OSC 52 | Install `wl-clipboard` (Wayland) or `xclip` (X11) |
| `COPIED`, but nothing on the clipboard, over SSH | The local terminal doesn't accept OSC 52, or tmux is swallowing it | Use a terminal that supports OSC 52; inside tmux, `set -g allow-passthrough on` |
| `COPY FAILED` | No clipboard tool and no terminal to send OSC 52 to | Install a clipboard tool |

## Context tools

| Symptom | Cause | Fix |
|---|---|---|
| He says there's no terminal snapshot | Scrollback can only be captured inside tmux, WezTerm, kitty or zellij | Run inside one of them, or copy the error and ask about "what I just copied" |
| kitty isn't captured | kitty's remote control is off | Enable `allow_remote_control` and `listen_on` in `kitty.conf` |
| He read the wrong clipboard | The snapshot is taken when you press Enter | Copy first, then ask |

## Probes

| Symptom | Cause | Fix |
|---|---|---|
| Every probe that isn't plainly read-only is `✗ BLOCKED` | Nobody can be asked: output is piped, stdin isn't a terminal, or `LIL_MOTION=off` | Run interactively with the panel on |
| A command you consider harmless asks for approval | It isn't on the read-only list, or it uses a flag the guard doesn't recognise as safe | Press `y`. If it's genuinely read-only, propose it for the allowlist — see [Development](development.md#extending-the-probe-allowlist). |
| A probe gives odd results for relative paths | Probes run in `~/.cache/lil`, not your working directory | Mention the absolute path in your question |
| A probe `failed` after 10 seconds | Probes are killed at 10 seconds | Ask for the command in the scratchpad and run it yourself |

## Display

| Symptom | Cause | Fix |
|---|---|---|
| A box or `?` in the header where the robot glyph should be | Nerd Font detection guessed wrong (it assumes yes over SSH and in WezTerm, kitty and Ghostty) | `export LIL_NERD_FONT=0` |
| Lil Buddy looks like stripes or mush | The font lacks half-block characters, or line spacing is above 1.0 | Use a monospace font with block elements; set line height to 1.0; or `LIL_MOTION=compact` |
| Banding instead of smooth fades | The terminal isn't advertising truecolor | `export COLORTERM=truecolor`, if the terminal supports it |
| Only one line of animation | The terminal is under 64 columns or 14 rows | Make it bigger. Compact mode is automatic below that. |
| No colour | `NO_COLOR` is set, or output is piped | Unset it; or `FORCE_COLOR=1` for pipes |
| Paragraphs run together | By design: the answer screen drops blank lines | `export LIL_PARA_GAP=1` |

## Updates

| Symptom | Cause | Fix |
|---|---|---|
| He never updates | Not a git checkout, not on `main`, or tracked files are modified | Read `~/.cache/lil/update.log` — every skip is logged with its reason |
| `lil --update` says `skipped: local changes in the checkout` | You've edited a tracked file (`pi/settings.json`, say) | Commit to a branch of your own and pull by hand, or revert the edit |
| `lil --update` says `failed` | Usually the network, or a diverged `main` | `git -C "$LIL_HOME" status`, then sort it out by hand. He will not reset anything for you. |

## Sayings

| Symptom | Cause | Fix |
|---|---|---|
| The status line swore at you | Working as intended, regrettably | See [Sayings](configuration.md#sayings) |
| The pool never changes | The refresh failed | Read `~/.cache/lil/sayings.log` |
| The refresh seems stuck for good | A crashed refresh left its lock behind | `rmdir ~/.cache/lil/sayings.lock` |

## Starting over

The runtime directory is entirely disposable:

```sh
rm -rf ~/.cache/lil
```

The next run rebuilds what it needs.

## Still stuck

Open an issue with:

- the output of `lil --doctor`;
- `lil --version`, `pi --version`, your OS, shell and terminal;
- `~/.cache/lil/last.err`, and the tail of `last.out` if the answer came out
  wrong. **Read `last.out` first** — it contains the conversation, including
  anything he read from your clipboard, terminal or files.
