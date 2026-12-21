# Lil Buddy documentation

Everything there is to know about the robot in your terminal.

| Guide | Read it when |
|---|---|
| [Getting started](getting-started.md) | You want him installed and answering |
| [Using Lil Buddy](usage.md) | You want to know what every row, key and stamp means |
| [Configuration](configuration.md) | You want to change how he looks, behaves or which model he runs |
| [Safety model](safety.md) | You want to know exactly what he can do to your machine (and what leaves it) |
| [Architecture](architecture.md) | You want to understand or change how he works |
| [Troubleshooting](troubleshooting.md) | Something's off |
| [Development](development.md) | You're about to open a pull request |

## The thirty-second version

```sh
lil how do I find what is listening on port 8080
```

1. A shell function starts the engine (`node src/cli.mjs`).
2. The engine snapshots your clipboard and scrollback, fingerprints the
   machine, and starts [pi](https://github.com/earendil-works/pi) on DeepSeek
   V4 Flash with the Lil Buddy persona.
3. While the model works, a live panel shows its reasoning and every
   inspection command it runs. Those commands go through a read-only guard.
4. The answer streams onto the screen. If it ends in a runnable command, that
   command lands in the scratchpad for you to run, copy, edit or dismiss.

## Vocabulary

| Term | Meaning |
|---|---|
| **Engine** | The Node program in `src/`. One process per `lil` invocation. |
| **Panel** | The animated region shown while the model works. Gone before your prompt returns. |
| **Answer screen** | The rendered answer left in your scrollback. Its bytes are frozen by golden tests. |
| **Scratchpad** | The framed box that offers the command, and the keys that act on it. |
| **`lilcmd` block** | The fenced block the model ends its answer with when there is a command to hand over. |
| **Probe** | The one tool that lets the model run a command on your machine, behind a guard. |
| **Handoff** | The temp file through which the engine asks your shell to run or edit a command. |
| **Fingerprint** | A short description of this machine, appended to the system prompt. |
| **Local map** | Where this person's config actually lives, who manages it, their live aliases, the project in cwd. Appended after the fingerprint; `lil --map` shows it. |
| **Notes** | Facts you teach him with `lil --note`; sent with every question. |
| **Runtime directory** | `~/.cache/lil` — snapshots, the session, logs, the sayings pool. |
