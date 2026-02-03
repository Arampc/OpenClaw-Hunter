/**
 * MDM Export Module - Main entry point.
 *
 * Provides unified interface for generating MDM deployment scripts
 * for Jamf Pro, Microsoft Intune, and JumpCloud platforms.
 *
 * @module mdm
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { VERSION, COMPANY } from '../branding.js';

// Re-export platform-specific modules
export * from './jamf.js';
export * from './intune.js';
export * from './jumpcloud.js';

// Re-export template modules
export * from './templates/detect.sh.js';
export * from './templates/detect.ps1.js';
export * from './templates/enforce.sh.js';
export * from './templates/enforce.ps1.js';

// Import platform modules for unified interface
import { getJamfExports, type JamfScriptOptions } from './jamf.js';
import { getIntuneExports, type IntuneScriptOptions } from './intune.js';
import { getJumpCloudExports, type JumpCloudScriptOptions } from './jumpcloud.js';

/**
 * Supported MDM platforms.
 */
export type MdmPlatform = 'jamf' | 'intune' | 'jumpcloud';

/**
 * Script generation modes.
 */
export type ScriptMode = 'detect' | 'enforce' | 'all';

/**
 * Unified MDM export options.
 */
export interface MdmExportOptions {
  platform: MdmPlatform;
  mode: ScriptMode;
  webhookUrl?: string;
  webhookToken?: string;
  gatewayPort?: number;
  verbose?: boolean;
  quarantine?: boolean;
  outputDir?: string;
}

/**
 * Generated script file.
 */
export interface GeneratedFile {
  filename: string;
  content: string;
  description: string;
  platform: string;
  type: 'script' | 'documentation' | 'extension' | 'config';
}

/**
 * MDM export result.
 */
export interface MdmExportResult {
  platform: MdmPlatform;
  displayName: string;
  supportedOS: string[];
  files: GeneratedFile[];
  outputDir?: string;
}

/**
 * Platform display names.
 */
export const PLATFORM_NAMES: Record<MdmPlatform, string> = {
  jamf: 'Jamf Pro',
  intune: 'Microsoft Intune',
  jumpcloud: 'JumpCloud',
};

/**
 * Platform supported operating systems.
 */
export const PLATFORM_OS: Record<MdmPlatform, string[]> = {
  jamf: ['macOS'],
  intune: ['Windows', 'macOS'],
  jumpcloud: ['Windows', 'macOS', 'Linux'],
};

/**
 * Validate MDM platform.
 */
export function isValidPlatform(platform: string): platform is MdmPlatform {
  return ['jamf', 'intune', 'jumpcloud'].includes(platform.toLowerCase());
}

/**
 * Validate script mode.
 */
export function isValidMode(mode: string): mode is ScriptMode {
  return ['detect', 'enforce', 'all'].includes(mode.toLowerCase());
}

/**
 * Generate MDM deployment scripts for the specified platform.
 */
export function generateMdmScripts(options: MdmExportOptions): MdmExportResult {
  const { platform, mode, webhookUrl, webhookToken, gatewayPort, verbose, quarantine } = options;

  const commonOptions = {
    webhookUrl,
    webhookToken,
    gatewayPort,
    verbose,
    quarantine,
  };

  const files: GeneratedFile[] = [];

  switch (platform) {
    case 'jamf':
      files.push(...generateJamfFiles(commonOptions, mode));
      break;
    case 'intune':
      files.push(...generateIntuneFiles(commonOptions, mode));
      break;
    case 'jumpcloud':
      files.push(...generateJumpCloudFiles(commonOptions, mode));
      break;
  }

  return {
    platform,
    displayName: PLATFORM_NAMES[platform],
    supportedOS: PLATFORM_OS[platform],
    files,
    outputDir: options.outputDir,
  };
}

/**
 * Generate Jamf-specific files.
 */
function generateJamfFiles(options: JamfScriptOptions, mode: ScriptMode): GeneratedFile[] {
  const exports = getJamfExports(options);
  const files: GeneratedFile[] = [];

  if (mode === 'detect' || mode === 'all') {
    files.push({
      filename: exports.detectScript.filename,
      content: exports.detectScript.content,
      description: exports.detectScript.description,
      platform: 'macOS',
      type: 'script',
    });
  }

  if (mode === 'enforce' || mode === 'all') {
    files.push({
      filename: exports.enforceScript.filename,
      content: exports.enforceScript.content,
      description: exports.enforceScript.description,
      platform: 'macOS',
      type: 'script',
    });
  }

  // Always include extension attribute and docs
  files.push({
    filename: 'nox-openclaw-extension-attribute.sh',
    content: exports.extensionAttribute,
    description: 'Jamf Pro extension attribute for inventory reporting',
    platform: 'macOS',
    type: 'extension',
  });

  files.push({
    filename: 'README-jamf.md',
    content: exports.documentation,
    description: 'Jamf Pro deployment documentation',
    platform: 'macOS',
    type: 'documentation',
  });

  return files;
}

/**
 * Generate Intune-specific files.
 */
function generateIntuneFiles(options: IntuneScriptOptions, mode: ScriptMode): GeneratedFile[] {
  const exports = getIntuneExports(options);
  const files: GeneratedFile[] = [];

  if (mode === 'detect' || mode === 'all') {
    // Windows detection
    files.push({
      filename: exports.windowsDetectScript.filename,
      content: exports.windowsDetectScript.content,
      description: exports.windowsDetectScript.description,
      platform: 'Windows',
      type: 'script',
    });

    // macOS detection
    files.push({
      filename: exports.macosDetectScript.filename,
      content: exports.macosDetectScript.content,
      description: exports.macosDetectScript.description,
      platform: 'macOS',
      type: 'script',
    });
  }

  if (mode === 'enforce' || mode === 'all') {
    // Windows enforcement
    files.push({
      filename: exports.windowsEnforceScript.filename,
      content: exports.windowsEnforceScript.content,
      description: exports.windowsEnforceScript.description,
      platform: 'Windows',
      type: 'script',
    });

    // macOS enforcement
    files.push({
      filename: exports.macosEnforceScript.filename,
      content: exports.macosEnforceScript.content,
      description: exports.macosEnforceScript.description,
      platform: 'macOS',
      type: 'script',
    });
  }

  // Documentation
  files.push({
    filename: 'README-intune.md',
    content: exports.documentation,
    description: 'Microsoft Intune deployment documentation',
    platform: 'Windows/macOS',
    type: 'documentation',
  });

  return files;
}

/**
 * Generate JumpCloud-specific files.
 */
function generateJumpCloudFiles(options: JumpCloudScriptOptions, mode: ScriptMode): GeneratedFile[] {
  const exports = getJumpCloudExports(options);
  const files: GeneratedFile[] = [];

  if (mode === 'detect' || mode === 'all') {
    // macOS detection
    files.push({
      filename: 'detect-openclaw-mac.sh',
      content: exports.macDetectCommand.command,
      description: 'JumpCloud detection command for macOS',
      platform: 'macOS',
      type: 'script',
    });

    // Linux detection
    files.push({
      filename: 'detect-openclaw-linux.sh',
      content: exports.linuxDetectCommand.command,
      description: 'JumpCloud detection command for Linux',
      platform: 'Linux',
      type: 'script',
    });

    // Windows detection
    files.push({
      filename: 'Detect-OpenClaw-Windows.ps1',
      content: exports.windowsDetectCommand.command,
      description: 'JumpCloud detection command for Windows',
      platform: 'Windows',
      type: 'script',
    });
  }

  if (mode === 'enforce' || mode === 'all') {
    // macOS enforcement
    files.push({
      filename: 'enforce-openclaw-mac.sh',
      content: exports.macEnforceCommand.command,
      description: 'JumpCloud enforcement command for macOS',
      platform: 'macOS',
      type: 'script',
    });

    // Linux enforcement
    files.push({
      filename: 'enforce-openclaw-linux.sh',
      content: exports.linuxEnforceCommand.command,
      description: 'JumpCloud enforcement command for Linux',
      platform: 'Linux',
      type: 'script',
    });

    // Windows enforcement
    files.push({
      filename: 'Enforce-OpenClaw-Windows.ps1',
      content: exports.windowsEnforceCommand.command,
      description: 'JumpCloud enforcement command for Windows',
      platform: 'Windows',
      type: 'script',
    });
  }

  // System Insights fact
  files.push({
    filename: 'system-insights-fact.sh',
    content: exports.systemInsightsFact,
    description: 'JumpCloud System Insights custom fact',
    platform: 'macOS/Linux',
    type: 'extension',
  });

  // Documentation
  files.push({
    filename: 'README-jumpcloud.md',
    content: exports.documentation,
    description: 'JumpCloud deployment documentation',
    platform: 'Windows/macOS/Linux',
    type: 'documentation',
  });

  return files;
}

/**
 * Write generated files to output directory.
 */
export async function writeMdmFiles(result: MdmExportResult, outputDir: string): Promise<void> {
  // Create output directory
  await fs.mkdir(outputDir, { recursive: true });

  // Write each file
  for (const file of result.files) {
    const filePath = path.join(outputDir, file.filename);
    await fs.writeFile(filePath, file.content, 'utf-8');

    // Make shell scripts executable
    if (file.filename.endsWith('.sh')) {
      await fs.chmod(filePath, 0o755);
    }
  }

  // Write summary manifest
  const manifest = {
    generatedAt: new Date().toISOString(),
    generator: {
      name: 'nox-openclaw-detector',
      version: VERSION,
      vendor: COMPANY,
    },
    platform: result.platform,
    displayName: result.displayName,
    supportedOS: result.supportedOS,
    files: result.files.map(f => ({
      filename: f.filename,
      type: f.type,
      platform: f.platform,
      description: f.description,
    })),
  };

  await fs.writeFile(
    path.join(outputDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf-8'
  );
}

/**
 * Get supported platforms information.
 */
export function getSupportedPlatforms(): Array<{
  id: MdmPlatform;
  name: string;
  supportedOS: string[];
}> {
  return [
    { id: 'jamf', name: 'Jamf Pro', supportedOS: ['macOS'] },
    { id: 'intune', name: 'Microsoft Intune', supportedOS: ['Windows', 'macOS'] },
    { id: 'jumpcloud', name: 'JumpCloud', supportedOS: ['Windows', 'macOS', 'Linux'] },
  ];
}

/**
 * Generate combined README for all platforms.
 */
export function generateMasterDocumentation(): string {
  return `# Nox OpenClaw Detector - MDM Deployment Guide

## Overview

This package contains deployment scripts for the Nox OpenClaw Detector,
designed for deployment via enterprise MDM platforms.

Generated by nox-openclaw-detector v${VERSION}
${COMPANY} - https://nox.security

## Supported Platforms

| Platform | Supported OS | Documentation |
|----------|-------------|---------------|
| Jamf Pro | macOS | README-jamf.md |
| Microsoft Intune | Windows, macOS | README-intune.md |
| JumpCloud | Windows, macOS, Linux | README-jumpcloud.md |

## Quick Start

### 1. Choose Your Platform

Select the appropriate scripts for your MDM platform from the generated files.

### 2. Configure Webhook (Optional)

To send detection/enforcement results to your SIEM, regenerate scripts with webhook configuration:

\`\`\`bash
nox export --platform <platform> --mode detect --webhook https://your-siem.example.com/webhook --webhook-token YOUR_TOKEN
\`\`\`

### 3. Deploy Scripts

Follow the platform-specific documentation for deployment instructions.

### 4. Monitor Results

Configure alerting in your SIEM or MDM console based on exit codes:

| Exit Code | Detection | Enforcement |
|-----------|-----------|-------------|
| 0 | Clean | Success |
| 1 | Detected | Partial Failure |
| 2 | Error | Error |
| 3 | N/A | Nothing to Do |

## Script Types

### Detection Scripts

Scan devices for OpenClaw installations without making changes:
- CLI binary presence
- Application bundles
- Configuration directories
- Running processes
- Gateway port listening
- System services
- Docker containers

### Enforcement Scripts

Remove OpenClaw installations from devices:
- Kill running processes
- Stop and disable services
- Remove binaries and applications
- Delete configuration files
- Clean Docker artifacts
- Optional: quarantine instead of delete

## Webhook Payload

All scripts can send JSON payloads to a webhook URL:

\`\`\`json
{
  "event": "openclaw.detection",
  "version": "1.0",
  "timestamp": "2026-02-03T10:30:00Z",
  "status": "detected",
  "severity": "high",
  "host": {
    "hostname": "device-name",
    "os": "Darwin",
    "arch": "arm64",
    "user": "username"
  },
  "details": "CLI found at /usr/local/bin/openclaw",
  "source": {
    "tool": "nox-openclaw-detector",
    "version": "${VERSION}",
    "vendor": "${COMPANY}"
  }
}
\`\`\`

## Security Considerations

- Scripts require elevated privileges (root/admin)
- Webhook tokens should be stored securely
- Review scripts before deployment
- Test in pilot group first
- Monitor enforcement results

## Support

For issues or questions:
- Email: support@nox.security
- Documentation: https://docs.nox.security/mdm
`;
}
