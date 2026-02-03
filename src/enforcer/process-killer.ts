/**
 * Process killer for terminating OpenClaw processes.
 */

import type { Platform, ProcessInfo } from '../platform/index.js';
import type { EnforcementAction } from '../types/enforcement.js';
import { logger } from '../utils/logger.js';

/**
 * Kill a single process by PID.
 */
export async function killProcess(
  platform: Platform,
  pid: number,
  dryRun: boolean = false,
  processName?: string
): Promise<EnforcementAction> {
  const targetLabel = processName ? `${processName} (PID ${pid})` : `PID ${pid}`;
  const action: EnforcementAction = {
    type: 'kill-process',
    target: targetLabel,
    status: 'pending',
    dryRun,
  };

  if (dryRun) {
    logger.info(`[dry-run] Would kill process: ${targetLabel}`);
    action.status = 'skipped';
    return action;
  }

  try {
    await platform.killProcess(pid);
    logger.success(`Killed process: ${targetLabel}`);
    action.status = 'success';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`Failed to kill process ${targetLabel}: ${message}`);
    action.status = 'failed';
    action.error = message;
  }

  return action;
}

/**
 * Kill all processes matching a given name.
 */
export async function killProcessesByName(
  platform: Platform,
  name: string,
  dryRun: boolean = false
): Promise<EnforcementAction[]> {
  const actions: EnforcementAction[] = [];

  try {
    const processes = await platform.findProcesses(name);

    if (processes.length === 0) {
      logger.info(`No processes found matching: ${name}`);
      return actions;
    }

    logger.info(`Found ${processes.length} process(es) matching: ${name}`);

    for (const proc of processes) {
      const action = await killProcess(platform, proc.pid, dryRun, proc.name);
      actions.push(action);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`Failed to find processes matching ${name}: ${message}`);
    actions.push({
      type: 'kill-process',
      target: name,
      status: 'failed',
      error: message,
      dryRun,
    });
  }

  return actions;
}

/**
 * Kill all OpenClaw-related processes from detection results.
 */
export async function killDetectedProcesses(
  platform: Platform,
  processes: ProcessInfo[],
  dryRun: boolean = false
): Promise<EnforcementAction[]> {
  const actions: EnforcementAction[] = [];

  if (processes.length === 0) {
    logger.info('No OpenClaw processes detected to kill');
    return actions;
  }

  logger.info(`Killing ${processes.length} detected OpenClaw process(es)...`);

  for (const proc of processes) {
    const action = await killProcess(platform, proc.pid, dryRun, proc.name);
    actions.push(action);
  }

  return actions;
}
