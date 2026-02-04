![OpenClaw Hunter](./repo.png)

# OpenClaw Hunter

**Hunt, purge, and isolate OpenClaw AI agents across your fleet.**

---

## Installation

```bash
npm install -g nox-openclaw-hunter
```

Or from source:

```bash
git clone https://github.com/Arampc/OpenClaw-Hunter.git
cd OpenClaw-Hunter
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

**Example output** (when OpenClaw is detected):

```
┌────────────────────┬──────────────────────────────────────────────────┐
│ Status             │ Installed & Running                              │
├────────────────────┼──────────────────────────────────────────────────┤
│ Hostname           │ {Hostname}                                       │
├────────────────────┼──────────────────────────────────────────────────┤
│ Platform           │ {Type}                                           │
├────────────────────┼──────────────────────────────────────────────────┤
│ Timestamp          │ 2026-02-04T13:35:09.008Z                         │
└────────────────────┴──────────────────────────────────────────────────┘

Detection Details:
┌───────────────┬───────────────┬────────────────────────────────────────┐
│ Component     │ Status        │ Details                                │
├───────────────┼───────────────┼────────────────────────────────────────┤
│ CLI Binary    │ Found         │ /Users/{path}                          │
├───────────────┼───────────────┼────────────────────────────────────────┤
│ App Bundle    │ {}            │ -                                      │
├───────────────┼───────────────┼────────────────────────────────────────┤
│ State Dir     │ Found         │ /Users/{path}/.openclaw                │
├───────────────┼───────────────┼────────────────────────────────────────┤
│ Config        │ Found         │ /Users/{path}/.openclaw/opencl…        │
├───────────────┼───────────────┼────────────────────────────────────────┤
│ AI Model      │ Configured    │ google/gemini-3-flash-preview (e.g.)   │
├───────────────┼───────────────┼────────────────────────────────────────┤
│ Autonomous    │ ENABLED       │ Agent has autonomous execution         │
├───────────────┼───────────────┼────────────────────────────────────────┤
│ Service       │ Running       │ ai.openclaw.gateway                    │
├───────────────┼───────────────┼────────────────────────────────────────┤
│ Gateway       │ Listening     │ Port 18789                             │
├───────────────┼───────────────┼────────────────────────────────────────┤
│ Docker        │ Not found     │ -                                      │
└───────────────┴───────────────┴────────────────────────────────────────┘

Agent Permissions:
┌──────────────────────────────────────────────────┐
│ Granted Permissions                              │
├──────────────────────────────────────────────────┤
│ workspace: /Users/{path}/.openclaw/works…        │
└──────────────────────────────────────────────────┘

Running Processes:
┌──────┬──────────────────┬──────┬─────────┐
│ PID  │ Name             │ User │ Memory  │
├──────┼──────────────────┼──────┼─────────┤
│ 6688 │ openclaw-gateway │ -    │ 385.1MB │
├──────┼──────────────────┼──────┼─────────┤
│ 4861 │ openclaw         │ -    │ 54.9MB  │
├──────┼──────────────────┼──────┼─────────┤
│ 4888 │ openclaw-onboard │ -    │ 381.8MB │
└──────┴──────────────────┴──────┴─────────┘
```

### `nox purge`

Purge all OpenClaw components from the system.

```bash
nox purge --dry-run         # Preview what will be purged
sudo nox purge              # Execute purge
sudo nox purge --force      # Skip confirmation
```

**Example output** (after a successful purge):

```
Enforcement Results:

┌────────────────┬────────────────────────────────┬──────────┬────────────┐
│ Action         │ Target                         │ Status   │ Details    │
├────────────────┼────────────────────────────────┼──────────┼────────────┤
│ process-kill   │ openclaw-gateway               │ Success  │            │
├────────────────┼────────────────────────────────┼──────────┼────────────┤
│ process-kill   │ openclaw                       │ Success  │            │
├────────────────┼────────────────────────────────┼──────────┼────────────┤
│ process-kill   │ openclaw-onboard               │ Success  │            │
├────────────────┼────────────────────────────────┼──────────┼────────────┤
│ service-stop   │ ai.openclaw.gateway            │ Success  │            │
├────────────────┼────────────────────────────────┼──────────┼────────────┤
│ binary-remove  │ /usr/local/bin/openclaw        │ Success  │            │
├────────────────┼────────────────────────────────┼──────────┼────────────┤
│ config-remove  │ /Users/{user}/.openclaw        │ Success  │            │
└────────────────┴────────────────────────────────┴──────────┴────────────┘

Summary:
  Total: 6
  Success: 6
  Failed: 0
  Skipped: 0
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
| Gateway | TCP port scan (auto-detects port) |
| Processes | Process name matching |
| Service | `launchctl` / `systemctl` / `sc` |
| Docker | Containers and images |

---

## MDM Deployment

OpenClaw Hunter can be deployed across your fleet via **MDM (Mobile Device Management)**. Use `nox export` to generate scripts (or download the scripts `nox-scan`, `nox-purge.sh`), then add them to your MDM.

**Supported MDMs:**

| MDM | Platforms | Modes |
|-----|-----------|--------|
| **Jamf** | macOS | detect, purge |
| **Intune** | Windows, macOS | detect, purge |
| **JumpCloud** | Windows, macOS, Linux | detect, purge (enforce) |

<details>
<summary><strong>JumpCloud — add the script step-by-step</strong></summary>

![JumpCloud Commands](docs/jumpcloud.jpeg)

### 1. Generate the scripts

From your machine (with OpenClaw Hunter installed):

```bash
# Detection (recommended first)
nox export --platform jumpcloud --mode detect --output ./jumpcloud-scripts

This creates `nox-scan.sh` (macOS/Linux) and `nox-scan.ps1` (Windows) in `./jumpcloud-scripts`.

Alternatively, you can simply copy the generated scripts directly from the code repository (if you do not want to use the `nox export` command):

- For detection:  
  - Copy `nox-scan.sh` (for macOS/Linux)  
  - Copy `nox-scan.ps1` (for Windows)

- For purge:  
  - Copy `nox-purge.sh` (for macOS/Linux)  
  - Copy `nox-purge.ps1` (for Windows)

You can find these scripts in the appropriate directory in the repository and upload them to your MDM or management portal as needed.

### 2. Create a Command in JumpCloud

1. In JumpCloud, go to **Device Management → Commands**.
2. Click **+** (Add Command).
3. Set **Name**, e.g. `Nox OpenClaw Detection (macOS)`.
4. Paste the **full contents** of `nox-scan.sh` into **Command**.
5. Set **Command Type** to **Mac** (or **Linux** / **Windows** for the matching script).
6. Set **Run As** to **Root** (required for full detection).
7. Set **Timeout** to **120** seconds.
8. Under **Launch Options**, choose **Trigger** and set **Trigger Name** to e.g. `nox-openclaw-detect`, or **Schedule** (e.g. daily).
9. Click **Save**.

### 3. Repeat for each OS (and optionally enforcement)

- **macOS**: Command Type **Mac**, script `nox-scan.sh`.
- **Linux**: Command Type **Linux**, same `nox-scan.sh`.
- **Windows**: Command Type **Windows**, script `nox-scan.ps1`, **Shell** = PowerShell, **Run As** = Administrator.

For **purge**, generate and add the purge scripts the same way:

```bash
nox export --platform jumpcloud --mode purge --output ./jumpcloud-scripts
```

Use `nox-purge.sh` (macOS/Linux) and `nox-purge.ps1` (Windows), and set a longer **Timeout** (e.g. 300 seconds).

### 4. Assign to devices

Open the command → **Device Groups** (or **Systems**) tab → select the groups or systems to run the script on → **Save**.

</details>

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

MIT

---

**Support:** arampeleschen@gmail.com, ilai.goldschmidt@gmail.com  
**Issues:** [github.com/Arampc/OpenClaw-Hunter/issues](https://github.com/Arampc/OpenClaw-Hunter/issues)

---

**OpenClaw Hunter ©**
