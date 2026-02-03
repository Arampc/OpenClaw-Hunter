/**
 * Quarantine management for OpenClaw artifacts.
 * Moves files to a secure quarantine directory with manifest tracking.
 */

import * as os from 'node:os';
import * as path from 'node:path';
import { rename, writeFile, readFile, readdir } from 'node:fs/promises';
import type { DetectionResult } from '../types/detection.js';
import type {
  IsolationAction,
  QuarantineArtifact,
  QuarantineManifest,
  QuarantineResult,
} from '../types/isolation.js';
import type { Platform } from '../platform/index.js';
import { pathExists, ensureDir, safeRemove, validatePathWithinBase } from '../utils/fs.js';
import { logger } from '../utils/logger.js';

export interface QuarantineOptions {
  dryRun?: boolean;
}

/**
 * Generate a unique quarantine ID based on timestamp and username.
 * Format: YYYY-MM-DD_HHMMSS_username
 */
function generateQuarantineId(): string {
  const now = new Date();
  const date = now.toISOString().split('T')[0];
  const time = now.toTimeString().split(' ')[0]?.replace(/:/g, '') ?? '000000';
  const user = os.userInfo().username || 'unknown';
  return `${date}_${time}_${user}`;
}

/**
 * Quarantine all detected OpenClaw artifacts.
 * Moves files to a secure location and creates a manifest for potential restoration.
 */
export async function quarantineArtifacts(
  platform: Platform,
  detection: DetectionResult,
  options: QuarantineOptions = {}
): Promise<{ action: IsolationAction; result?: QuarantineResult }> {
  const action: IsolationAction = {
    type: 'quarantine',
    target: 'openclaw-artifacts',
    status: 'pending',
  };

  // Check if artifacts are already quarantined
  const existingQuarantines = await listQuarantined(platform);
  if (existingQuarantines.length > 0) {
    const targetPath = detection.stateDir.path || detection.cli.path || detection.app.path;
    for (const manifest of existingQuarantines) {
      for (const artifact of manifest.artifacts) {
        if (artifact.original === targetPath) {
          logger.warn(`Artifact already quarantined: ${targetPath}`);
          logger.warn(`  Quarantine ID: ${manifest.id}`);
          logger.warn(`  Use 'nox isolate revert --restore-quarantine' to restore first`);
          action.status = 'failed';
          action.error = `Artifact already quarantined (ID: ${manifest.id}). Restore or delete existing quarantine first.`;
          return { action };
        }
      }
    }
  }

  const id = generateQuarantineId();
  const basePath = path.join(platform.getQuarantinePath(), id);
  action.quarantinePath = basePath;

  if (options.dryRun) {
    logger.info(`[dry-run] Would quarantine artifacts to ${basePath}`);
    action.status = 'success';
    return { action };
  }

  // Capture detection details at quarantine time
  const detectionDetails: QuarantineManifest['detection'] = {};
  
  if (detection.config.details) {
    if (detection.config.details.model) {
      detectionDetails.model = detection.config.details.model;
    }
    if (detection.config.details.apiProvider) {
      detectionDetails.provider = detection.config.details.apiProvider;
    }
    if (detection.config.details.channels) {
      // Convert channels object to array of enabled channel names
      const enabledChannels: string[] = [];
      const channels = detection.config.details.channels;
      if (channels.telegram) enabledChannels.push('Telegram');
      if (channels.whatsapp) enabledChannels.push('WhatsApp');
      if (channels.slack) enabledChannels.push('Slack');
      if (channels.discord) enabledChannels.push('Discord');
      if (channels.email) enabledChannels.push('Email');
      if (channels.sms) enabledChannels.push('SMS');
      if (channels.other && channels.other.length > 0) {
        enabledChannels.push(...channels.other);
      }
      if (enabledChannels.length > 0) {
        detectionDetails.channels = enabledChannels;
      }
    }
    if (detection.config.details.autonomousMode !== undefined) {
      detectionDetails.autonomous = detection.config.details.autonomousMode;
    }
  }
  
  if (detection.gateway.found && detection.gateway.port) {
    detectionDetails.gatewayPort = detection.gateway.port;
  }
  
  if (detection.processes && detection.processes.length > 0) {
    detectionDetails.processCount = detection.processes.length;
  }

  const manifest: QuarantineManifest = {
    id,
    timestamp: new Date().toISOString(),
    hostname: os.hostname(),
    artifacts: [],
    detection: Object.keys(detectionDetails).length > 0 ? detectionDetails : undefined,
  };

  try {
    logger.info(`Creating quarantine directory: ${basePath}`);
    await ensureDir(basePath);
    await ensureDir(path.join(basePath, 'binaries'));
    await ensureDir(path.join(basePath, 'config'));
    await ensureDir(path.join(basePath, 'app'));

    // Quarantine CLI binary
    if (detection.cli.found && detection.cli.path) {
      const artifact = await quarantineFile(
        detection.cli.path,
        path.join(basePath, 'binaries', path.basename(detection.cli.path)),
        'binary'
      );
      if (artifact) {
        manifest.artifacts.push(artifact);
      }
    }

    // Quarantine state/config directory
    if (detection.stateDir.found && detection.stateDir.path) {
      const artifact = await quarantineDirectory(
        detection.stateDir.path,
        path.join(basePath, 'config'),
        'config'
      );
      if (artifact) {
        manifest.artifacts.push(artifact);
      }
    }

    // Quarantine app bundle (macOS)
    if (detection.app.found && detection.app.path) {
      const artifact = await quarantineDirectory(
        detection.app.path,
        path.join(basePath, 'app', path.basename(detection.app.path)),
        'app'
      );
      if (artifact) {
        manifest.artifacts.push(artifact);
      }
    }

    // Write manifest
    const manifestPath = path.join(basePath, 'manifest.json');
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
    logger.success(`Quarantine manifest written to ${manifestPath}`);

    action.status = 'success';
    logger.success(`Quarantined ${manifest.artifacts.length} artifact(s) to ${basePath}`);

    return {
      action,
      result: { id, path: basePath, manifest },
    };
  } catch (err) {
    action.status = 'failed';
    action.error = err instanceof Error ? err.message : String(err);
    logger.error(`Quarantine failed: ${action.error}`);
    return { action };
  }
}

/**
 * Move a single file to quarantine.
 */
async function quarantineFile(
  source: string,
  dest: string,
  type: QuarantineArtifact['type']
): Promise<QuarantineArtifact | null> {
  if (!(await pathExists(source))) {
    logger.warn(`Source file not found, skipping: ${source}`);
    return null;
  }

  try {
    logger.info(`Moving ${source} to ${dest}`);
    await rename(source, dest);
    return { type, original: source, quarantined: dest };
  } catch (err) {
    // If rename fails (cross-device), try copy + delete
    try {
      const { copyFile, rm } = await import('node:fs/promises');
      await copyFile(source, dest);
      await rm(source, { force: true });
      return { type, original: source, quarantined: dest };
    } catch (copyErr) {
      logger.error(`Failed to quarantine ${source}: ${copyErr instanceof Error ? copyErr.message : String(copyErr)}`);
      return null;
    }
  }
}

/**
 * Move a directory to quarantine.
 */
async function quarantineDirectory(
  source: string,
  dest: string,
  type: QuarantineArtifact['type']
): Promise<QuarantineArtifact | null> {
  if (!(await pathExists(source))) {
    logger.warn(`Source directory not found, skipping: ${source}`);
    return null;
  }

  try {
    logger.info(`Moving directory ${source} to ${dest}`);
    await rename(source, dest);
    return { type, original: source, quarantined: dest };
  } catch (err) {
    // If rename fails (cross-device), try recursive copy + delete
    try {
      const { cp, rm } = await import('node:fs/promises');
      await cp(source, dest, { recursive: true });
      await rm(source, { recursive: true, force: true });
      return { type, original: source, quarantined: dest };
    } catch (copyErr) {
      logger.error(`Failed to quarantine ${source}: ${copyErr instanceof Error ? copyErr.message : String(copyErr)}`);
      return null;
    }
  }
}

/**
 * List all quarantined items.
 */
export async function listQuarantined(
  platform: Platform
): Promise<QuarantineManifest[]> {
  const basePath = platform.getQuarantinePath();
  const manifests: QuarantineManifest[] = [];

  if (!(await pathExists(basePath))) {
    return manifests;
  }

  try {
    const entries = await readdir(basePath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const manifestPath = path.join(basePath, entry.name, 'manifest.json');
        if (await pathExists(manifestPath)) {
          try {
            const content = await readFile(manifestPath, 'utf8');
            const manifest = JSON.parse(content) as QuarantineManifest;
            manifests.push(manifest);
          } catch {
            logger.warn(`Failed to read manifest: ${manifestPath}`);
          }
        }
      }
    }
  } catch (err) {
    logger.error(`Failed to list quarantined items: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Sort by timestamp descending (newest first)
  return manifests.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

/**
 * Restore quarantined artifacts to their original locations.
 * If the destination already exists, it will be removed first.
 */
export async function restoreQuarantined(
  platform: Platform,
  quarantineId: string
): Promise<{ success: boolean; restored: number; errors: string[] }> {
  const basePath = platform.getQuarantinePath();

  // Validate quarantine ID to prevent path traversal
  if (!/^[\w\-_.]+$/.test(quarantineId)) {
    return { success: false, restored: 0, errors: ['Invalid quarantine ID format'] };
  }

  const quarantinePath = path.join(basePath, quarantineId);
  const manifestPath = path.join(quarantinePath, 'manifest.json');
  const errors: string[] = [];
  let restored = 0;

  // Validate that quarantine path is within the base quarantine directory
  try {
    await validatePathWithinBase(quarantinePath, basePath);
  } catch (err) {
    return { success: false, restored: 0, errors: [`Security error: ${err instanceof Error ? err.message : String(err)}`] };
  }

  if (!(await pathExists(manifestPath))) {
    return { success: false, restored: 0, errors: [`Quarantine not found: ${quarantineId}`] };
  }

  try {
    const content = await readFile(manifestPath, 'utf8');
    const manifest = JSON.parse(content) as QuarantineManifest;

    for (const artifact of manifest.artifacts) {
      try {
        // Validate that the quarantined path is within the quarantine directory
        await validatePathWithinBase(artifact.quarantined, quarantinePath);

        // Validate that the original path is within allowed system directories
        // (prevent restoring to arbitrary locations like /etc/passwd)
        const originalDir = path.dirname(artifact.original);
        const homeDir = os.homedir();
        const allowedPrefixes = [
          homeDir,
          '/usr/local/bin',
          '/opt/homebrew/bin',
          '/Applications',
          '/Library',
          '/var/lib',
          '/home',
          '/Users',
          'C:\\Program Files',
          'C:\\Users',
        ];

        const isAllowed = allowedPrefixes.some(prefix =>
          artifact.original.startsWith(prefix)
        );

        if (!isAllowed) {
          errors.push(`Restore blocked: ${artifact.original} is not in an allowed directory`);
          continue;
        }

        if (await pathExists(artifact.quarantined)) {
          // Ensure parent directory exists
          await ensureDir(path.dirname(artifact.original));

          // If destination already exists, remove it first
          // (e.g., the app recreated the config directory while running)
          if (await pathExists(artifact.original)) {
            logger.info(`Removing existing ${artifact.original} before restore`);
            const { rm } = await import('node:fs/promises');
            await rm(artifact.original, { recursive: true, force: true });
          }

          // Try rename first (same filesystem)
          try {
            await rename(artifact.quarantined, artifact.original);
          } catch {
            // If rename fails (cross-device), try copy + delete
            const { cp, rm } = await import('node:fs/promises');
            await cp(artifact.quarantined, artifact.original, { recursive: true });
            await rm(artifact.quarantined, { recursive: true, force: true });
          }

          logger.success(`Restored ${artifact.original}`);
          restored++;
        } else {
          errors.push(`Quarantined file not found: ${artifact.quarantined}`);
        }
      } catch (err) {
        errors.push(`Failed to restore ${artifact.original}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // Remove quarantine directory if all artifacts were restored
    if (restored === manifest.artifacts.length) {
      await safeRemove(quarantinePath);
      logger.success(`Removed quarantine directory: ${quarantinePath}`);
    }

    return { success: errors.length === 0, restored, errors };
  } catch (err) {
    return {
      success: false,
      restored,
      errors: [...errors, `Failed to read manifest: ${err instanceof Error ? err.message : String(err)}`],
    };
  }
}

/**
 * Permanently delete quarantined artifacts.
 */
export async function deleteQuarantined(
  platform: Platform,
  quarantineId: string
): Promise<{ success: boolean; error?: string }> {
  const basePath = platform.getQuarantinePath();

  // Validate quarantine ID to prevent path traversal
  if (!/^[\w\-_.]+$/.test(quarantineId)) {
    return { success: false, error: 'Invalid quarantine ID format' };
  }

  const quarantinePath = path.join(basePath, quarantineId);

  // Validate that quarantine path is within the base quarantine directory
  try {
    await validatePathWithinBase(quarantinePath, basePath);
  } catch (err) {
    return { success: false, error: `Security error: ${err instanceof Error ? err.message : String(err)}` };
  }

  if (!(await pathExists(quarantinePath))) {
    return { success: false, error: `Quarantine not found: ${quarantineId}` };
  }

  const result = await safeRemove(quarantinePath);
  if (result.success) {
    logger.success(`Permanently deleted quarantine: ${quarantineId}`);
  } else {
    logger.error(`Failed to delete quarantine: ${result.error}`);
  }

  return result;
}
