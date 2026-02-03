```
███╗   ██╗ ██████╗ ██╗  ██╗
████╗  ██║██╔═══██╗╚██╗██╔╝
██╔██╗ ██║██║   ██║ ╚███╔╝ 
██║╚██╗██║██║   ██║ ██╔██╗ 
██║ ╚████║╚██████╔╝██╔╝ ██╗
╚═╝  ╚═══╝ ╚═════╝ ╚═╝  ╚═╝
```

# Nox OpenClaw Hunter

**Hunt, purge, and isolate OpenClaw AI agents across your fleet.**

---

## Installation

```bash
npm install -g nox-openclaw-hunter
```

Or from source:

```bash
git clone https://github.com/Arampc/Nox-OpenClaw-Hunter.git
cd Nox-OpenClaw-Hunter
npm install && npm run build && npm link
```

> Requires Node.js 18+

---

## Commands

### `nox scan`

Hunt for OpenClaw installations on the system.

```bash
nox scan                    # Scan current user
nox scan --all-users        # Scan all users (requires sudo)
nox scan --json             # Output as JSON
nox scan --yaml             # Output as YAML
```

### `nox purge`

Purge all OpenClaw components from the system.

```bash
nox purge --dry-run         # Preview what will be purged
sudo nox purge              # Execute purge
sudo nox purge --force      # Skip confirmation
```

### `nox isolate`

Isolate the device by blocking ports, quarantining files, and preventing reinstallation.

```bash
nox isolate --dry-run       # Preview isolation actions
sudo nox isolate            # Apply isolation
sudo nox isolate revert     # Revert isolation
nox isolate list            # List quarantined items
```

### `nox export`

Generate MDM deployment scripts for fleet-wide hunting.

```bash
nox export --platform jamf --mode detect
nox export --platform intune --mode purge
nox export --platform jumpcloud --mode detect --webhook https://siem.example.com
```

**Supported platforms:** `jamf`, `intune`, `jumpcloud`

---

## What It Detects

| Component | Detection Method |
|-----------|------------------|
| CLI Binary | Known paths, `which` lookup |
| App Bundle | `/Applications/OpenClaw.app` (macOS) |
| Config | `~/.openclaw`, `~/.clawdbot`, `~/.moltbot` |
| Service | `launchctl` / `systemctl` / `sc` |
| Gateway | TCP port scan (default: 18789) |
| Processes | Process name matching |
| Docker | Containers and images |

---

## Webhook Integration

Send results to your SIEM or alerting system:

```bash
nox scan --webhook https://siem.example.com --webhook-token SECRET
nox purge --webhook https://siem.example.com --webhook-token SECRET
nox isolate --webhook https://siem.example.com --webhook-token SECRET
```

---

## Exit Codes

| Code | Status | Description |
|------|--------|-------------|
| 0 | `CLEAN` | Not detected |
| 1 | `DETECTED` | OpenClaw found |
| 2 | `ERROR` | Runtime error |
| 3 | `REMEDIATED` | Purge successful |
| 4 | `PURGE_FAILED` | Purge failed |
| 5 | `ISOLATED` | Isolation applied |

---

## Platform Support

- **macOS** — Full support (CLI, app bundle, launchd services)
- **Linux** — Full support (CLI, systemd services)
- **Windows** — Full support (CLI, Windows services)

---

## License

Copyright 2026 Nox Security. All rights reserved.

---

**Support:** arampeleschen@gmail.com, ilai.goldschmidt@gmail.com  
**Issues:** [github.com/Arampc/Nox-OpenClaw-Hunter/issues](https://github.com/Arampc/Nox-OpenClaw-Hunter/issues)
