/**
 * File and directory remover for OpenClaw artifacts.
 */

import type { EnforcementAction } from '../types/enforcement.js';
import type {
  CliBinaryDetection,
  AppBundleDetection,
  StateDirDetection,
  ConfigDetection,
} from '../types/detection.js';
import { pathExists, safeRemove } from '../utils/fs.js';
import { logger } from '../utils/logger.js';

/**
 * Remove a single file.
 */
export async function removeFile(
  filePath: string,
  dryRun: boolean = false
): Promise<EnforcementAction> {
  const action: EnforcementAction = {
    type: 'remove-file',
    target: filePath,
    status: 'pending',
    dryRun,
  };

  if (dryRun) {
    logger.info(`[dry-run] Would remove file: ${filePath}`);
    action.status = 'skipped';
    return action;
  }

  // Check if file exists first
  const exists = await pathExists(filePath);
  if (!exists) {
    logger.info(`File does not exist: ${filePath}`);
    action.status = 'skipped';
    return action;
  }

  const result = await safeRemove(filePath);

  if (result.success) {
    logger.success(`Removed file: ${filePath}`);
    action.status = 'success';
  } else {
    logger.error(`Failed to remove file ${filePath}: ${result.error}`);
    action.status = 'failed';
    action.error = result.error;
  }

  return action;
}

/**
 * Remove a directory and all its contents.
 */
export async function removeDirectory(
  dirPath: string,
  dryRun: boolean = false
): Promise<EnforcementAction> {
  const action: EnforcementAction = {
    type: 'remove-dir',
    target: dirPath,
    status: 'pending',
    dryRun,
  };

  if (dryRun) {
    logger.info(`[dry-run] Would remove directory: ${dirPath}`);
    action.status = 'skipped';
    return action;
  }

  // Check if directory exists first
  const exists = await pathExists(dirPath);
  if (!exists) {
    logger.info(`Directory does not exist: ${dirPath}`);
    action.status = 'skipped';
    return action;
  }

  const result = await safeRemove(dirPath);

  if (result.success) {
    logger.success(`Removed directory: ${dirPath}`);
    action.status = 'success';
  } else {
    logger.error(`Failed to remove directory ${dirPath}: ${result.error}`);
    action.status = 'failed';
    action.error = result.error;
  }

  return action;
}

/**
 * Remove the OpenClaw CLI binary.
 */
export async function removeCliBinary(
  cli: CliBinaryDetection,
  dryRun: boolean = false
): Promise<EnforcementAction | null> {
  if (!cli.found || !cli.path) {
    logger.info('No OpenClaw CLI binary detected');
    return null;
  }

  logger.info(`Removing OpenClaw CLI binary: ${cli.path}...`);
  return removeFile(cli.path, dryRun);
}

/**
 * Remove the OpenClaw app bundle (macOS .app directory).
 */
export async function removeAppBundle(
  app: AppBundleDetection,
  dryRun: boolean = false
): Promise<EnforcementAction | null> {
  if (!app.found || !app.path) {
    logger.info('No OpenClaw app bundle detected');
    return null;
  }

  logger.info(`Removing OpenClaw app bundle: ${app.path}...`);
  return removeDirectory(app.path, dryRun);
}

/**
 * Remove the OpenClaw state directory (~/.openclaw).
 */
export async function removeStateDir(
  stateDir: StateDirDetection,
  dryRun: boolean = false
): Promise<EnforcementAction | null> {
  if (!stateDir.found || !stateDir.path) {
    logger.info('No OpenClaw state directory detected');
    return null;
  }

  logger.info(`Removing OpenClaw state directory: ${stateDir.path}...`);
  return removeDirectory(stateDir.path, dryRun);
}

/**
 * Remove the OpenClaw config file.
 */
export async function removeConfigFile(
  config: ConfigDetection,
  dryRun: boolean = false
): Promise<EnforcementAction | null> {
  if (!config.found || !config.path) {
    logger.info('No OpenClaw config file detected');
    return null;
  }

  logger.info(`Removing OpenClaw config file: ${config.path}...`);
  return removeFile(config.path, dryRun);
}

/**
 * Remove the OpenClaw config directory (parent of config file).
 * This is separate from state directory as they can be in different locations.
 */
export async function removeConfigDir(
  config: ConfigDetection,
  dryRun: boolean = false
): Promise<EnforcementAction | null> {
  if (!config.found || !config.path) {
    logger.info('No OpenClaw config directory detected');
    return null;
  }

  // Get the parent directory of the config file
  const { dirname } = await import('node:path');
  const configDir = dirname(config.path);

  // Safety check: don't remove home directory or root
  if (configDir === '/' || configDir === '' || configDir.match(/^(\/Users\/[^/]+|\/home\/[^/]+|\/root|\/var\/root|C:\\Users\\[^\\]+)$/i)) {
    logger.warn(`Refusing to remove directory that appears to be a home directory: ${configDir}`);
    return null;
  }

  logger.info(`Removing OpenClaw config directory: ${configDir}...`);
  return removeDirectory(configDir, dryRun);
}

/**
 * Remove npm-installed OpenClaw packages from all node_modules locations.
 */
export async function removeNpmPackages(
  dryRun: boolean = false
): Promise<EnforcementAction[]> {
  const actions: EnforcementAction[] = [];
  const packageNames = ['openclaw', 'moltbot', 'clawdbot', 'clawbot'];

  // Find npm global directories
  const { exec } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const execAsync = promisify(exec);
  const { readdir } = await import('node:fs/promises');

  // Check common npm global locations
  const globalDirs: string[] = [];

  // Get npm root
  try {
    const { stdout } = await execAsync('npm root -g 2>/dev/null || true');
    const npmRoot = stdout.trim();
    if (npmRoot && await pathExists(npmRoot)) {
      globalDirs.push(npmRoot);
    }
  } catch { /* ignore */ }

  // Also check nvm directories for all users
  try {
    const users = await readdir('/Users').catch(() => []);
    for (const user of users) {
      if (user === 'Shared' || user === 'Guest' || user.startsWith('.')) continue;
      const nvmDir = `/Users/${user}/.nvm/versions/node`;
      if (await pathExists(nvmDir)) {
        const versions = await readdir(nvmDir).catch(() => []);
        for (const version of versions) {
          const nodeModules = `${nvmDir}/${version}/lib/node_modules`;
          if (await pathExists(nodeModules)) {
            globalDirs.push(nodeModules);
          }
        }
      }
    }
  } catch { /* ignore */ }

  // Remove packages from each directory
  for (const globalDir of globalDirs) {
    for (const pkg of packageNames) {
      const pkgPath = `${globalDir}/${pkg}`;
      if (await pathExists(pkgPath)) {
        const action = await removeDirectory(pkgPath, dryRun);
        if (action) {
          action.target = `npm package: ${pkg} (${pkgPath})`;
          actions.push(action);
        }
      }
    }
  }

  return actions;
}

/**
 * Remove all OpenClaw file artifacts from detection results.
 */
export async function removeAllFileArtifacts(
  cli: CliBinaryDetection,
  app: AppBundleDetection,
  stateDir: StateDirDetection,
  dryRun: boolean = false
): Promise<EnforcementAction[]> {
  const actions: EnforcementAction[] = [];

  // Remove CLI binary
  const cliAction = await removeCliBinary(cli, dryRun);
  if (cliAction) actions.push(cliAction);

  // Remove app bundle
  const appAction = await removeAppBundle(app, dryRun);
  if (appAction) actions.push(appAction);

  // Remove state directory (includes config)
  const stateDirAction = await removeStateDir(stateDir, dryRun);
  if (stateDirAction) actions.push(stateDirAction);

  return actions;
}
