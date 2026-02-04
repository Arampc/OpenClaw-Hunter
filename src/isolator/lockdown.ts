/**
 * Lockdown functionality to prevent OpenClaw reinstallation.
 */

import * as path from 'node:path';
import { writeFile, chmod, chown } from 'node:fs/promises';
import type { IsolationAction } from '../types/isolation.js';
import type { Platform } from '../platform/index.js';
import { exec } from '../utils/exec.js';
import { pathExists, ensureDir, safeRemove } from '../utils/fs.js';
import { logger } from '../utils/logger.js';

export interface LockdownOptions {
  dryRun?: boolean;
}

/**
 * Marker file content indicating a lockdown is in place.
 */
const LOCKDOWN_MARKER_CONTENT = `# Nox OpenClaw Lockdown
# This directory is protected by Nox Security
# OpenClaw installation has been blocked on this device
# Contact your IT administrator for more information
# Generated: ${new Date().toISOString()}
`;

/**
 * Apply lockdown to prevent OpenClaw reinstallation.
 * Creates blocking files/directories in known installation paths.
 */
export async function applyLockdown(
  platform: Platform,
  options: LockdownOptions = {}
): Promise<IsolationAction[]> {
  const actions: IsolationAction[] = [];

  if (options.dryRun) {
    logger.info('[dry-run] Would apply lockdown to prevent reinstallation');
    actions.push({
      type: 'lockdown',
      target: 'cli-paths',
      status: 'success',
    });
    actions.push({
      type: 'lockdown',
      target: 'config-paths',
      status: 'success',
    });
    return actions;
  }

  // Lock CLI paths
  actions.push(await lockCliPaths(platform));

  // Lock config/state directory paths
  actions.push(await lockConfigPaths(platform));

  // Lock app bundle path (macOS)
  if (platform.name === 'darwin') {
    actions.push(await lockAppPath(platform));
  }

  // Add system-level protections
  actions.push(await addSystemProtections(platform));

  return actions;
}

/**
 * Create blocking entries at CLI binary locations.
 * Creates immutable files that prevent installation.
 */
async function lockCliPaths(platform: Platform): Promise<IsolationAction> {
  const action: IsolationAction = {
    type: 'lockdown',
    target: 'cli-paths',
    status: 'pending',
  };

  const locations = platform.getCliLocations();
  const errors: string[] = [];

  for (const location of locations) {
    try {
      // Create parent directory if needed
      const dir = path.dirname(location);
      if (!(await pathExists(dir))) {
        continue; // Skip if parent doesn't exist (e.g., homebrew not installed)
      }

      // Remove existing file if present
      if (await pathExists(location)) {
        await safeRemove(location);
      }

      // Create a blocking directory (harder to overwrite than a file)
      await ensureDir(location);
      await writeFile(
        path.join(location, '.nox-lockdown'),
        LOCKDOWN_MARKER_CONTENT,
        'utf8'
      );

      // Make directory immutable (platform-specific)
      await makeImmutable(platform, location);

      logger.success(`Locked CLI path: ${location}`);
    } catch (err) {
      errors.push(`${location}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (errors.length === 0) {
    action.status = 'success';
  } else if (errors.length < locations.length) {
    action.status = 'success'; // Partial success
    action.error = errors.join('; ');
  } else {
    action.status = 'failed';
    action.error = errors.join('; ');
  }

  return action;
}

/**
 * Create blocking entries at config directory locations.
 */
async function lockConfigPaths(platform: Platform): Promise<IsolationAction> {
  const action: IsolationAction = {
    type: 'lockdown',
    target: 'config-paths',
    status: 'pending',
  };

  try {
    const users = await platform.getAllUsers();
    const errors: string[] = [];

    for (const user of users) {
      const statePath = platform.getStateDirPath(user);
      try {
        // Remove existing directory if present
        if (await pathExists(statePath)) {
          await safeRemove(statePath);
        }

        // Create blocking directory
        await ensureDir(statePath);
        await writeFile(
          path.join(statePath, '.nox-lockdown'),
          LOCKDOWN_MARKER_CONTENT,
          'utf8'
        );

        // Make directory immutable
        await makeImmutable(platform, statePath);

        logger.success(`Locked config path for user ${user}: ${statePath}`);
      } catch (err) {
        errors.push(`${statePath}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (errors.length === 0) {
      action.status = 'success';
    } else {
      action.status = 'failed';
      action.error = errors.join('; ');
    }
  } catch (err) {
    action.status = 'failed';
    action.error = err instanceof Error ? err.message : String(err);
  }

  return action;
}

/**
 * Create blocking entry at app bundle location (macOS only).
 */
async function lockAppPath(platform: Platform): Promise<IsolationAction> {
  const action: IsolationAction = {
    type: 'lockdown',
    target: 'app-path',
    status: 'pending',
  };

  const locations = platform.getAppLocations();
  const errors: string[] = [];

  for (const location of locations) {
    try {
      // Remove existing app if present
      if (await pathExists(location)) {
        await safeRemove(location);
      }

      // Create blocking directory
      await ensureDir(location);
      await writeFile(
        path.join(location, '.nox-lockdown'),
        LOCKDOWN_MARKER_CONTENT,
        'utf8'
      );

      // Make directory immutable
      await makeImmutable(platform, location);

      logger.success(`Locked app path: ${location}`);
    } catch (err) {
      errors.push(`${location}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (errors.length === 0) {
    action.status = 'success';
  } else {
    action.status = 'failed';
    action.error = errors.join('; ');
  }

  return action;
}

/**
 * Add system-level protections.
 * - Block OpenClaw domains in hosts file
 * - Add firewall rules
 */
async function addSystemProtections(platform: Platform): Promise<IsolationAction> {
  const action: IsolationAction = {
    type: 'lockdown',
    target: 'system-protections',
    status: 'pending',
  };

  const errors: string[] = [];

  // Block known OpenClaw domains via hosts file
  try {
    await blockDomainsInHosts(platform);
    logger.success('Added domain blocks to hosts file');
  } catch (err) {
    errors.push(`hosts: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (errors.length === 0) {
    action.status = 'success';
  } else {
    action.status = 'failed';
    action.error = errors.join('; ');
  }

  return action;
}

/**
 * Make a file or directory immutable (platform-specific).
 */
async function makeImmutable(platform: Platform, filePath: string): Promise<void> {
  try {
    if (platform.name === 'darwin') {
      // Use chflags on macOS
      await exec(`sudo chflags schg "${filePath}" 2>/dev/null || true`);
      await exec(`sudo chflags uchg "${filePath}" 2>/dev/null || true`);
    } else if (platform.name === 'linux') {
      // Use chattr on Linux
      await exec(`sudo chattr +i "${filePath}" 2>/dev/null || true`);
    } else if (platform.name === 'windows') {
      // Use attrib on Windows
      await exec(`attrib +R +S +H "${filePath}" 2>nul || echo.`);
    }
  } catch {
    // Immutability is best-effort; continue if it fails
    logger.warn(`Could not make ${filePath} immutable (requires elevated permissions)`);
  }
}

/**
 * Block OpenClaw-related domains in the hosts file.
 */
async function blockDomainsInHosts(platform: Platform): Promise<void> {
  const domains = [
    // OpenClaw domains
    'api.openclaw.ai',
    'gateway.openclaw.ai',
    'download.openclaw.ai',
    'update.openclaw.ai',
    'openclaw.ai',
    // MoltBot domains
    'molt.bot',
    'api.molt.bot',
    'gateway.molt.bot',
    'moltbot.ai',
    'api.moltbot.ai',
    // ClawBot domains
    'clawbot.ai',
    'api.clawbot.ai',
    'gateway.clawbot.ai',
    'clawdbot.ai',
    'api.clawdbot.ai',
  ];

  const marker = '# Nox OpenClaw Lockdown';
  const blockEntries = domains.map((d) => `0.0.0.0 ${d}`).join('\n');
  const content = `\n${marker} - START\n${blockEntries}\n${marker} - END\n`;

  const hostsPath =
    platform.name === 'windows' ? 'C:\\Windows\\System32\\drivers\\etc\\hosts' : '/etc/hosts';

  try {
    const { readFile: readF, appendFile } = await import('node:fs/promises');
    const existing = await readF(hostsPath, 'utf8');

    // Check if already blocked
    if (existing.includes(marker)) {
      logger.info('Domain blocks already present in hosts file');
      return;
    }

    // Append blocks (requires sudo on Unix, admin on Windows)
    if (platform.name === 'windows') {
      await appendFile(hostsPath, content, 'utf8');
    } else {
      // Use sudo on Unix
      await exec(`echo '${content}' | sudo tee -a "${hostsPath}" > /dev/null`);
    }
  } catch (err) {
    throw new Error(`Failed to modify hosts file: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Remove lockdown protections.
 */
export async function removeLockdown(
  platform: Platform,
  options: LockdownOptions = {}
): Promise<IsolationAction[]> {
  const actions: IsolationAction[] = [];

  if (options.dryRun) {
    logger.info('[dry-run] Would remove lockdown protections');
    actions.push({
      type: 'lockdown',
      target: 'all',
      status: 'success',
    });
    return actions;
  }

  // Remove immutability and blocking directories
  const allPaths: string[] = [
    ...platform.getCliLocations(),
    ...platform.getAppLocations(),
  ];

  // Add user config paths
  try {
    const users = await platform.getAllUsers();
    for (const user of users) {
      allPaths.push(platform.getStateDirPath(user));
    }
  } catch {
    // Continue with available paths
  }

  for (const p of allPaths) {
    if (await pathExists(p)) {
      try {
        // Remove immutability first
        await removeImmutable(platform, p);
        // Check if it's a lockdown directory
        const lockdownMarker = path.join(p, '.nox-lockdown');
        if (await pathExists(lockdownMarker)) {
          await safeRemove(p);
          logger.success(`Removed lockdown at: ${p}`);
        }
      } catch (err) {
        logger.warn(`Could not remove lockdown at ${p}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  // Remove hosts file entries
  try {
    await removeHostsBlocks(platform);
    logger.success('Removed domain blocks from hosts file');
  } catch (err) {
    logger.warn(`Could not remove hosts blocks: ${err instanceof Error ? err.message : String(err)}`);
  }

  actions.push({
    type: 'lockdown',
    target: 'all',
    status: 'success',
  });

  return actions;
}

/**
 * Remove immutability from a file or directory.
 */
async function removeImmutable(platform: Platform, filePath: string): Promise<void> {
  try {
    if (platform.name === 'darwin') {
      await exec(`sudo chflags noschg "${filePath}" 2>/dev/null || true`);
      await exec(`sudo chflags nouchg "${filePath}" 2>/dev/null || true`);
    } else if (platform.name === 'linux') {
      await exec(`sudo chattr -i "${filePath}" 2>/dev/null || true`);
    } else if (platform.name === 'windows') {
      await exec(`attrib -R -S -H "${filePath}" 2>nul || echo.`);
    }
  } catch {
    // Continue even if removal fails
  }
}

/**
 * Remove OpenClaw domain blocks from hosts file.
 */
async function removeHostsBlocks(platform: Platform): Promise<void> {
  const marker = '# Nox OpenClaw Lockdown';
  const hostsPath =
    platform.name === 'windows' ? 'C:\\Windows\\System32\\drivers\\etc\\hosts' : '/etc/hosts';

  try {
    const { readFile: readF, writeFile: writeF } = await import('node:fs/promises');
    const content = await readF(hostsPath, 'utf8');

    if (!content.includes(marker)) {
      return; // Nothing to remove
    }

    // Remove the lockdown block
    const startMarker = `${marker} - START`;
    const endMarker = `${marker} - END`;
    const startIdx = content.indexOf(startMarker);
    const endIdx = content.indexOf(endMarker);

    if (startIdx === -1 || endIdx === -1) {
      return;
    }

    const newContent =
      content.substring(0, startIdx) +
      content.substring(endIdx + endMarker.length);

    if (platform.name === 'windows') {
      await writeF(hostsPath, newContent, 'utf8');
    } else {
      // Use temp file + sudo on Unix
      const tempFile = '/tmp/nox-hosts-clean';
      await writeF(tempFile, newContent, 'utf8');
      await exec(`sudo cp "${tempFile}" "${hostsPath}"`);
      await safeRemove(tempFile);
    }
  } catch (err) {
    throw new Error(`Failed to modify hosts file: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Check if lockdown is currently active.
 */
export async function isLockdownActive(platform: Platform): Promise<boolean> {
  // Check if any lockdown markers exist
  const locations = platform.getCliLocations();
  for (const location of locations) {
    const markerPath = path.join(location, '.nox-lockdown');
    if (await pathExists(markerPath)) {
      return true;
    }
  }
  return false;
}
