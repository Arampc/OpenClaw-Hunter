/**
 * CLI binary detection for OpenClaw and variants.
 * Checks known paths and uses `command -v` to locate the binary.
 */

import type { Platform } from '../platform/index.js';
import type { CliBinaryDetection } from '../types/detection.js';
import { exec } from '../utils/exec.js';
import { pathExists } from '../utils/fs.js';
import { logger } from '../utils/logger.js';

const CLI_BINARY_NAMES = ['openclaw', 'moltbot', 'clawdbot', 'clawbot'];

/**
 * Attempt to extract version from `binary --version` output.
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
 * Detect CLI binaries (openclaw, moltbot, clawdbot, clawbot).
 * Checks platform-specific locations and PATH.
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

  // On Windows, also check WSL2 paths
  if (platform.name === 'windows' && platform.getWsl2CliLocations) {
    try {
      const wsl2Locations = await platform.getWsl2CliLocations();
      for (const loc of wsl2Locations) {
        if (await pathExists(loc)) {
          logger.debug(`Found CLI binary in WSL2 at ${loc}`);
          return {
            found: true,
            path: loc,
            version: undefined, // Can't easily get version from WSL2 binary via Windows
          };
        }
      }
    } catch (err) {
      logger.debug(`Error checking WSL2 CLI locations: ${err}`);
    }
  }

  // Fallback: check if any of the binaries are in PATH
  for (const binaryName of CLI_BINARY_NAMES) {
    try {
      const cmd =
        platform.name === 'windows'
          ? `where ${binaryName} 2>nul`
          : `command -v ${binaryName} 2>/dev/null`;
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
  }

  logger.debug('CLI binary not found');
  return { found: false };
}

/**
 * Get the list of CLI binary names we search for.
 */
export function getCliBinaryNames(): string[] {
  return [...CLI_BINARY_NAMES];
}
