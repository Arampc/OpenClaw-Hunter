/**
 * JumpCloud MDM integration module.
 * Generates JumpCloud-specific deployment scripts and documentation.
 */

import { VERSION, COMPANY } from '../branding.js';
import {
  generateDetectShellScript,
  getDetectShellMetadata,
  type DetectShellOptions,
} from './templates/detect.sh.js';
import {
  generateDetectPowerShellScript,
  getDetectPowerShellMetadata,
  type DetectPowerShellOptions,
} from './templates/detect.ps1.js';
import {
  generateEnforceShellScript,
  getEnforceShellMetadata,
  type EnforceShellOptions,
} from './templates/enforce.sh.js';
import {
  generateEnforcePowerShellScript,
  getEnforcePowerShellMetadata,
  type EnforcePowerShellOptions,
} from './templates/enforce.ps1.js';

export interface JumpCloudScriptOptions {
  webhookUrl?: string;
  webhookToken?: string;
  gatewayPort?: number;
  verbose?: boolean;
  quarantine?: boolean;
}

export interface JumpCloudCommand {
  name: string;
  command: string;
  commandType: 'linux' | 'mac' | 'windows';
  shell: string;
  user: string;
  sudo: boolean;
  timeout: number;
  files?: string[];
  launchType: 'manual' | 'trigger';
  trigger?: string;
  scheduleRepeatType?: 'day' | 'week' | 'month';
  schedule?: string;
}

/**
 * Generate JumpCloud-formatted macOS/Linux detection command.
 */
export function generateJumpCloudUnixDetectCommand(
  options: JumpCloudScriptOptions = {},
  platform: 'mac' | 'linux' = 'mac'
): JumpCloudCommand {
  const scriptOptions: DetectShellOptions = {
    webhookUrl: options.webhookUrl,
    webhookToken: options.webhookToken,
    gatewayPort: options.gatewayPort,
    verbose: options.verbose,
  };

  const script = generateDetectShellScript(scriptOptions);

  return {
    name: `Nox OpenClaw Detection (${platform === 'mac' ? 'macOS' : 'Linux'})`,
    command: script,
    commandType: platform,
    shell: '/bin/bash',
    user: 'root',
    sudo: true,
    timeout: 120,
    launchType: 'trigger',
    trigger: 'nox-openclaw-detect',
    scheduleRepeatType: 'day',
  };
}

/**
 * Generate JumpCloud-formatted macOS/Linux enforcement command.
 */
export function generateJumpCloudUnixEnforceCommand(
  options: JumpCloudScriptOptions = {},
  platform: 'mac' | 'linux' = 'mac'
): JumpCloudCommand {
  const scriptOptions: EnforceShellOptions = {
    webhookUrl: options.webhookUrl,
    webhookToken: options.webhookToken,
    gatewayPort: options.gatewayPort,
    verbose: options.verbose,
    quarantine: options.quarantine,
  };

  const script = generateEnforceShellScript(scriptOptions);

  return {
    name: `Nox OpenClaw Enforcement (${platform === 'mac' ? 'macOS' : 'Linux'})`,
    command: script,
    commandType: platform,
    shell: '/bin/bash',
    user: 'root',
    sudo: true,
    timeout: 300,
    launchType: 'manual',
  };
}

/**
 * Generate JumpCloud-formatted Windows detection command.
 */
export function generateJumpCloudWindowsDetectCommand(
  options: JumpCloudScriptOptions = {}
): JumpCloudCommand {
  const scriptOptions: DetectPowerShellOptions = {
    webhookUrl: options.webhookUrl,
    webhookToken: options.webhookToken,
    gatewayPort: options.gatewayPort,
    verbose: options.verbose,
  };

  const script = generateDetectPowerShellScript(scriptOptions);

  return {
    name: 'Nox OpenClaw Detection (Windows)',
    command: script,
    commandType: 'windows',
    shell: 'powershell',
    user: 'root', // JumpCloud uses 'root' to mean SYSTEM on Windows
    sudo: true,
    timeout: 120,
    launchType: 'trigger',
    trigger: 'nox-openclaw-detect',
    scheduleRepeatType: 'day',
  };
}

/**
 * Generate JumpCloud-formatted Windows enforcement command.
 */
export function generateJumpCloudWindowsEnforceCommand(
  options: JumpCloudScriptOptions = {}
): JumpCloudCommand {
  const scriptOptions: EnforcePowerShellOptions = {
    webhookUrl: options.webhookUrl,
    webhookToken: options.webhookToken,
    gatewayPort: options.gatewayPort,
    verbose: options.verbose,
    quarantine: options.quarantine,
  };

  const script = generateEnforcePowerShellScript(scriptOptions);

  return {
    name: 'Nox OpenClaw Enforcement (Windows)',
    command: script,
    commandType: 'windows',
    shell: 'powershell',
    user: 'root',
    sudo: true,
    timeout: 300,
    launchType: 'manual',
  };
}

/**
 * Generate JumpCloud API payload for command creation.
 */
export function generateJumpCloudApiPayload(command: JumpCloudCommand): object {
  return {
    name: command.name,
    command: command.command,
    commandType: command.commandType,
    shell: command.shell,
    user: command.user,
    sudo: command.sudo,
    timeout: `${command.timeout}`,
    launchType: command.launchType,
    trigger: command.trigger,
    scheduleRepeatType: command.scheduleRepeatType,
    // Additional JumpCloud-specific fields
    files: command.files || [],
    commandRunners: [],
    systems: [],
    systemGroups: [],
  };
}

/**
 * Generate JumpCloud System Insights custom fact script.
 */
export function generateJumpCloudSystemInsightsFact(): string {
  return `#!/bin/bash
# ==============================================================================
# Nox OpenClaw Detection - JumpCloud System Insights Custom Fact
# ==============================================================================
# Generated by nox-openclaw-detector v${VERSION}
# ${COMPANY} - https://nox.security
#
# This script creates a custom fact for JumpCloud System Insights
# to report OpenClaw installation status.
#
# Fact Name: nox_openclaw_status
# Values: not_installed, installed, running
# ==============================================================================

# Determine status
STATUS="not_installed"

# Check CLI binary
if command -v openclaw &>/dev/null; then
    STATUS="installed"
fi

# Check common paths
for path in /usr/local/bin/openclaw /opt/homebrew/bin/openclaw /usr/bin/openclaw; do
    if [[ -f "$path" ]]; then
        STATUS="installed"
        break
    fi
done

# Check app bundle (macOS)
if [[ -d "/Applications/OpenClaw.app" ]]; then
    STATUS="installed"
fi

# Check config directory
if [[ -d "$HOME/.openclaw" ]] || [[ -d "/Users/"*"/.openclaw" ]] || [[ -d "/home/"*"/.openclaw" ]]; then
    STATUS="installed"
fi

# Check if running
if pgrep -f "openclaw" > /dev/null 2>&1; then
    STATUS="running"
fi

# Check gateway port
if command -v nc &>/dev/null && nc -z localhost 18789 2>/dev/null; then
    STATUS="running"
fi

# Output for JumpCloud System Insights
echo "$STATUS"
`;
}

/**
 * Generate JumpCloud deployment documentation.
 */
export function generateJumpCloudDocumentation(): string {
  return `# JumpCloud Integration Guide

## Overview

This guide explains how to deploy Nox OpenClaw detection and enforcement scripts via JumpCloud for fleet-wide management of Windows, macOS, and Linux devices.

Generated by nox-openclaw-detector v${VERSION}
${COMPANY} - https://nox.security

## Prerequisites

- JumpCloud account with Device Management
- JumpCloud agent installed on managed devices
- Admin access to JumpCloud console
- Devices enrolled in JumpCloud

## Quick Start

1. Create commands in JumpCloud
2. Assign to device groups
3. Set up triggers or schedules
4. Monitor results via Commands Results

## Command Setup

### Step 1: Add Detection Command (macOS/Linux)

1. Navigate to **Device Management > Commands**
2. Click **+** (Add Command)
3. Configure:
   - **Name:** Nox OpenClaw Detection (macOS)
   - **Command:** Paste shell script content
   - **Command Type:** Mac (or Linux)
   - **Run As:** Root
   - **Timeout:** 120 seconds
4. Under **Launch Options:**
   - **Launch Type:** Trigger
   - **Trigger Name:** nox-openclaw-detect
   - **Schedule:** Repeat Daily (optional)
5. Click **Save**

### Step 2: Add Detection Command (Windows)

1. Navigate to **Device Management > Commands**
2. Click **+** (Add Command)
3. Configure:
   - **Name:** Nox OpenClaw Detection (Windows)
   - **Command:** Paste PowerShell script content
   - **Command Type:** Windows
   - **Shell:** PowerShell
   - **Run As:** Administrator
   - **Timeout:** 120 seconds
4. Under **Launch Options:**
   - **Launch Type:** Trigger
   - **Trigger Name:** nox-openclaw-detect
   - **Schedule:** Repeat Daily (optional)
5. Click **Save**

### Step 3: Add Enforcement Commands

Repeat the above steps for enforcement scripts:
- Use longer timeout (300 seconds)
- Set Launch Type to Manual (for on-demand remediation)
- Or set up triggers for automated remediation

### Step 4: Assign to Device Groups

1. Open the command
2. Click **Device Groups** tab
3. Select target groups
4. Click **Save**

Or assign to individual systems:
1. Click **Systems** tab
2. Select target systems
3. Click **Save**

## Automated Workflows

### Scheduled Detection

Run detection daily across your fleet:

1. Set command Launch Type to **Trigger + Repeat**
2. Configure Schedule:
   - Repeat Type: Day
   - Repeat Interval: 1
   - Scheduled Time: 02:00 (off-hours recommended)

### Event-Based Remediation

Use JumpCloud's API to trigger remediation when detection finds OpenClaw:

\`\`\`bash
# Trigger remediation via API
curl -X POST "https://console.jumpcloud.com/api/command/trigger/nox-openclaw-enforce" \\
  -H "x-api-key: YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"systemIds": ["system_id_here"]}'
\`\`\`

### Webhook Integration

The scripts can send results to your SIEM. Configure webhook URL and token in the script before uploading:

1. Edit script content
2. Set WEBHOOK_URL and WEBHOOK_TOKEN variables
3. Save and deploy

## System Insights Integration

### Add Custom Fact

Use System Insights to track OpenClaw status across your fleet:

1. Navigate to **Device Management > Commands**
2. Create a new command with the System Insights fact script
3. Configure:
   - **Name:** Nox OpenClaw Status Fact
   - **Run As:** Root
   - **Schedule:** Repeat Daily
4. Assign to all devices

### Query via System Insights

Once the fact is populated, query via JumpCloud console or API:

\`\`\`bash
# Query systems with OpenClaw installed
curl -X POST "https://console.jumpcloud.com/api/v2/systeminsights/query" \\
  -H "x-api-key: YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "query": "SELECT * FROM system_info WHERE nox_openclaw_status = \"installed\""
  }'
\`\`\`

## Monitoring Results

### Command Results

1. Navigate to **Device Management > Commands**
2. Click on a command
3. Select **Results** tab
4. Filter by:
   - Exit Code
   - Date Range
   - System

### Exit Codes

| Code | Detection Meaning | Enforcement Meaning |
|------|------------------|---------------------|
| 0 | Not detected | Enforcement successful |
| 1 | Detected | Enforcement partially failed |
| 2 | Script error | Script error |
| 3 | N/A | Nothing to enforce |

### Create Alerts

Set up webhook notifications for command failures:

1. Navigate to **Settings > Webhooks**
2. Add webhook URL
3. Select events:
   - Command results
   - Specific exit codes

## API Integration

### Create Command via API

\`\`\`bash
curl -X POST "https://console.jumpcloud.com/api/commands" \\
  -H "x-api-key: YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "Nox OpenClaw Detection",
    "command": "#!/bin/bash\\n# Script content here...",
    "commandType": "mac",
    "shell": "/bin/bash",
    "user": "root",
    "sudo": true,
    "timeout": "120",
    "launchType": "trigger",
    "trigger": "nox-openclaw-detect"
  }'
\`\`\`

### Run Command on Demand

\`\`\`bash
# Run on specific systems
curl -X POST "https://console.jumpcloud.com/api/commands/{command_id}/run" \\
  -H "x-api-key: YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"systems": ["system_id_1", "system_id_2"]}'
\`\`\`

### Get Command Results

\`\`\`bash
curl -X GET "https://console.jumpcloud.com/api/commands/{command_id}/results" \\
  -H "x-api-key: YOUR_API_KEY" \\
  -H "Content-Type: application/json"
\`\`\`

## Device Groups for Targeting

Create device groups for OpenClaw management:

### All Managed Devices
- Include all systems for detection

### OpenClaw Detected
- Dynamic group based on command exit codes
- Use for targeted remediation

### High-Risk Devices
- Combine with other security criteria
- Priority for immediate enforcement

## Best Practices

1. **Start with detection only** - understand scope before enforcement
2. **Use device groups** - organize targeting by OS and risk level
3. **Schedule off-hours** - minimize user impact
4. **Monitor results** - review exit codes and outputs
5. **Test in pilot group** - validate before fleet-wide deployment
6. **Enable webhooks** - integrate with SIEM for alerting

## Troubleshooting

### Command Not Running

1. Verify JumpCloud agent is running on device
2. Check device group assignment
3. Verify trigger name if using triggers
4. Check agent logs:
   - macOS/Linux: \`/var/log/jcagent.log\`
   - Windows: \`C:\\Windows\\Temp\\jcagent.log\`

### Permission Errors

1. Verify command runs as root/Administrator
2. Check sudo is enabled
3. Verify script has correct permissions

### Timeout Issues

1. Increase timeout value (default 120s may be insufficient)
2. Check for hung processes
3. Simplify script if possible

## Support

For issues or questions:
- Email: support@nox.security
- Documentation: https://docs.nox.security/jumpcloud
`;
}

/**
 * Get all JumpCloud exports.
 */
export function getJumpCloudExports(options: JumpCloudScriptOptions = {}) {
  return {
    macDetectCommand: generateJumpCloudUnixDetectCommand(options, 'mac'),
    macEnforceCommand: generateJumpCloudUnixEnforceCommand(options, 'mac'),
    linuxDetectCommand: generateJumpCloudUnixDetectCommand(options, 'linux'),
    linuxEnforceCommand: generateJumpCloudUnixEnforceCommand(options, 'linux'),
    windowsDetectCommand: generateJumpCloudWindowsDetectCommand(options),
    windowsEnforceCommand: generateJumpCloudWindowsEnforceCommand(options),
    systemInsightsFact: generateJumpCloudSystemInsightsFact(),
    documentation: generateJumpCloudDocumentation(),
    metadata: {
      platform: 'jumpcloud',
      displayName: 'JumpCloud',
      supportedOS: ['Windows', 'macOS', 'Linux'],
      version: VERSION,
    },
  };
}
