/**
 * Jamf Pro MDM integration module.
 * Generates Jamf-specific deployment scripts and documentation.
 */

import { VERSION, COMPANY } from '../branding.js';
import {
  generateDetectShellScript,
  getDetectShellMetadata,
  type DetectShellOptions,
} from './templates/detect.sh.js';
import {
  generateEnforceShellScript,
  getEnforceShellMetadata,
  type EnforceShellOptions,
} from './templates/enforce.sh.js';

export interface JamfScriptOptions {
  webhookUrl?: string;
  webhookToken?: string;
  gatewayPort?: number;
  verbose?: boolean;
  quarantine?: boolean;
}

export interface JamfScript {
  filename: string;
  content: string;
  description: string;
  jamfCategory: string;
  priority: 'Before' | 'After' | 'At Reboot';
  parameters: JamfParameter[];
}

export interface JamfParameter {
  number: number;
  label: string;
  description: string;
  required: boolean;
  defaultValue?: string;
}

/**
 * Generate Jamf-formatted detection script.
 */
export function generateJamfDetectScript(options: JamfScriptOptions = {}): JamfScript {
  const scriptOptions: DetectShellOptions = {
    webhookUrl: options.webhookUrl,
    webhookToken: options.webhookToken,
    gatewayPort: options.gatewayPort,
    verbose: options.verbose,
  };

  // Add Jamf-specific wrapper with parameter handling
  const baseScript = generateDetectShellScript(scriptOptions);
  const jamfScript = wrapWithJamfParameters(baseScript, 'detect');

  return {
    filename: 'nox-detect-openclaw.sh',
    content: jamfScript,
    description: 'Jamf Pro detection script for OpenClaw AI agent',
    jamfCategory: 'Security',
    priority: 'Before',
    parameters: getJamfDetectParameters(),
  };
}

/**
 * Generate Jamf-formatted enforcement script.
 */
export function generateJamfEnforceScript(options: JamfScriptOptions = {}): JamfScript {
  const scriptOptions: EnforceShellOptions = {
    webhookUrl: options.webhookUrl,
    webhookToken: options.webhookToken,
    gatewayPort: options.gatewayPort,
    verbose: options.verbose,
    quarantine: options.quarantine,
  };

  const baseScript = generateEnforceShellScript(scriptOptions);
  const jamfScript = wrapWithJamfParameters(baseScript, 'enforce');

  return {
    filename: 'nox-enforce-openclaw.sh',
    content: jamfScript,
    description: 'Jamf Pro enforcement script for OpenClaw AI agent removal',
    jamfCategory: 'Security',
    priority: 'Before',
    parameters: getJamfEnforceParameters(),
  };
}

/**
 * Wrap script with Jamf parameter handling.
 */
function wrapWithJamfParameters(script: string, mode: 'detect' | 'enforce'): string {
  const parameterHandling = `
# ==============================================================================
# Jamf Pro Parameter Handling
# ==============================================================================
# Parameters passed from Jamf Pro policy:
# $1 - Mount Point (usually /)
# $2 - Computer Name
# $3 - Username of currently logged-in user
# $4 - Parameter 4 (custom)
# $5 - Parameter 5 (custom)
# ...
# ==============================================================================

# Jamf parameters
JAMF_MOUNT_POINT="\${1:-/}"
JAMF_COMPUTER_NAME="\${2:-$(hostname)}"
JAMF_USERNAME="\${3:-}"

# Custom parameters
${mode === 'detect' ? `
PARAM_WEBHOOK_URL="\${4:-}"
PARAM_WEBHOOK_TOKEN="\${5:-}"
PARAM_VERBOSE="\${6:-false}"
` : `
PARAM_WEBHOOK_URL="\${4:-}"
PARAM_WEBHOOK_TOKEN="\${5:-}"
PARAM_QUARANTINE="\${6:-false}"
PARAM_VERBOSE="\${7:-false}"
`}

# Override webhook settings if provided via Jamf parameters
if [[ -n "$PARAM_WEBHOOK_URL" ]]; then
    WEBHOOK_URL="$PARAM_WEBHOOK_URL"
fi

if [[ -n "$PARAM_WEBHOOK_TOKEN" ]]; then
    WEBHOOK_TOKEN="$PARAM_WEBHOOK_TOKEN"
fi

# Log Jamf context
echo "Jamf Pro Context:"
echo "  Mount Point: $JAMF_MOUNT_POINT"
echo "  Computer: $JAMF_COMPUTER_NAME"
echo "  User: $JAMF_USERNAME"
echo ""

`;

  // Insert parameter handling after the initial comments
  const lines = script.split('\n');
  const insertIndex = lines.findIndex(line => line.startsWith('set -'));
  
  if (insertIndex !== -1) {
    lines.splice(insertIndex, 0, parameterHandling);
  }

  return lines.join('\n');
}

/**
 * Get Jamf parameter definitions for detect script.
 */
function getJamfDetectParameters(): JamfParameter[] {
  return [
    {
      number: 4,
      label: 'Webhook URL',
      description: 'URL to send detection results (optional)',
      required: false,
    },
    {
      number: 5,
      label: 'Webhook Token',
      description: 'Bearer token for webhook authentication (optional)',
      required: false,
    },
    {
      number: 6,
      label: 'Verbose Mode',
      description: 'Enable verbose logging (true/false)',
      required: false,
      defaultValue: 'false',
    },
  ];
}

/**
 * Get Jamf parameter definitions for enforce script.
 */
function getJamfEnforceParameters(): JamfParameter[] {
  return [
    {
      number: 4,
      label: 'Webhook URL',
      description: 'URL to send enforcement results (optional)',
      required: false,
    },
    {
      number: 5,
      label: 'Webhook Token',
      description: 'Bearer token for webhook authentication (optional)',
      required: false,
    },
    {
      number: 6,
      label: 'Quarantine Mode',
      description: 'Move files to quarantine instead of deleting (true/false)',
      required: false,
      defaultValue: 'false',
    },
    {
      number: 7,
      label: 'Verbose Mode',
      description: 'Enable verbose logging (true/false)',
      required: false,
      defaultValue: 'false',
    },
  ];
}

/**
 * Generate Jamf Pro extension attribute for inventory.
 */
export function generateJamfExtensionAttribute(): string {
  return `#!/bin/bash
# ==============================================================================
# Nox OpenClaw Detection - Jamf Extension Attribute
# ==============================================================================
# Generated by nox-openclaw-detector v${VERSION}
# ${COMPANY} - https://nox.security
#
# This extension attribute reports OpenClaw installation status to Jamf Pro
# for use in Smart Groups and reporting.
#
# Data Type: String
# Input Type: Script
# ==============================================================================

OPENCLAW_STATUS="Not Installed"

# Check CLI binary
if command -v openclaw &>/dev/null; then
    OPENCLAW_STATUS="Installed"
fi

# Check common paths
for path in /usr/local/bin/openclaw /opt/homebrew/bin/openclaw; do
    if [[ -f "$path" ]]; then
        OPENCLAW_STATUS="Installed"
        break
    fi
done

# Check app bundle
if [[ -d "/Applications/OpenClaw.app" ]]; then
    OPENCLAW_STATUS="Installed"
fi

# Check config directory
if [[ -d "$HOME/.openclaw" ]] || [[ -d "/Users/"*"/.openclaw" ]]; then
    OPENCLAW_STATUS="Installed"
fi

# Check if running
if pgrep -f "openclaw" > /dev/null 2>&1; then
    OPENCLAW_STATUS="Running"
fi

# Check gateway port
if nc -z localhost 18789 2>/dev/null; then
    OPENCLAW_STATUS="Running"
fi

echo "<result>$OPENCLAW_STATUS</result>"
`;
}

/**
 * Generate Jamf deployment documentation.
 */
export function generateJamfDocumentation(): string {
  return `# Jamf Pro Integration Guide

## Overview

This guide explains how to deploy Nox OpenClaw detection and enforcement scripts via Jamf Pro for fleet-wide management of macOS devices.

Generated by nox-openclaw-detector v${VERSION}
${COMPANY} - https://nox.security

## Prerequisites

- Jamf Pro 10.x or later
- macOS 10.15+ managed devices
- Admin access to Jamf Pro console

## Quick Start

1. Upload the detection script to Jamf Pro
2. Create a policy with recurring trigger
3. (Optional) Add enforcement script for remediation
4. (Optional) Create Smart Groups based on extension attribute

## Script Setup

### Step 1: Add Detection Script

1. Navigate to **Settings > Computer Management > Scripts**
2. Click **+ New**
3. Configure:
   - **Display Name:** Nox OpenClaw Detection
   - **Category:** Security
   - **Script Contents:** Paste \`nox-detect-openclaw.sh\`
4. Configure Parameters (Labels tab):
   - Parameter 4: Webhook URL
   - Parameter 5: Webhook Token
   - Parameter 6: Verbose Mode
5. Click **Save**

### Step 2: Add Enforcement Script (Optional)

1. Navigate to **Settings > Computer Management > Scripts**
2. Click **+ New**
3. Configure:
   - **Display Name:** Nox OpenClaw Enforcement
   - **Category:** Security
   - **Script Contents:** Paste \`nox-enforce-openclaw.sh\`
4. Configure Parameters (Labels tab):
   - Parameter 4: Webhook URL
   - Parameter 5: Webhook Token
   - Parameter 6: Quarantine Mode
   - Parameter 7: Verbose Mode
5. Click **Save**

### Step 3: Add Extension Attribute (Optional)

1. Navigate to **Settings > Computer Management > Extension Attributes**
2. Click **+ New**
3. Configure:
   - **Display Name:** OpenClaw Status
   - **Data Type:** String
   - **Input Type:** Script
   - **Script:** Paste extension attribute script
4. Click **Save**

## Policy Configuration

### Detection Policy

1. Navigate to **Computers > Policies**
2. Click **+ New**
3. Configure General:
   - **Display Name:** Nox OpenClaw Detection
   - **Enabled:** Yes
   - **Trigger:** Recurring Check-in
   - **Execution Frequency:** Once per day
4. Configure Scripts:
   - Add "Nox OpenClaw Detection" script
   - Set parameter values as needed
5. Configure Scope:
   - Add target computers or groups
6. Click **Save**

### Enforcement Policy (Optional)

1. Navigate to **Computers > Policies**
2. Click **+ New**
3. Configure General:
   - **Display Name:** Nox OpenClaw Enforcement
   - **Enabled:** Yes (or No for manual trigger)
   - **Trigger:** Custom (Self Service) or Recurring Check-in
   - **Execution Frequency:** Ongoing
4. Configure Scripts:
   - Add "Nox OpenClaw Enforcement" script
   - Set parameter values as needed
5. Configure Scope:
   - Scope to Smart Group "OpenClaw Detected" (see below)
6. Click **Save**

## Smart Groups

### OpenClaw Detected

Create a Smart Group to identify devices with OpenClaw installed:

1. Navigate to **Computers > Smart Computer Groups**
2. Click **+ New**
3. Configure:
   - **Display Name:** OpenClaw Detected
   - **Criteria:**
     - Extension Attribute: OpenClaw Status
     - Operator: is
     - Value: Installed
     
     **OR**
     
     - Extension Attribute: OpenClaw Status
     - Operator: is
     - Value: Running

### OpenClaw Running

For devices actively running OpenClaw:

- **Criteria:**
  - Extension Attribute: OpenClaw Status
  - Operator: is
  - Value: Running

## Exit Codes

| Code | Meaning | Jamf Behavior |
|------|---------|---------------|
| 0 | Not detected / Success | Policy marked successful |
| 1 | Detected / Partial failure | Policy marked failed (triggers alerts) |
| 2 | Script error | Policy marked failed |
| 3 | Nothing to enforce | Policy marked successful |

## Webhook Integration

To send results to your SIEM or alerting platform:

1. Set Parameter 4 (Webhook URL) in policy
2. Optionally set Parameter 5 (Webhook Token) for authentication

Webhook payload format:
\`\`\`json
{
  "event": "openclaw.detection",
  "version": "1.0",
  "timestamp": "2026-02-03T10:30:00Z",
  "status": "detected",
  "severity": "high",
  "host": {
    "hostname": "MacBook-Pro.local",
    "os": "Darwin",
    "arch": "arm64",
    "user": "jsmith"
  },
  "details": "CLI found at /usr/local/bin/openclaw; Config directory found",
  "source": {
    "tool": "nox-openclaw-detector",
    "version": "${VERSION}",
    "vendor": "${COMPANY}"
  }
}
\`\`\`

## Troubleshooting

### Script Not Running

1. Verify policy scope includes target computers
2. Check policy trigger and frequency
3. Review Jamf Pro logs for errors

### Permission Errors

1. Ensure script runs with root privileges
2. Check for SIP restrictions on certain paths
3. Verify MDM profile allows script execution

### Webhook Failures

1. Verify URL is accessible from managed devices
2. Check firewall rules allow outbound HTTPS
3. Validate bearer token if using authentication

## Support

For issues or questions:
- Email: support@nox.security
- Documentation: https://docs.nox.security/jamf
`;
}

/**
 * Get all Jamf exports.
 */
export function getJamfExports(options: JamfScriptOptions = {}) {
  return {
    detectScript: generateJamfDetectScript(options),
    enforceScript: generateJamfEnforceScript(options),
    extensionAttribute: generateJamfExtensionAttribute(),
    documentation: generateJamfDocumentation(),
    metadata: {
      platform: 'jamf',
      displayName: 'Jamf Pro',
      supportedOS: ['macOS'],
      version: VERSION,
    },
  };
}
