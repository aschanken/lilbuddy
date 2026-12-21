# Safety model

**He looks. You decide.**

An assistant that can run commands on your machine is only as trustworthy as
the thing standing between the model and your shell. This page describes that
thing exactly.

The short version:

| | |
|---|---|
| Can he change anything on his own? | No. |
| Can he run a command without you seeing it? | Only commands on a fixed read-only list. |
| Can he run anything else? | Only that exact command, only after you press `y`. |
| Can he use `sudo`? | Never. |
| What runs the command you asked for? | You do, from the scratchpad. |
| Is any of this enforced by the prompt? | No. The prompt asks nicely; code enforces. |

## Three layers

### 1. The tools are gone

pi ships with `bash`, `edit` and `write` tools. Lil Buddy removes them twice:

- on the command line: `pi … --exclude-tools bash,edit,write`
- in the extension (`pi/extensions/lil-context.ts`): on `session_start` the
  active tool set is pinned to exactly

  ```
  read   probe   read_clipboard   read_terminal   local_map
  ```

  `read_clipboard`, `read_terminal` and `local_map` only read files the
  engine wrote into `~/.cache/lil` before pi started (`local_map` reads only
  the copy made for this run).

Either would do. Both are there so that one mistake can't undo the other —
including someone running pi by hand against this config directory.

### 2. The probe guard

`probe` is the only tool that executes anything. Every command it is given
goes through `guardProbe()` in `pi/probe-guard.ts` first, and lands in one of
three tiers:

| Tier | What | Result |
|---|---|---|
| **allow** | A fixed list of read-only inspection commands, each narrowed to its read-only flags and subcommands — plus `<tool> --version`, `--help` or `-V` for any tool | Runs at once |
| **ask** | Everything else | Runs only if you approve that exact command |
| **deny** | `sudo`, `doas`, `su` | Never runs |

The rule of thumb in the code: *when in doubt, a command is "ask", never
"allow"*.

### 3. You

The thing you actually asked for — install this, delete that, restart the
other — is never run by him at all. It arrives in the scratchpad, and you run
it.

<p align="center"><img src="../assets/blocked.png" alt="The guard blocking an install attempt" width="760"></p>

## What "allow" means

A command runs without asking only if **every** part of it passes.

**Shape of the whole command**

- No backticks and no `$(…)`.
- No redirection, except these four exact forms: `2>/dev/null`, `>/dev/null`,
  `&>/dev/null`, `2>&1`.
- It is split on `|`, `||`, `&&`, `;`, `&` and newlines, and *each* segment
  must start with an allowlisted command. A pipeline is as trusted as its
  least trusted member.

**The allowlist**

| Group | Commands |
|---|---|
| Looking around | `ls` `cat` `head` `tail` `wc` `file` `stat` `readlink` `realpath` `basename` `dirname` `find` `tree` `du` `df` `pwd` |
| Text | `grep` `rg` `awk` `sed` `sort` `uniq` `tr` `cut` `column` `jq` `diff` `cmp` `bat` |
| Who and what | `uname` `arch` `hostname` `id` `whoami` `groups` `who` `w` `last` `tty` `date` `uptime` `locale` `getconf` `printenv` `env` `echo` |
| Finding tools | `which` `type` `command` `man` `apropos` |
| Processes and network | `ps` `pgrep` `lsof` `netstat` `ss` `ip` `dig` `host` `nslookup` |
| Checksums | `md5` `md5sum` `shasum` `sha256sum` |
| Modern replacements | `eza` `exa` `lsd` `fd` |
| Dev tools | `git` `tmux` `npm` `pip` `pip3` |
| Interpreters | `node` `python3` `zsh` `bash` `fish` — version check only |
| macOS | `sw_vers` `launchctl` `brew` `defaults` `sysctl` `ioreg` `system_profiler` `mdfind` |
| Linux | `lsb_release` `hostnamectl` `systemctl` `journalctl` `loginctl` `timedatectl` `localectl` `resolvectl` `free` `vmstat` `nproc` `lscpu` `lsblk` `lsusb` `lspci` `lsmod` `lsns` `findmnt` `mount` `getent` `dmesg` `sensors` `fc-list` `fc-match` |
| Linux packages | `dpkg` `dpkg-query` `apt` `apt-cache` `rpm` `dnf` `pacman` `zypper` `apk` `snap` `flatpak` |

**Being on the list is not enough.** Many of these can write, or run other
programs, given the right flag. Each is narrowed:

| Command | Narrowed to |
|---|---|
| `node` `python3` `zsh` `bash` `fish` | `--version` or `-V` as the sole argument. Anything else is running code. |
| `git` | `status` `log` `diff` `show` `branch` `remote` `rev-parse` `describe` `ls-files` `blame` `shortlog` `tag` `stash` `version`; `config` only with `--get`/`--list`; `branch`, `tag`, `remote` and `stash` only in their listing forms; no `--output` |
| `brew` `npm` `pip` `apt` `dnf` `zypper` `apk` `snap` `flatpak` | Query subcommands only (`list`, `info`, `search`, `show`, …) |
| `dpkg` `rpm` `pacman` | Query flags only (`-l`, `-s`, `-q…`, `-Q…`, `-Ss`, …) |
| `systemctl` `loginctl` `timedatectl` `localectl` `hostnamectl` `resolvectl` | Status and listing subcommands only |
| `launchctl` | `list`, `print` |
| `defaults` | `read`, `domains`, `find` |
| `tmux` | Display and list subcommands; no `#(…)` formats, which shell out |
| `find` | No `-delete`, `-exec`, `-execdir`, `-ok`, `-fprint…`, `-fls` |
| `sed` | No `-i`, no `w` (write) or `e` (execute) commands |
| `awk` | No `system()`, no `-f`/`-i`/`-l`/`-E` |
| `sort` `tree` `uniq` | No output file |
| `tail` `journalctl` `dmesg` | No follow modes, which would hang; `journalctl` no vacuum/rotate/flush; `dmesg` no clear |
| `sysctl` | No `-w`, no `name=value` |
| `ip` | No `add`, `del`, `set`, `flush`, `exec`, `up`, `down`, … |
| `ss` | No `--kill` |
| `mount` | Bare, or `-l` |
| `hostname` `date` | No form that sets the hostname or the clock |
| `env` | Bare only; `env CMD` runs `CMD` |
| `command` | `command -v` / `-V` only |
| `fd` `rg` `bat` `man` | No flags that execute a program (`--exec`, `--pre`, `--pager`, …) |
| `xargs` | Never allowed without asking |

Every one of those has a test. `tests/probe-guard.test.mjs` is a table of
commands and the verdict each must get, and the rule for contributors is that
adding a command to the allowlist means adding a case for every way that
command can write.

## How a probe runs

Once allowed or approved:

- It runs under plain **`/bin/sh`** — never zsh, whose `=(…)` substitution
  and glob qualifiers can execute code that a text-based guard cannot see.
- Its working directory is the runtime directory (`~/.cache/lil`), not the
  directory you ran `lil` from.
- It is killed after **10 seconds**.
- The model receives at most the last **8,000 characters** of output.

## Approvals

<p align="center"><img src="../assets/ask.png" alt="An approval request" width="760"></p>

A probe in the "ask" tier stops the run and shows you the command, word for
word, above the panel. If the command also matches the destructive patterns
below, the banner is red and says so.

- Only `y` approves. Every other key is a no.
- Approval covers **that command, once**. A different command asks again.
- No answer in **90 seconds** is a no.
- On a no, the model is told `DENIED` and instructed not to retry. He answers
  with what he knows, or hands you the command in the scratchpad.

### When there's nobody to ask

If output is piped, stdin isn't a terminal, or motion is off, there is no way
to show you the question. In that case the engine doesn't offer the approval
channel at all and every "ask" probe is simply **BLOCKED**. Scripts can't be
talked into anything.

### How the question reaches you

pi runs with its stdin closed, so the tool cannot prompt. Instead:

1. The tool writes `<id>.req` — the command, as JSON — into
   `~/.cache/lil/ask/`, atomically.
2. The engine, which is watching that directory, shows you the command.
3. On your keypress the engine writes `<id>.ans` containing `yes` or `no`.
4. The tool reads the answer and deletes both files.

No directory, no reader, a malformed answer, or no answer in time all mean
"not approved".

## The second tap

Separately from the guard, the scratchpad flags commands that deserve a
second look:

<p align="center"><img src="../assets/danger.png" alt="A destructive command awaiting a second RUN" width="760"></p>

| Pattern | Example |
|---|---|
| Recursive or forced `rm` | `rm -rf build/` |
| `dd` writing to a target | `dd if=x of=/dev/sdb` |
| Filesystem and partition tools | `mkfs.ext4`, `fdisk`, `parted`, `wipefs`, `shred`, `sgdisk` |
| Recursive `chmod` / `chown` | `chmod -R 777 .` |
| `kill -9` / `killall -9` | |
| Destructive git | `git reset --hard`, `git clean -f`, `git push --force` |
| Power | `shutdown`, `reboot`, `poweroff`, `halt` |
| Writing to a raw disk | `> /dev/sda` |
| Piping a download into a shell | `curl … \| sh` |
| `diskutil erase…`, `truncate -s 0`, a fork bomb | |

This is display and one extra keypress. It blocks nothing, and it is a list
of patterns, not a judgement: a command that isn't on it can still hurt.
**Read before you run** — that's the whole design.

## What leaves your machine

Lil Buddy talks to exactly one service: the DeepSeek API, through pi.

Sent with every question:

- the question;
- the persona (`pi/SYSTEM.md`);
- the machine fingerprint: OS and version, architecture, kernel, shell,
  userland, terminal, package managers, init system, session type, clipboard
  tools, and the versions of tmux, node, python3, git and bun. No hostnames,
  usernames or paths.
- the **local map** (`lil --map` shows it; `lil --map --raw` is the exact
  text): where your config files are, relative to `~`; which dotfiles manager
  owns them; the names of your aliases, functions, git aliases, ssh host
  aliases, user services and installed tools; your kubectl context name; the
  current directory as `~/…` with its project's scripts and targets; and your
  notes. Never file contents, never your git identity, never absolute home
  paths. Alias definitions shown as "shadowing" are scrubbed of anything that
  looks like a secret. `LIL_MAP=0` turns it off.

Sent only if the model asks for it:

- the **output of probe commands**;
- your **clipboard** and **terminal scrollback** snapshots (last 8,000
  characters each);
- the contents of files he opens with pi's `read` tool, or with `cat`,
  `head` and the like;
- the map's **full detail** (`local_map`): every alias and git-alias
  definition (scrubbed the same way), all ssh host aliases, every config path
  checked.

That last point deserves plain words: *read-only is not the same as private.*
He cannot change a file, but he can read any file your user can, and what he
reads goes to the model. Don't ask him about a machine whose contents you
wouldn't paste into a chat window.

Also:

- The **sayings refresh** sends the last twelve sayings to DeepSeek every
  fifth run. Nothing about you or your machine is included.
- The **self-update** talks to the git remote of the checkout.
- There is no telemetry.

## What stays local

- Your API key is read from the environment. Lil Buddy never writes it to
  disk.
- pi's session, auth and caches live in the checkout's `pi/` directory and
  `~/.cache/lil`. Your own `~/.pi/agent` is never touched.
- The handoff file that carries a RUN order is created with `mktemp`, written
  with mode `0600` and deleted as soon as it is read.

## Known limits

- The guard is a text guard. It is deliberately conservative, and it is
  tested, but it parses commands as strings rather than as a shell would.
  The mitigation is the default: anything it doesn't recognise as read-only
  goes to "ask".
- Approval fatigue is real. If you find yourself pressing `y` without
  reading, that's the moment to stop.
- The destructive-pattern list will miss things.

Found a way to make an "allow" command write or execute? That's a bug worth
reporting — ideally with the test case.
