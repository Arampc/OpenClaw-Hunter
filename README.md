```
███╗   ██╗ ██████╗ ██╗  ██╗
████╗  ██║██╔═══██╗╚██╗██╔╝
██╔██╗ ██║██║   ██║ ╚███╔╝ 
██║╚██╗██║██║   ██║ ██╔██╗ 
██║ ╚████║╚██████╔╝██╔╝ ██╗
╚═╝  ╚═══╝ ╚═════╝ ╚═╝  ╚═╝
```

# Nox OpenClaw Hunter

**Detect, remove, and isolate OpenClaw autonomous AI agents across your device fleet.**

A cross-platform CLI tool for security teams to identify and neutralize OpenClaw (formerly Clawdbot/Moltbot) installations on managed devices. Features active enforcement, isolation capabilities, and SIEM integration for fleet-wide visibility.

---

## Quick Start

```bash
# Install globally
npm install -g nox-openclaw-detector

# Scan for OpenClaw installations
nox scan

# Remove OpenClaw (preview first)
nox purge --dry-run
sudo nox purge

# Isolate device to prevent re-infection
sudo nox isolate
```

---

## Features

- **Detection** — Comprehensive scanning for OpenClaw CLI binaries, app bundles, configurations, services, processes, Docker containers, and network activity
- **Configuration Analysis** — Extract AI model, communication channels (Telegram, WhatsApp, Slack), and permissions from agent config
- **Enforcement** — Kill processes, stop services, remove binaries and configurations
- **Isolation** — Block gateway ports via firewall, quarantine artifacts, prevent reinstallation
- **Multi-platform** — Full support for macOS, Linux, and Windows
- **MDM Integration** — Export deployment scripts for Jamf Pro, Microsoft Intune, and JumpCloud
- **SIEM Integration** — Send detection/enforcement results to webhooks for alerting

---

## Installation

### From npm

```bash
npm install -g nox-openclaw-detector
```

### From Source

```bash
git clone https://github.com/Arampc/Nox-OpenClaw-Hunter.git
cd Nox-OpenClaw-Hunter
npm install
npm run build
npm link
```

**Requirements:** Node.js 18+ and administrator/root privileges for enforcement actions.

---

## Commands

### `nox scan`

Scan the local system for OpenClaw installations.

```bash
nox scan [options]
```

**Options:**
- `--all-users` — Scan all user directories (requires sudo)
- `--port <port>` — Gateway port to check (default: auto-detect)
- `--json` — Output results in JSON format
- `--webhook <url>` — Send results to webhook URL
- `--webhook-token <token>` — Bearer token for webhook authentication
- `-q, --quiet` — Suppress banner and informational output

**Example Output:**

```
✖ INSTALLED & RUNNING

Detection Details:
┌───────────────┬───────────────┬────────────────────────────────────────┐
│ Component     │ Status        │ Details                                │
├───────────────┼───────────────┼────────────────────────────────────────┤
│ Config        │ Found         │ ~/.clawdbot/clawdbot.json              │
│ AI Model      │ Configured    │ google/gemini-3-flash-preview (google) │
│ Autonomous    │ ENABLED       │ Agent has autonomous execution         │
│ Gateway       │ Listening     │ Port 18789                             │
└───────────────┴───────────────┴────────────────────────────────────────┘
```

### `nox purge`

Permanently remove OpenClaw installations. Kills processes, stops services, removes binaries and configuration.

```bash
nox purge [options]
```

**Options:**
- `--dry-run` — Preview actions without executing
- `-f, --force` — Skip confirmation prompts
- `--json` — Output results in JSON format
- `--webhook <url>` — Send results to webhook URL
- `--webhook-token <token>` — Bearer token for webhook authentication

**Example:**

```bash
# Preview what would be removed
nox purge --dry-run

# Remove everything
sudo nox purge --force
```

### `nox isolate`

Isolate the device from OpenClaw activity. Blocks gateway port, quarantines artifacts, and prevents reinstallation.

```bash
nox isolate [options]
```

**Options:**
- `--port <port>` — Specify port to block (default: auto-detect)
- `--dry-run` — Preview actions without executing
- `--webhook <url>` — Send isolation alert to webhook
- `--webhook-token <token>` — Bearer token for webhook authentication
- `-f, --force` — Skip confirmation prompts

**Subcommands:**

```bash
# Revert all isolation measures
sudo nox isolate revert

# List quarantined items
nox isolate list
```

### `nox export`

Export MDM deployment scripts for fleet-wide detection and enforcement.

```bash
nox export --platform <platform> [options]
```

**Options:**
- `--platform <p>` — MDM platform: `jamf`, `intune`, or `jumpcloud` (required)
- `--mode <m>` — Script mode: `detect` or `enforce` (default: `detect`)
- `--output <dir>` — Output directory (default: `./scripts`)
- `--webhook <url>` — Include webhook URL in generated scripts
- `--webhook-token <token>` — Include webhook token in generated scripts

**Example:**

```bash
# Generate Jamf detection scripts
nox export --platform jamf --mode detect

# Generate Intune enforcement scripts with webhook
nox export --platform intune --mode enforce \
  --webhook https://siem.example.com/webhook \
  --webhook-token SECRET
```

---

## Typical Workflows

### Daily Security Check

```bash
nox scan
```

### Incident Response

```bash
# 1. Detect what's installed
nox scan

# 2. Preview removal
nox purge --dry-run

# 3. Remove OpenClaw
sudo nox purge

# 4. Isolate to prevent re-infection
sudo nox isolate
```

### Reverting Isolation

```bash
sudo nox isolate revert
```

---

## Detection Capabilities

The detector scans for:

| Check | Method |
|-------|--------|
| CLI binary | Known paths + `which` command |
| CLI version | Execute `openclaw --version` |
| App bundle | Check `/Applications/OpenClaw.app` (macOS) |
| State directory | Check `~/.clawdbot`, `~/.moltbot`, `~/.openclaw` |
| Config file | Parse JSON config for model, channels, permissions |
| Service | Check `launchctl`/`systemctl`/`sc` for gateway service |
| Gateway port | TCP connect to detected/configured port |
| Processes | `ps` / `tasklist` for openclaw/clawdbot/moltbot processes |
| Docker | `docker ps` and `docker images` for containers |

### Configuration Analysis

When a config file is found, the scanner extracts:

- **AI Model** — The LLM model (e.g., `claude-3-opus`, `gpt-4`, `gemini-flash`)
- **API Provider** — Provider (anthropic, openai, google, mistral, etc.)
- **Communication Channels** — Telegram, WhatsApp, Slack, Discord, Email, SMS
- **Autonomous Mode** — Whether agent can act without human approval
- **Permissions** — File access, workspace path, native skills

### Platform-Specific Paths

**macOS:**
- CLI: `/usr/local/bin/openclaw`, `/opt/homebrew/bin/openclaw`
- App: `/Applications/OpenClaw.app`
- Config: `~/.clawdbot`, `~/.moltbot`, `~/.openclaw`
- Service: `bot.molt.gateway` (launchd)

**Linux:**
- CLI: `/usr/local/bin/openclaw`, `/usr/bin/openclaw`
- Config: `~/.clawdbot`, `~/.moltbot`, `~/.openclaw`
- Service: `openclaw.service` (systemd)

**Windows:**
- CLI: `%LOCALAPPDATA%\Programs\openclaw\openclaw.exe`
- Config: `%USERPROFILE%\.clawdbot`, `%USERPROFILE%\.openclaw`, `%APPDATA%\OpenClaw`
- Service: Windows Service named `openclaw`

---

## SIEM Integration

Send detection and enforcement results to your SIEM or alerting platform via webhooks.

### Webhook Payload Format

```json
{
  "event": "openclaw.detection",
  "timestamp": "2026-02-03T10:30:00.000Z",
  "severity": "high",
  "host": {
    "hostname": "MacBook-Pro.local",
    "platform": "darwin"
  },
  "nox": {
    "version": "1.0.0",
    "tool": "nox-openclaw-detector"
  },
  "detection": {
    "summary": "installed-and-running",
    "config": {
      "found": true,
      "path": "/Users/jsmith/.clawdbot/clawdbot.json",
      "details": {
        "model": "google/gemini-3-flash-preview",
        "apiProvider": "google",
        "autonomousMode": true,
        "channels": { "telegram": true }
      }
    },
    "gateway": { "found": true, "port": 18789, "listening": true },
    "processes": [
      { "pid": 12345, "name": "clawdbot", "memory": 47185920 }
    ]
  }
}
```

### Event Types

| Event | Description | Severity |
|-------|-------------|----------|
| `openclaw.detection` | Detection scan completed | `high` if running, `medium` if installed |
| `openclaw.enforcement` | Enforcement actions completed | `high` if failures, `medium` otherwise |
| `openclaw.isolation` | Isolation actions completed | `critical` if failures, `high` otherwise |

### Authentication

Use bearer token authentication:

```bash
nox scan --webhook https://siem.example.com/webhook --webhook-token YOUR_SECRET_TOKEN
```

---

## MDM Deployment

Export deployment scripts for your MDM platform:

```bash
# Jamf Pro (macOS)
nox export --platform jamf --mode detect

# Microsoft Intune (Windows/macOS)
nox export --platform intune --mode detect

# JumpCloud (all platforms)
nox export --platform jumpcloud --mode detect
```

See detailed integration guides:
- [Jamf Pro Integration](docs/jamf.md)
- [Microsoft Intune Integration](docs/intune.md)
- [JumpCloud Integration](docs/jumpcloud.md)

---

## Exit Codes

| Code | Constant | Meaning |
|------|----------|---------|
| 0 | `CLEAN` | OpenClaw not installed |
| 1 | `DETECTED` | OpenClaw detected |
| 2 | `ERROR` | Script/runtime error |
| 3 | `REMEDIATED` | Enforcement successful |
| 4 | `ENFORCE_FAILED` | Enforcement failed |
| 5 | `ISOLATED` | Isolation applied |

---

## Configuration

### Environment Variables

| Variable | Description |
|----------|-------------|
| `NOX_DEBUG` | Enable debug logging (set to `1`) |
| `NOX_WEBHOOK_URL` | Default webhook URL |
| `NOX_WEBHOOK_TOKEN` | Default webhook token |

### Global Options

| Option | Description |
|--------|-------------|
| `--debug` | Enable debug logging |
| `-v, --version` | Output version number |
| `-h, --help` | Display help |

---

## Troubleshooting

### Permission Errors

The `purge` and `isolate` commands require administrator privileges:

```bash
# macOS/Linux
sudo nox purge
sudo nox isolate

# Windows (run as Administrator)
nox purge
nox isolate
```

**Tip:** Use `--dry-run` to preview actions without requiring sudo.

### Webhook Failures

1. Verify the webhook URL is accessible from the device
2. Check firewall rules allow outbound HTTPS
3. Validate bearer token if using authentication
4. Use `--debug` flag to see detailed error messages

### Detection Not Finding Known Installation

1. Ensure you're scanning the correct user (`--all-users` for system-wide scan)
2. Check if OpenClaw is using a non-standard installation path
3. Use `--debug` to see detailed detection steps

### Port Blocking Not Working

The tool only blocks ports where OpenClaw is actually detected. If no gateway is found:
- Use `--port <port>` to explicitly specify the port
- Check if OpenClaw is using a non-standard port

---

## Development

### Building

```bash
npm run build
```

### Running from Source

```bash
npm run start -- scan --json
```

### Project Structure

```
nox-openclaw-detector/
├── src/
│   ├── index.ts          # Entry point
│   ├── cli.ts            # Command definitions
│   ├── branding.ts       # Version and branding
│   ├── commands/         # Command handlers
│   ├── detector/         # Detection modules
│   ├── enforcer/         # Enforcement modules
│   ├── isolator/         # Isolation modules
│   ├── reporter/         # Output formatting
│   ├── platform/         # OS-specific code
│   ├── mdm/              # MDM integrations
│   ├── types/            # TypeScript types
│   └── utils/            # Utilities
├── bin/
│   └── nox.js            # CLI executable
├── docs/                 # Documentation
└── scripts/              # Generated MDM scripts
```

---

## License

Copyright 2026 Nox Security. All rights reserved.

## Support

- Email: arampeleschen@gmail.com
- Issues: https://github.com/Arampc/Nox-OpenClaw-Hunter/issues
