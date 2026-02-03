/**
 * CLI binary detection for OpenClaw.
 * Checks known paths and uses `command -v` to locate the binary.
 */

import type { Platform } from '../platform/index.js';
import type { CliBinaryDetection } from '../types/detection.js';
import { exec } from '../utils/exec.js';
import { pathExists } from '../utils/fs.js';
import { logger } from '../utils/logger.js';

/**
 * Attempt to extract version from `openclaw --version` output.
 */
async function getVersion(binaryPath: string): Promise<string | undefined> {
  try {
    const { stdout } = await exec(`"${binaryPath}" --version 2>/dev/null`, {
      timeout: 5000,
    });
    // Typical output: "openclaw version 2026.1.15" or just "2026.1.15"
    const match = stdout.match(/(\d+\.\d+\.\d+)/);
    return match ? match[1] : stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Detect the OpenClaw CLI binary.
 * Checks platform-specific locations and `command -v openclaw`.
 */
export async function detectCliBinary(
  platform: Platform
): Promise<CliBinaryDetection> {
  logger.debug('Detecting CLI binary...');

  const locations = platform.getCliLocations();

  // Check known paths first
  for (const loc of locations) {
    if (await pathExists(loc)) {
      logger.debug(`Found CLI binary at ${loc}`);
      const version = await getVersion(loc);
      return {
        found: true,
        path: loc,
        version,
      };
    }
  }

  // Fallback: check if `openclaw` is in PATH
  try {
    const cmd =
      platform.name === 'windows'
        ? 'where openclaw 2>nul'
        : 'command -v openclaw 2>/dev/null';
    const { stdout } = await exec(cmd, { timeout: 5000 });
    const foundPath = stdout.trim().split('\n')[0];
    if (foundPath) {
      logger.debug(`Found CLI binary via PATH: ${foundPath}`);
      const version = await getVersion(foundPath);
      return {
        found: true,
        path: foundPath,
        version,
      };
    }
  } catch {
    // Not found in PATH
  }

  logger.debug('CLI binary not found');
  return { found: false };
}
