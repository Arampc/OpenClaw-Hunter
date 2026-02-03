/**
 * Firewall management for blocking OpenClaw gateway traffic.
 */

import type { IsolationAction } from '../types/isolation.js';
import type { Platform } from '../platform/index.js';
import { logger } from '../utils/logger.js';
import { validatePort } from '../utils/exec.js';

const DEFAULT_GATEWAY_PORT = 18789;

export interface FirewallOptions {
  port?: number;
  dryRun?: boolean;
}

/**
 * Block outbound traffic to the OpenClaw gateway port.
 * Requires explicit port - never falls back to default to avoid blocking legitimate services.
 */
export async function blockGatewayPort(
  platform: Platform,
  options: FirewallOptions = {}
): Promise<IsolationAction> {
  if (!options.port) {
    const action: IsolationAction = {
      type: 'block-port',
      target: 'No port specified',
      status: 'failed',
      error: 'Port must be explicitly specified. Refusing to block default port to avoid blocking legitimate services.',
    };
    logger.error('Port blocking requires explicit port - refusing to use default');
    return action;
  }

  const port = options.port;
  const action: IsolationAction = {
    type: 'block-port',
    target: `tcp/${port}`,
    status: 'pending',
  };

  if (options.dryRun) {
    logger.info(`[dry-run] Would block outbound TCP port ${port}`);
    action.status = 'success';
    return action;
  }

  try {
    logger.info(`Blocking outbound TCP port ${port}...`);
    await platform.blockPort(port);
    action.status = 'success';
    logger.success(`Blocked outbound TCP port ${port}`);
  } catch (err) {
    action.status = 'failed';
    action.error = err instanceof Error ? err.message : String(err);
    logger.error(`Failed to block port ${port}: ${action.error}`);
  }

  return action;
}

/**
 * Unblock outbound traffic to the OpenClaw gateway port.
 * Requires explicit port - never falls back to default.
 */
export async function unblockGatewayPort(
  platform: Platform,
  options: FirewallOptions = {}
): Promise<IsolationAction> {
  if (!options.port) {
    const action: IsolationAction = {
      type: 'block-port',
      target: 'No port specified',
      status: 'failed',
      error: 'Port must be explicitly specified for unblocking.',
    };
    logger.error('Port unblocking requires explicit port');
    return action;
  }

  const port = options.port;
  const action: IsolationAction = {
    type: 'block-port',
    target: `tcp/${port}`,
    status: 'pending',
  };

  if (options.dryRun) {
    logger.info(`[dry-run] Would unblock outbound TCP port ${port}`);
    action.status = 'success';
    return action;
  }

  try {
    logger.info(`Unblocking outbound TCP port ${port}...`);
    await platform.unblockPort(port);
    action.status = 'success';
    logger.success(`Unblocked outbound TCP port ${port}`);
  } catch (err) {
    action.status = 'failed';
    action.error = err instanceof Error ? err.message : String(err);
    logger.error(`Failed to unblock port ${port}: ${action.error}`);
  }

  return action;
}

/**
 * Check if a firewall rule is currently blocking the gateway port.
 * Note: Implementation varies by platform and may require elevated permissions.
 */
export async function isPortBlocked(
  platform: Platform,
  port: number = DEFAULT_GATEWAY_PORT
): Promise<boolean> {
  try {
    // Validate port to prevent command injection
    const safePort = validatePort(port);
    const { exec } = await import('../utils/exec.js');

    if (platform.name === 'darwin') {
      // Check our dedicated anchor for blocking rules
      const anchor = 'com.nox.openclaw';
      const { stdout } = await exec(`sudo pfctl -a ${anchor} -sr 2>/dev/null || true`);
      return stdout.includes(`port ${safePort}`) && stdout.includes('block');
    } else if (platform.name === 'linux') {
      const { stdout } = await exec(`sudo iptables -L OUTPUT -n 2>/dev/null | grep "${safePort}" || true`);
      return stdout.includes(`${safePort}`) && stdout.includes('DROP');
    } else if (platform.name === 'windows') {
      const { stdout } = await exec(`netsh advfirewall firewall show rule name="Nox Block OpenClaw" 2>nul || echo notfound`);
      return !stdout.includes('notfound') && stdout.includes('Block');
    }
  } catch {
    // If we can't check, assume not blocked
  }
  return false;
}
