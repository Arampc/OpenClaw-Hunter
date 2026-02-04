/**
 * Platform abstraction layer for detection, enforcement, and isolation.
 */

import * as os from 'node:os';
import type { PlatformName } from '../types/detection.js';
import type { ProcessInfo } from '../types/detection.js';

export type { ProcessInfo };

export interface Platform {
  name: PlatformName;

  /** Paths to check for OpenClaw CLI binary. */
  getCliLocations(): string[];

  /** Paths to check for OpenClaw app bundle (e.g. macOS .app). */
  getAppLocations(): string[];

  /** State directory path for a given user (e.g. ~/.openclaw). */
  getStateDirPath(user: string): string;

  /** Service name for the gateway (e.g. launchd label, systemd unit). */
  getServiceName(profile?: string): string;

  /** Whether the given service is currently running. */
  checkServiceRunning(name: string): Promise<boolean>;

  /** Stop the given service. */
  stopService(name: string): Promise<void>;

  /** Disable the service from starting on boot. */
  disableService(name: string): Promise<void>;

  /** Find processes matching the given name. */
  findProcesses(name: string): Promise<ProcessInfo[]>;

  /** Kill process by PID. */
  killProcess(pid: number): Promise<void>;

  /** Block outbound TCP traffic to the given port (firewall). */
  blockPort(port: number): Promise<void>;

  /** Remove firewall block for the given port. */
  unblockPort(port: number): Promise<void>;

  /** Base directory for quarantined artifacts. */
  getQuarantinePath(): string;

  /** List of local user account names (for multi-user scan). */
  getAllUsers(): Promise<string[]>;

  /** [Windows only] Get WSL2 state directory paths. */
  getWsl2StateDirs?(): Promise<string[]>;

  /** [Windows only] Get WSL2 CLI binary locations. */
  getWsl2CliLocations?(): Promise<string[]>;
}

import { darwin } from './darwin.js';
import { linux } from './linux.js';
import { windows } from './windows.js';

export { darwin } from './darwin.js';
export { linux } from './linux.js';
export { windows } from './windows.js';

/**
 * Return the platform implementation for the current OS.
 */
export function getPlatform(): Platform {
  const platform = os.platform();
  switch (platform) {
    case 'darwin':
      return darwin;
    case 'linux':
      return linux;
    case 'win32':
      return windows;
    default:
      throw new Error(`Unsupported platform: ${platform}`);
  }
}
