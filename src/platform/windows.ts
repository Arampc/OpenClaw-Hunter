/**
 * Windows platform implementation.
 */

import * as os from 'node:os';
import * as path from 'node:path';
import type { Platform, ProcessInfo } from './index.js';
import type { PlatformName } from '../types/detection.js';
import { exec, validateServiceName, validateProcessName, validatePid, validatePort } from '../utils/exec.js';

const GATEWAY_SERVICE_NAME = 'OpenClawGateway';
const QUARANTINE_BASE = path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'NoxQuarantine');

function getLocalAppData(): string {
  return process.env.LOCALAPPDATA ?? path.join(process.env.USERPROFILE ?? 'C:\\Users\\User', 'AppData', 'Local');
}

/**
 * Get list of installed WSL2 distributions.
 */
async function getWslDistros(): Promise<string[]> {
  const distros: string[] = [];
  try {
    const { stdout } = await exec('wsl --list --quiet 2>nul', { timeout: 10000 });
    // WSL output may have BOM or encoding issues, clean it up
    const lines = stdout.replace(/\x00/g, '').trim().split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      const distro = line.trim();
      if (distro && !distro.toLowerCase().includes('windows subsystem')) {
        distros.push(distro);
      }
    }
  } catch {
    /* WSL not installed or no distros */
  }
  return distros;
}

/**
 * Get WSL2 home directory paths for all users across all distros.
 * Returns paths in the format: \\wsl.localhost\<distro>\home\<user>
 */
async function getWsl2HomePaths(): Promise<string[]> {
  const homes: string[] = [];
  const distros = await getWslDistros();
  
  for (const distro of distros) {
    // Check both \\wsl.localhost and \\wsl$ (older format)
    const wslPaths = [
      `\\\\wsl.localhost\\${distro}\\home`,
      `\\\\wsl$\\${distro}\\home`,
    ];
    
    for (const wslHome of wslPaths) {
      try {
        const { stdout } = await exec(`dir /b "${wslHome}" 2>nul`, { timeout: 5000 });
        const users = stdout.trim().split(/\r?\n/).filter(Boolean);
        for (const user of users) {
          if (user && user !== '.' && user !== '..') {
            homes.push(path.join(wslHome, user));
          }
        }
        // Also check /root
        homes.push(`\\\\wsl.localhost\\${distro}\\root`);
        break; // One path format worked, no need to try the other
      } catch {
        /* Path not accessible */
      }
    }
  }
  
  return homes;
}

export const windows: Platform = {
  name: 'windows' as PlatformName,

  getCliLocations(): string[] {
    const localAppData = getLocalAppData();
    const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files';
    const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    const binaryNames = ['openclaw', 'moltbot', 'clawdbot', 'clawbot'];
    const locations: string[] = [];
    
    for (const name of binaryNames) {
      locations.push(
        path.join(localAppData, 'Programs', name, `${name}.exe`),
        path.join(programFiles, name, `${name}.exe`),
        path.join(programFilesX86, name, `${name}.exe`),
      );
    }
    return locations;
  },

  getAppLocations(): string[] {
    return [];
  },

  getStateDirPath(user: string): string {
    const base = process.env.SYSTEMDRIVE ?? 'C:';
    const home = user && user !== 'SYSTEM'
      ? path.join(base, 'Users', user)
      : path.join(base, 'Users', os.userInfo().username);
    return path.join(home, '.openclaw');
  },

  /**
   * Get all WSL2 state directory paths (config directories in WSL2 installations).
   */
  async getWsl2StateDirs(): Promise<string[]> {
    const stateDirs: string[] = [];
    const wslHomes = await getWsl2HomePaths();
    const configNames = ['.openclaw', '.clawbot', '.clawdbot', '.moltbot'];
    
    for (const home of wslHomes) {
      for (const configName of configNames) {
        stateDirs.push(path.join(home, configName));
      }
    }
    
    return stateDirs;
  },

  /**
   * Get WSL2 CLI binary locations including npm packages.
   */
  async getWsl2CliLocations(): Promise<string[]> {
    const locations: string[] = [];
    const wslHomes = await getWsl2HomePaths();
    const binaryNames = ['openclaw', 'moltbot', 'clawdbot', 'clawbot'];
    
    for (const home of wslHomes) {
      for (const name of binaryNames) {
        // Common install locations in Linux
        locations.push(
          path.join(home, '.local', 'bin', name),
          path.join(home, 'bin', name),
        );
        
        // npm/yarn/pnpm package locations in user home
        locations.push(
          path.join(home, '.local', 'lib', 'node_modules', name),
          path.join(home, '.npm-global', 'lib', 'node_modules', name),
          path.join(home, '.npm-packages', 'lib', 'node_modules', name),
          path.join(home, '.npm', 'node_modules', name),
          path.join(home, 'npm', 'lib', 'node_modules', name),
          path.join(home, '.node_modules', name),
          path.join(home, 'node_modules', name),
          path.join(home, '.yarn', 'global', 'node_modules', name),
          path.join(home, '.config', 'yarn', 'global', 'node_modules', name),
          path.join(home, '.pnpm-global', 'node_modules', name),
        );
      }
      
      // Also check nvm directories - need to scan for node versions
      const nvmDir = path.join(home, '.nvm', 'versions', 'node');
      for (const name of binaryNames) {
        // We can't enumerate here, but we'll add common version patterns
        // The actual scanning happens in the detection functions
        locations.push(path.join(nvmDir, '*', 'lib', 'node_modules', name));
      }
    }
    
    // Also check common system paths via WSL
    const distros = await getWslDistros();
    for (const distro of distros) {
      for (const name of binaryNames) {
        locations.push(
          `\\\\wsl.localhost\\${distro}\\usr\\local\\bin\\${name}`,
          `\\\\wsl.localhost\\${distro}\\usr\\bin\\${name}`,
          `\\\\wsl.localhost\\${distro}\\opt\\${name}\\${name}`,
          // System-wide npm packages
          `\\\\wsl.localhost\\${distro}\\usr\\local\\lib\\node_modules\\${name}`,
          `\\\\wsl.localhost\\${distro}\\usr\\lib\\node_modules\\${name}`,
        );
      }
    }
    
    return locations;
  },

  getServiceName(_profile?: string): string {
    return GATEWAY_SERVICE_NAME;
  },

  async checkServiceRunning(name: string): Promise<boolean> {
    try {
      const safeName = validateServiceName(name);
      const { stdout } = await exec(
        `sc query ${safeName} 2>nul | findstr /C:"RUNNING"`,
        { timeout: 5000 }
      );
      return stdout.trim().length > 0;
    } catch {
      return false;
    }
  },

  async stopService(name: string): Promise<void> {
    const safeName = validateServiceName(name);
    await exec(`sc stop ${safeName} 2>nul`, { timeout: 15000 });
  },

  async disableService(name: string): Promise<void> {
    const safeName = validateServiceName(name);
    await this.stopService(safeName);
    await exec(`sc config ${safeName} start= disabled 2>nul`, { timeout: 5000 });
  },

  async findProcesses(name: string): Promise<ProcessInfo[]> {
    const results: ProcessInfo[] = [];
    try {
      // Validate process name to prevent command injection
      const safeName = validateProcessName(name);
      const { stdout } = await exec(
        `wmic process where "name like '%${safeName}%'" get ProcessId,Name,WorkingSetSize 2>nul`,
        { timeout: 10000 }
      );
      const lines = stdout.trim().split('\r\n').filter(Boolean);
      const header = lines[0]?.toLowerCase() ?? '';
      const pidIdx = header.includes('processid') ? header.split(/\s+/).indexOf('processid') : -1;
      const nameIdx = header.includes('name') ? header.split(/\s+/).indexOf('name') : -1;
      const memIdx = header.includes('workingsetsize') ? header.split(/\s+/).indexOf('workingsetsize') : -1;
      for (let i = 1; i < lines.length; i++) {
        const parts = lines[i].trim().split(/\s+/);
        const pid = pidIdx >= 0 ? parseInt(parts[pidIdx], 10) : NaN;
        const procName = nameIdx >= 0 ? parts[nameIdx] ?? 'openclaw' : 'openclaw';
        const mem = memIdx >= 0 ? parseInt(parts[memIdx], 10) : undefined;
        if (!Number.isNaN(pid)) {
          results.push({
            pid,
            name: procName,
            memory: Number.isNaN(mem) ? undefined : mem,
            user: undefined,
          });
        }
      }
      // Fallback: tasklist
      if (results.length === 0) {
        const { stdout: taskOut } = await exec(
          `tasklist /FI "IMAGENAME eq ${safeName}*" /FO CSV /NH 2>nul`,
          { timeout: 5000 }
        );
        const taskLines = taskOut.trim().split('\n').filter(Boolean);
        for (const line of taskLines) {
          const match = line.match(/"([^"]+)","(\d+)"/);
          if (match) {
            results.push({
              pid: parseInt(match[2], 10),
              name: match[1],
              user: undefined,
            });
          }
        }
      }
    } catch {
      /* return empty */
    }
    return results;
  },

  async killProcess(pid: number): Promise<void> {
    const safePid = validatePid(pid);
    await exec(`taskkill /F /PID ${safePid} 2>nul`);
  },

  async blockPort(port: number): Promise<void> {
    const safePort = validatePort(port);
    const ruleName = 'Nox Block OpenClaw';
    await exec(
      `netsh advfirewall firewall add rule name="${ruleName}" dir=out action=block protocol=TCP remoteport=${safePort} 2>nul`,
      { timeout: 5000 }
    );
  },

  async unblockPort(port: number): Promise<void> {
    await exec(
      'netsh advfirewall firewall delete rule name="Nox Block OpenClaw" 2>nul',
      { timeout: 5000 }
    );
  },

  getQuarantinePath(): string {
    return QUARANTINE_BASE;
  },

  async getAllUsers(): Promise<string[]> {
    const users: string[] = [];
    try {
      const { stdout } = await exec('wmic useraccount where localaccount="true" get name 2>nul', {
        timeout: 10000,
      });
      const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
      for (let i = 1; i < lines.length; i++) {
        const name = lines[i].trim();
        if (name && name !== 'Name') users.push(name);
      }
    } catch {
      /* fallback */
    }
    return users.length > 0 ? users : [os.userInfo().username];
  },
};
