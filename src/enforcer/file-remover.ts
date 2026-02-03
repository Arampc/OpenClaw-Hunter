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
