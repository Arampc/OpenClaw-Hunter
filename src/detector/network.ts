/**
 * Network detection for OpenClaw gateway.
 * Checks if the gateway port is listening.
 * Supports auto-discovery of non-default ports.
 */

import * as net from 'node:net';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import type { GatewayDetection } from '../types/detection.js';
import { exec } from '../utils/exec.js';
import { pathExists } from '../utils/fs.js';
import { logger } from '../utils/logger.js';

const DEFAULT_GATEWAY_PORT = 18789;
const ALTERNATIVE_PORTS = [18789, 18790, 8789, 3000, 8080];
const CONNECT_TIMEOUT_MS = 2000;

/**
 * Check if a TCP port is listening on localhost.
 */
async function isPortListening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let resolved = false;

    const cleanup = () => {
      if (!resolved) {
        resolved = true;
        socket.destroy();
      }
    };

    socket.setTimeout(CONNECT_TIMEOUT_MS);

    socket.on('connect', () => {
      cleanup();
      resolve(true);
    });

    socket.on('timeout', () => {
      cleanup();
      resolve(false);
    });

    socket.on('error', () => {
      cleanup();
      resolve(false);
    });

    socket.connect(port, '127.0.0.1');
  });
}

/**
 * Try to read the gateway port from OpenClaw config file.
 */
async function getPortFromConfig(): Promise<number | undefined> {
  const configPath = path.join(os.homedir(), '.openclaw', 'openclaw.json');

  try {
    if (!(await pathExists(configPath))) {
      return undefined;
    }

    const content = await fs.readFile(configPath, 'utf8');
    const config = JSON.parse(content);

    // Check common config keys for port
    const port =
      config.gateway?.port ??
      config.port ??
      config.server?.port ??
      config.gatewayPort;

    if (typeof port === 'number' && port > 0 && port < 65536) {
      logger.debug(`Found port ${port} in config file`);
      return port;
    }
  } catch (err) {
    logger.debug(`Could not read port from config: ${err}`);
  }

  return undefined;
}

/**
 * Discover the gateway port by checking what ports openclaw processes are listening on.
 * Uses lsof on macOS/Linux or netstat on Windows.
 */
async function discoverPortFromProcess(): Promise<number | undefined> {
  const platform = os.platform();

  try {
    let cmd: string;

    if (platform === 'darwin' || platform === 'linux') {
      // Use lsof to find listening ports for openclaw processes
      cmd = 'lsof -i -P -n 2>/dev/null | grep -i openclaw | grep LISTEN || true';
    } else if (platform === 'win32') {
      // Use netstat and tasklist on Windows
      cmd = 'netstat -ano | findstr LISTENING 2>nul || echo ""';
    } else {
      return undefined;
    }

    const { stdout } = await exec(cmd, { timeout: 5000 });

    if (!stdout.trim()) {
      return undefined;
    }

    // Parse output to find port numbers
    // macOS/Linux lsof format: "openclaw  1234  user  5u  IPv4 ... TCP *:18789 (LISTEN)"
    // Windows netstat format: "TCP    0.0.0.0:18789    0.0.0.0:0    LISTENING    1234"
    const portMatch = stdout.match(/:(\d{4,5})\s+\(LISTEN\)|:(\d{4,5})\s+.*LISTENING/i);

    if (portMatch) {
      const port = parseInt(portMatch[1] || portMatch[2], 10);
      if (port > 0 && port < 65536) {
        logger.debug(`Discovered port ${port} from running process`);
        return port;
      }
    }
  } catch (err) {
    logger.debug(`Could not discover port from process: ${err}`);
  }

  return undefined;
}

/**
 * Scan alternative ports to find the gateway.
 */
async function scanAlternativePorts(): Promise<number | undefined> {
  logger.debug('Scanning alternative ports...');

  for (const port of ALTERNATIVE_PORTS) {
    if (await isPortListening(port)) {
      logger.debug(`Found listening port: ${port}`);
      return port;
    }
  }

  return undefined;
}

export interface GatewayDetectOptions {
  /** Specific port to check (skips auto-discovery if provided) */
  port?: number;
  /** Whether to auto-discover the port from config/processes */
  autoDiscover?: boolean;
  /** Whether to scan alternative ports if default not found */
  scanAlternatives?: boolean;
}

/**
 * Detect the OpenClaw gateway by checking if the port is listening.
 *
 * Detection strategy:
 * 1. If explicit port provided, check only that port
 * 2. Try to read port from config file
 * 3. Try to discover port from running processes
 * 4. Check default port (18789)
 * 5. Optionally scan alternative ports
 */
export async function detectGateway(
  options: GatewayDetectOptions | number = {}
): Promise<GatewayDetection> {
  // Support legacy signature: detectGateway(port)
  if (typeof options === 'number') {
    options = { port: options };
  }

  const {
    port: explicitPort,
    autoDiscover = true,
    scanAlternatives = true,
  } = options;

  // If explicit port provided, only check that
  if (explicitPort !== undefined) {
    logger.debug(`Checking explicit port ${explicitPort}...`);
    const listening = await isPortListening(explicitPort);
    return {
      found: listening,
      port: explicitPort,
      listening,
    };
  }

  // Auto-discovery flow
  let portToCheck: number | undefined;

  if (autoDiscover) {
    // 1. Try config file
    portToCheck = await getPortFromConfig();

    // 2. Try process discovery
    if (portToCheck === undefined) {
      portToCheck = await discoverPortFromProcess();
    }
  }

  // 3. Try default port
  if (portToCheck === undefined) {
    portToCheck = DEFAULT_GATEWAY_PORT;
  }

  logger.debug(`Detecting gateway on port ${portToCheck}...`);
  let listening = await isPortListening(portToCheck);

  if (listening) {
    logger.debug(`Gateway detected: port ${portToCheck} is listening`);
    return {
      found: true,
      port: portToCheck,
      listening: true,
    };
  }

  // 4. Scan alternatives if enabled and default not found
  if (scanAlternatives && portToCheck === DEFAULT_GATEWAY_PORT) {
    const altPort = await scanAlternativePorts();
    if (altPort !== undefined && altPort !== DEFAULT_GATEWAY_PORT) {
      logger.debug(`Gateway detected on alternative port: ${altPort}`);
      return {
        found: true,
        port: altPort,
        listening: true,
      };
    }
  }

  logger.debug(`Gateway not detected on port ${portToCheck}`);
  return {
    found: false,
    port: portToCheck,
    listening: false,
  };
}

/**
 * Get the default gateway port.
 */
export function getDefaultGatewayPort(): number {
  return DEFAULT_GATEWAY_PORT;
}

/**
 * Get the list of alternative ports that are scanned.
 */
export function getAlternativePorts(): number[] {
  return [...ALTERNATIVE_PORTS];
}
