# Hatcher Relay

[![Hatcher CI Linux status](https://hatcher.host/opensource/ci/hatcher-relay.svg)](https://hatcher.host/opensource/ci/) · [First contributions](https://github.com/HatcherLabs/hatcher-relay/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) · [Listed in Awesome AI Dev Tools](https://github.com/PierrunoYT/awesome-ai-dev-tools#agent-extensions)

Move work between **Claude Code, Codex, Cursor, Gemini CLI and OpenCode**. Review selected messages, make a local summary and attach reusable project notes before starting a new conversation.

**[Download for Windows x64](https://github.com/HatcherLabs/hatcher-relay/releases/latest/download/Hatcher-Relay.exe)** · [Offline HTML](https://github.com/HatcherLabs/hatcher-relay/releases/latest/download/Hatcher-Relay.html) · [macOS and Linux](#macos-and-linux) · [CLI](#command-line) · [Examples](examples) · [MIT](LICENSE)

![Reviewing a synthetic handoff offline](docs/relay.gif)

[Download CLI 0.8.1 from GitHub](https://github.com/HatcherLabs/hatcher-relay/releases/download/v0.8.1/hatcher-relay-0.8.1.tgz) · [npm registry](https://www.npmjs.com/package/hatcher-relay) · [Download the VS Code extension](https://github.com/HatcherLabs/hatcher-relay/releases/download/v0.8.1/hatcher-relay-0.8.1.vsix)

## What's new in 0.8.1

A clean working tree can hide a changed test. In the Windows app or macOS/Linux companion, open a session in a trusted Git project and choose **Set baseline** below the preview. Enter the full commit ID from before the task, or leave it blank to start tracking from HEAD. Use a clean checkout when starting. Git must be on PATH.

Relay remembers one commit per project folder on this device. It checks on open, on **Recheck**, and immediately before launching the destination. Changes or an unavailable comparison pause direct transfer. **Add warning to preview** adds a short note with counts and abbreviated commit IDs. No paths or file contents are added. Copy manually after review, or rerun the relevant tests yourself and use **Manage** to replace the baseline once your changes are committed. **Turn off** clears the saved reference. A matching snapshot does not prove tests passed.

The [CLI](#review-changes-since-a-task-began) accepts an explicit baseline. Offline HTML does not inspect Git. In VS Code, choose **Hatcher Relay: Review Git Changes** to pin a commit for the active workspace folder. Transfers pause on drift. Enter `off` to disable. Thanks to [the AgentCarry author](https://github.com/openai/codex/discussions/71760#discussioncomment-21009018) for suggesting the committed test case.

Desktop **Changed files and recent checks** lists up to 100 paths per group and eight checks per folder in this window. These stay out of the prompt. For local JSON, use `check FILE --baseline FULL_SHA --paths`. Add `--watch src/payments,config.yml` to flag exact files or whole folders, relative to the repository root. Tests now include test.py, test.mjs and WidgetTests.cs without matching Latest.java.

Optional AgentCarry support reads a saved plain-text report. Run `ac prime --changed > ../prime.txt` yourself in a trusted project, then add `--agentcarry ../prime.txt` to preview, check or start. Relay only includes a reminder based on drift markers. This heuristic never authorizes actions or executes AgentCarry. Keep the report private.

## Continue a handoff

Filter sessions by project across agents. While visible, the library refreshes every minute. After a launch, **Continue from last transfer** loads messages appended to the source since the last opened snapshot. This tracks the end of the source even if you deselected or edited excerpts. Reopen the full conversation to recover omissions. Partial or rewritten sources fall back to full review. Local checkpoints store lengths and digests under %LOCALAPPDATA%/HatcherRelay/Library or ~/.hatcher-relay. Optional update checks request the latest release tag from GitHub on launch and once per day while open. No automatic installation.

For the GitHub release, download the CLI archive above. In an empty directory containing the archive, use Node.js 22+ and replace FILE with the path to your Claude Code transcript.

```sh
tar -xzf hatcher-relay-0.8.1.tgz
node package/relay.mjs preview FILE --to codex
```

The command `npx hatcher-relay` uses the npm registry, which may have an earlier version. See [VS Code](vscode) for editor transfers.

## Windows desktop

1. Open **Hatcher-Relay.exe**. This unsigned portable build includes .NET and uses the installed Microsoft Edge WebView2 Runtime. Windows may show a publisher warning.
2. Select a local session, open an export or paste notes. Filter by agent or search by title or project. Use **Refresh** to pick up new sessions.
3. Use **Search messages** to find a decision or error. Review the selection and edit the preview. Check the project path and use **Change folder** if needed.
4. Choose the destination under **To** and click **Transfer**. Relay opens the destination CLI in the chosen folder with the preview as its first prompt. Check the terminal for login, trust prompts and the response.

Direct transfer requires a trusted local project and the destination's Windows CLI executable. Sign in to the CLI first. The agent can send the preview to its provider, incur charges and use your existing agent permissions. Other local processes may see the prompt in the command line. The limit is 16,000 characters. Copy or save Markdown for manual use if the CLI is unavailable.

Discovery runs locally on startup and refresh. It reads session headers and Codex titles in the Windows profile, respecting absolute `CODEX_HOME` and `CLAUDE_CONFIG_DIR` paths. It checks up to 2,000 recent files per agent. Enable **WSL** to include Codex and Claude from default user homes in installed distributions. This may start WSL. Choose a trusted Windows project before launching from these sessions. For a selected JSONL log larger than 16 MiB, Relay reads the first 2 MiB and last 14 MiB and flags the partial preview. Import large JSON exports manually. Some sessions may have no readable messages.

| Agent | Import or paste | Windows discovery | Direct launch |
|---|---|---|---|
| Codex | Message and event JSONL | Sessions | `codex.exe` |
| Claude Code | Transcript JSONL | Projects | `claude.exe` |
| Cursor | [Markdown](examples/cursor.md) with User and Cursor headings or transcript JSONL | Agent transcripts in .cursor/projects | `cursor-agent.exe` |
| Gemini CLI | [Session JSON](examples/gemini.json) or message JSONL | Session files under .gemini/tmp in chats folders | `gemini.exe --prompt-interactive` |
| OpenCode | [Session export](examples/opencode.json) with messages, info and parts | Import JSON through File | `opencode.exe --prompt` |

Use the destination's interactive CLI only if your installed version supports the invocation above. Relay checks native executables and the Codex npm binary. For shell wrappers, incompatible versions or an editor-only installation, copy the preview into the agent. OpenCode's database is never opened. Examples are synthetic. Session formats and launch options can change.

See the [Windows third-party notices](https://github.com/HatcherLabs/hatcher-relay/releases/latest/download/THIRD-PARTY-NOTICES.txt) for bundled components.

## Standalone browser app

1. Save **Hatcher-Relay.html** from the [latest release](https://github.com/HatcherLabs/hatcher-relay/releases/latest) and open it in a browser. No server, extensions, account or API keys are needed. Try **Load example**.
2. Drop a session file or paste notes. Choose the source for plain notes and select the destination under **To**.
3. Select the messages you want, choose a character budget and edit the preview. If a conversation is long, inspect omissions before copying.
4. Copy the preview and paste it into a new session in the intended project. The download button saves Markdown instead.

Relay leaves the original conversation alone. It does not reconstruct native session history, transfer running processes, move code or grant permissions. Smart handoff runs without a model.

## macOS and Linux

[Download the portable companion](https://github.com/HatcherLabs/hatcher-relay/releases/latest/download/Hatcher-Relay-macOS-Linux.tar.gz). Extract the archive, open a terminal in the extracted folder and use Node.js 22 or newer.

```sh
sh Relay.command
```

The launcher opens the app in your browser. If it does not open, use the local link printed in the terminal. Stop it with Ctrl+C. Each launch uses a new loopback port and private URL. Keep that URL private. The companion discovers up to 500 recent Codex and Claude sessions each. Direct transfer requires a local project, the destination on PATH and Terminal on macOS or x-terminal-emulator, GNOME Terminal or xterm on Linux. On macOS a private temporary launch script briefly holds the prompt. Terminal launch does not confirm delivery. The portable launcher was checked on Linux under WSL. macOS testing is welcome.

## Review and history

Switch between light and dark themes with the sun or moon in the header. The estimate uses about four characters per token. Savings compare the preview with the same selected excerpts before budget trimming, including attached project notes. Actual token counts depend on the language and model.

**Save to history** keeps one preview in the current window. Open the history arrow to search, restore or forget saved copies. Clear resets the active selection and keeps saved previews. Closing the window discards the history. Export and import a plain JSON file to keep up to 20 previews across launches. Exports include edited text, so keep them private. Restoring a handoff opens an import and requires a fresh project selection before a Windows launch.

![Relay in dark mode with a sample handoff](docs/review.png)

## Optional local Ollama summary

In Windows or the portable companion, load a sample, inspect the preview, select **Ollama**, enter the name of an installed local GGUF model and press **Generate**. Read the candidate before choosing **Use summary**. A failed request leaves the original intact. The standalone HTML has no Ollama connection.

```sh
node relay.mjs preview examples/claude.jsonl --to codex --ollama llama3.2
```

Only use a trusted Ollama service on `127.0.0.1:11434` with [cloud features disabled](https://docs.ollama.com/faq). Relay checks model metadata before sending the filtered preview to [generate](https://docs.ollama.com/api/generate). It rejects cloud names and reported remote models, does not install models, and has no hosted fallback. Filtering can miss sensitive content. Review the input and model output. A model may omit details or invent results. The CLI flag is available for preview only.

## Smart handoff and project memory

Select **Smart handoff** for a local summary of the checked messages. It extracts short passages about the goal, decisions, errors, checks, follow-up work and recent requests. Bracketed numbers refer to the displayed message numbers. English and Romanian keyword rules can miss context or misclassify a sentence. Check the excerpts and edit the preview. No AI service or API key is involved. For long sessions choose **Select all** first if you want to include every loaded message.

Try **Load example → Smart handoff**. In message [4], the unit tests pass but the empty report fails. The command and fixture illustrate a fictional project. Delete the browser failure in the preview to see a warning. Undo the edit to clear it. This compares the text and source numbers of detected blockers against the current Smart handoff, ignoring spacing. It can flag a paraphrase or a budget cut. Changing the selection rebuilds the baseline. The warning never restores text or blocks export.

Use **Add repro** to append reviewed details to an edited draft. For automatic extraction in Smart handoff or CLI `--smart`, put each detail on its own line outside code fences, for example

~~~text
Command: npm run test:browser -- reports.spec.ts -g "empty report"
Fixture: empty-report.json (rows: [])
Observed: exit 1, expected a CSV header, received an empty file.
Tried: waiting for the download. The file arrived, but it was still empty.
~~~

Relay keeps up to six labeled reproduction lines and three recent attempts. Check that the command, inputs and result belong together. Verify the command and get approval before running it. If the failure changes or disappears, stop and report what changed. Relay itself never runs the recorded command.

Open **Project memory** to write notes, **Draft from selection** or import up to 4,000 characters of UTF-8 text. **Add to preview** attaches notes to the current handoff. **Detach** removes them from the generated preview. Export Markdown to reuse the notes on another machine or with the CLI.

On Windows, choose a project folder and use **Save on PC** to persist notes in plain text under `%LOCALAPPDATA%\HatcherRelay\Notes`. The filename is derived from the folder path. Sessions in that folder can reuse the notes across agents. They stay out of subsequent previews until explicitly attached. **Forget** deletes the saved copy only. Exported files, existing previews and clipboard contents remain. A moved or renamed project has a different key. Review notes before saving and avoid sensitive data.

![A Smart handoff from Cursor to OpenCode with reviewed project notes](docs/smart.png)

## Find the messages that matter

On Windows and in the browser, **Search messages** looks for a case-insensitive phrase in the loaded, filtered text. Each result highlights its first match. Selecting a result includes the whole message, subject to your preview budget. Clearing the search restores the full list.

To transfer only a few messages, choose **Select none** before searching. Use **Select shown** to add matches across several searches. **Deselect shown** removes only visible matches. Clear the search and turn on **Selected only** to review everything you included. Filtering keeps your manual preview edits. Changing the selection asks before replacing them.

## Finding a conversation manually

| Source | Typical folder | Windows Explorer shortcut |
|---|---|---|
| Claude Code | `~/.claude/projects/` | `%USERPROFILE%\.claude\projects` |
| Codex | `~/.codex/sessions/` | `%USERPROFILE%\.codex\sessions` |

Look for a recent JSONL file for your project. Locations vary by profile, version and operating system. WSL and Windows can have separate homes. If no transcript is available, paste a task description and a few key decisions.

## Command line

The optional CLI uses Node.js 22+ with no npm dependencies. Run these examples from a clone.

```sh
git clone https://github.com/HatcherLabs/hatcher-relay.git
cd hatcher-relay
node relay.mjs preview examples/claude.jsonl --to codex
node relay.mjs preview examples/codex.jsonl --to claude
node relay.mjs preview examples/gemini.json --to cursor --smart
node relay.mjs preview examples/opencode.json --to gemini --memory examples/memory.md
node relay.mjs preview examples/cursor.md --to opencode --smart --select 1,2
node relay.mjs preview examples/claude.jsonl --list-messages
node relay.mjs preview examples/claude.jsonl --select 1,4 --limit 6000 --out ../review.md
```

CLI `--smart` uses all loaded messages unless you provide `--select`. Both `preview` and `start` accept `--memory FILE`. For your own project, run the script by absolute path **from that project's trusted worktree**. Use `list` for Codex or Claude Code, then pick a file explicitly.

```sh
node /path/to/relay.mjs list --from claude
node /path/to/relay.mjs list --from codex
node /path/to/relay.mjs start /path/to/session.jsonl --to codex
```

Only `start` launches a destination. It shows the prompt and executable, requires an interactive terminal and waits for you to type **SEND**. Any other reply cancels. The installed agent receives the text as a command-line argument, which other local processes may see. The agent can send it to its provider and use its configured permissions. Use a trusted terminal, project and executable. If you prefer to edit the draft first, use the browser and paste it manually. Launch is limited to 16,000 characters.

`list` respects CODEX_HOME and CLAUDE_CONFIG_DIR. It inspects the first 128 KiB of up to 500 recent JSONL files from a bounded directory scan and returns up to 20 paths whose recorded working directory is in the current Git project. It can miss older sessions or records with missing or late directory metadata. Other commands do not scan your session folders.

## Transfer with Git evidence

Relay also reads and writes the `hatcher.task.v1` format used by [Hatcher Agent Skills](https://github.com/HatcherLabs/agent-skills). This path works from a trusted checkout with a commit. Save outside the worktree in a fresh private folder. The sample below uses synthetic GitHub data.

```sh
node relay.mjs save examples/task.json --out ../relay-checkpoint
node relay.mjs check ../relay-checkpoint/handoff.json --runs examples/runs.json
node relay.mjs preview ../relay-checkpoint/handoff.json --to codex --runs examples/runs.json
```

The example finds two matching workflow runs with different outcomes. A matching commit alone cannot identify the original run. The CLI reports ambiguity and never retries the workflow. Review the saved repository name before using `check FILE --live`, which performs a read-only request via an authenticated GitHub CLI. Check the returned JSON even on exit 0.

A saved record can flag a different checkout, commit, branch, index or unstaged and untracked changes. A mismatch prevents `start` with that record. Git fingerprints are a local comparison, not a backup or proof of authenticity. A raw transcript has no Git fingerprint. The offline HTML app treats saved tasks as notes and cannot inspect the worktree.

### Review changes since a task began

A saved handoff can match the current checkout even if someone changed a test before saving it. From a trusted checkout, record the full commit ID **before** work begins, ideally with a clean tree. Keep it separately from the conversation.

```sh
BASE=$(git rev-parse HEAD)
# After the work, use the same BASE value.
node /path/to/relay.mjs preview /path/to/session.jsonl --to codex --smart --baseline "$BASE"
node /path/to/relay.mjs check ../relay-checkpoint/handoff.json --baseline "$BASE"
```

The CLI compares that local commit with HEAD and separately counts staged, unstaged and untracked paths. Only counts and commit IDs appear in the baseline report. Review the diff locally. With `--baseline`, changes to recognized test or configuration paths stop `start` for manual review. Other edits prompt a reminder to recheck results. Missing commits stop the comparison. Omit the option for the original workflow.

This is a filename heuristic. It flags legitimate test improvements too. It cannot determine when checks ran, whether an assertion got weaker, or what changed in ignored files. Committed changes are a net diff. A reverted edit may leave no trace. Relay never runs commands from the transcript.

### Check CI for the saved commit

Run this in the trusted checkout where the handoff was created. Replace the repository name with the intended GitHub repository. The command uses the exact saved `workspace.head` even if your branch has advanced. It reports local changes separately from GitHub's combined checks.

```sh
node relay.mjs check ../relay-checkpoint/handoff.json --ci HatcherLabs/hatcher-relay --live
```

Only `--live` contacts GitHub. It uses the authenticated GitHub CLI to read external CI statuses and check runs. For offline review, replace `--live` with `--snapshot FILE` containing a saved [GraphQL response](examples/commit.json). The repository and SHA must match. A missing or mismatched result is `UNKNOWN`. Check the reported state even on exit 0. The report lists up to 100 contexts and counts any omitted entries.

## Data handling and tradeoffs

- The HTML file runs locally, makes no external requests and does not use browser storage. Clearing the app does not clear downloaded files or your clipboard.
- The parser extracts supported user and assistant text blocks. It skips dedicated tool, reasoning and system records. Text pasted manually or quoted by a participant may contain private information or instructions. Review every handoff. Pattern filters can miss secrets or mask benign text.
- Manual file imports support UTF-8 inputs up to 64 MiB. Native log formats can change. If Codex records both event and response streams, Relay picks the stream with more eligible entries, preferring responses on a tie. The selector keeps the first and most recent 499 entries, selecting the first and latest nine by default for long sessions.
- Character budgets are measured in JavaScript string units, not model tokens. Oversized selections keep both ends and show a truncation marker. Manual edits replace the generated text. No private history is bundled with the examples.
- The app and CLI are independent community tools by [Hatcher Labs](https://github.com/HatcherLabs). No affiliation with OpenAI or Anthropic is implied.

## Development

For [independent Linux checks](ci/README.md), run the test script once or configure a systemd timer on a dedicated test machine. This covers the shared parser, browser bundle and CLI.

On Windows x64 with the .NET 10 SDK and WebView2 Runtime, build the HTML first, then test the native UI and publish a portable executable.

```powershell
npm run build
dotnet run --project desktop-tests/Tests.csproj -c Release
dotnet publish desktop/HatcherRelay.csproj -c Release -r win-x64 --self-contained true
```

The desktop tests use synthetic sessions and stand-in executables for all five agents. They compare the prompt, working directory and destination without sending messages to a provider.

Edit the shared parser in `lib/transfer.mjs` and the page in `web/`. Run `npm run build` to regenerate the single-file app, then `npm test` and `npm run demo`. The test suite checks the generated file, parser, project matching, CLI, Git drift and workflow evidence using synthetic inputs.

The Git and GitHub helpers in `vendor/agent-skills` come from [HatcherLabs/agent-skills at 71a5dda](https://github.com/HatcherLabs/agent-skills/tree/71a5dda0e77a7adcadb1a4845dc6e95703dc44d3/core) under the included MIT license.

Contributions are welcome. For parser issues, include a **synthetic** minimal example with the same record structure and the expected visible text. Never attach a real conversation, credentials or private logs.
