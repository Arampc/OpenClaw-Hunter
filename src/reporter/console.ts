/**
 * Console output formatting with branding and tables.
 */

import chalk from 'chalk';
import Table from 'cli-table3';
import type {
  DetectionResult,
  EnforcementResult,
  IsolationResult,
  QuarantineManifest,
} from '../types/index.js';
import { printBanner } from '../branding.js';
import { getDetectionConfig } from '../detector/detection-config.js';

// Re-export printBanner from branding for backward compatibility
export { printBanner };

/**
 * Format bytes to human-readable string.
 */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

/**
 * Get status indicator for detection summary.
 */
function getStatusIndicator(summary: DetectionResult['summary'], hasQuarantined = false): string {
  if (hasQuarantined) {
    return chalk.cyan('🔒 QUARANTINED');
  }
  switch (summary) {
    case 'not-installed':
      return chalk.green('✓ CLEAN');
    case 'installed-not-running':
      return chalk.yellow('⚠ INSTALLED (not running)');
    case 'installed-and-running':
      return chalk.red('✖ INSTALLED & RUNNING');
  }
}

/**
 * Get colored status text.
 */
function getStatusText(summary: DetectionResult['summary'], hasQuarantined = false): string {
  if (hasQuarantined) {
    return chalk.cyan('Quarantined');
  }
  switch (summary) {
    case 'not-installed':
      return chalk.green('Not installed');
    case 'installed-not-running':
      return chalk.yellow('Installed (not running)');
    case 'installed-and-running':
      return chalk.red('Installed & Running');
  }
}

/**
 * Print detection results to console.
 */
export function printDetectionResult(result: DetectionResult, quarantined: QuarantineManifest[] = []): void {
  const hasQuarantined = quarantined.length > 0;

  // Status header
  console.log();
  console.log(getStatusIndicator(result.summary, hasQuarantined));
  console.log();

  // Main status table
  const mainTable = new Table({
    chars: {
      'top': '─', 'top-mid': '┬', 'top-left': '┌', 'top-right': '┐',
      'bottom': '─', 'bottom-mid': '┴', 'bottom-left': '└', 'bottom-right': '┘',
      'left': '│', 'left-mid': '├', 'mid': '─', 'mid-mid': '┼',
      'right': '│', 'right-mid': '┤', 'middle': '│',
    },
    colWidths: [20, 50],
  });

  mainTable.push(
    [chalk.bold('Status'), getStatusText(result.summary, hasQuarantined)],
    [chalk.bold('Hostname'), result.hostname],
    [chalk.bold('Platform'), result.platform],
    [chalk.bold('Timestamp'), result.timestamp],
  );

  console.log(mainTable.toString());
  console.log();

  // Details table
  if (result.summary !== 'not-installed') {
    const detailsTable = new Table({
      head: [chalk.bold('Component'), chalk.bold('Status'), chalk.bold('Details')],
      chars: {
        'top': '─', 'top-mid': '┬', 'top-left': '┌', 'top-right': '┐',
        'bottom': '─', 'bottom-mid': '┴', 'bottom-left': '└', 'bottom-right': '┘',
        'left': '│', 'left-mid': '├', 'mid': '─', 'mid-mid': '┼',
        'right': '│', 'right-mid': '┤', 'middle': '│',
      },
      colWidths: [15, 15, 40],
    });

    // CLI Binary
    detailsTable.push([
      'CLI Binary',
      result.cli.found ? chalk.red('Found') : chalk.green('Not found'),
      result.cli.found
        ? `${result.cli.path}${result.cli.version ? ` (v${result.cli.version})` : ''}`
        : '-',
    ]);

    // App Bundle
    detailsTable.push([
      'App Bundle',
      result.app.found ? chalk.red('Found') : chalk.green('Not found'),
      result.app.found ? result.app.path ?? '-' : '-',
    ]);

    // State Dir
    detailsTable.push([
      'State Dir',
      result.stateDir.found ? chalk.red('Found') : chalk.green('Not found'),
      result.stateDir.found ? result.stateDir.path ?? '-' : '-',
    ]);

    // Config
    detailsTable.push([
      'Config',
      result.config.found ? chalk.red('Found') : chalk.green('Not found'),
      result.config.found ? result.config.path ?? '-' : '-',
    ]);

    // If config has details, show model info in the table
    if (result.config.details?.model) {
      detailsTable.push([
        'AI Model',
        chalk.red('Configured'),
        `${result.config.details.model}${result.config.details.apiProvider ? ` (${result.config.details.apiProvider})` : ''}`,
      ]);
    }

    // Show autonomous mode if enabled
    if (result.config.details?.autonomousMode) {
      detailsTable.push([
        'Autonomous',
        chalk.red('ENABLED'),
        chalk.red('Agent has autonomous execution'),
      ]);
    }

    // Service
    detailsTable.push([
      'Service',
      result.service.found
        ? result.service.running
          ? chalk.red('Running')
          : chalk.yellow('Stopped')
        : chalk.green('Not found'),
      result.service.found ? result.service.name ?? '-' : '-',
    ]);

    // Gateway
    detailsTable.push([
      'Gateway',
      result.gateway.found
        ? result.gateway.listening
          ? chalk.red('Listening')
          : chalk.yellow('Not listening')
        : chalk.green('Not found'),
      result.gateway.found ? `Port ${result.gateway.port}` : '-',
    ]);

    // Docker
    detailsTable.push([
      'Docker',
      result.docker.found ? chalk.red('Found') : chalk.green('Not found'),
      result.docker.found
        ? `${result.docker.containers?.length ?? 0} containers, ${result.docker.images?.length ?? 0} images`
        : '-',
    ]);

    console.log(chalk.bold('Detection Details:'));
    console.log(detailsTable.toString());
    console.log();

    // Configuration details section
    if (result.config.found && result.config.details) {
      const details = result.config.details;
      const detectionConfig = getDetectionConfig();
      
      // Build channel display name lookup from config
      const channelDisplayNames = new Map<string, string>();
      for (const pattern of detectionConfig.channelPatterns) {
        channelDisplayNames.set(pattern.id, pattern.displayName);
      }
      
      // Communication channels
      if (details.channels) {
        const enabledChannels: string[] = [];
        
        // Process all channel keys dynamically
        for (const [key, enabled] of Object.entries(details.channels)) {
          if (key === 'other') continue; // Handle separately
          if (enabled) {
            // Use display name from config, or capitalize the key
            const displayName = channelDisplayNames.get(key) ?? 
              key.charAt(0).toUpperCase() + key.slice(1);
            enabledChannels.push(displayName);
          }
        }
        
        // Add unknown/other channels
        if (details.channels.other && Array.isArray(details.channels.other)) {
          for (const channel of details.channels.other) {
            // Capitalize unknown channels
            const displayName = channel.charAt(0).toUpperCase() + channel.slice(1);
            enabledChannels.push(displayName);
          }
        }

        if (enabledChannels.length > 0) {
          const channelTable = new Table({
            chars: {
              'top': '─', 'top-mid': '┬', 'top-left': '┌', 'top-right': '┐',
              'bottom': '─', 'bottom-mid': '┴', 'bottom-left': '└', 'bottom-right': '┘',
              'left': '│', 'left-mid': '├', 'mid': '─', 'mid-mid': '┼',
              'right': '│', 'right-mid': '┤', 'middle': '│',
            },
            colWidths: [25, 45],
          });

          channelTable.push([
            chalk.bold('Communication Channels'),
            enabledChannels.map(c => chalk.red(c)).join(', '),
          ]);

          console.log(chalk.bold('Configuration Analysis:'));
          console.log(channelTable.toString());
          console.log();
        }
      }

      // Permissions
      if (details.permissions && details.permissions.length > 0) {
        const permTable = new Table({
          head: [chalk.bold('Granted Permissions')],
          chars: {
            'top': '─', 'top-mid': '┬', 'top-left': '┌', 'top-right': '┐',
            'bottom': '─', 'bottom-mid': '┴', 'bottom-left': '└', 'bottom-right': '┘',
            'left': '│', 'left-mid': '├', 'mid': '─', 'mid-mid': '┼',
            'right': '│', 'right-mid': '┤', 'middle': '│',
          },
          colWidths: [50],
        });

        for (const perm of details.permissions) {
          permTable.push([chalk.yellow(perm)]);
        }

        console.log(chalk.bold('Agent Permissions:'));
        console.log(permTable.toString());
        console.log();
      }
    }
  }

  // Processes table
  if (result.processes.length > 0) {
    const processTable = new Table({
      head: [
        chalk.bold('PID'),
        chalk.bold('Name'),
        chalk.bold('User'),
        chalk.bold('Memory'),
      ],
      chars: {
        'top': '─', 'top-mid': '┬', 'top-left': '┌', 'top-right': '┐',
        'bottom': '─', 'bottom-mid': '┴', 'bottom-left': '└', 'bottom-right': '┘',
        'left': '│', 'left-mid': '├', 'mid': '─', 'mid-mid': '┼',
        'right': '│', 'right-mid': '┤', 'middle': '│',
      },
    });

    for (const proc of result.processes) {
      processTable.push([
        String(proc.pid),
        proc.name,
        proc.user ?? '-',
        proc.memory ? formatBytes(proc.memory) : '-',
      ]);
    }

    console.log(chalk.bold('Running Processes:'));
    console.log(processTable.toString());
    console.log();
  }
}

/**
 * Print enforcement results to console.
 */
export function printEnforcementResult(result: EnforcementResult): void {
  console.log();
  console.log(chalk.bold('Enforcement Results:'));
  console.log();

  const table = new Table({
    head: [
      chalk.bold('Action'),
      chalk.bold('Target'),
      chalk.bold('Status'),
      chalk.bold('Details'),
    ],
    chars: {
      'top': '─', 'top-mid': '┬', 'top-left': '┌', 'top-right': '┐',
      'bottom': '─', 'bottom-mid': '┴', 'bottom-left': '└', 'bottom-right': '┘',
      'left': '│', 'left-mid': '├', 'mid': '─', 'mid-mid': '┼',
      'right': '│', 'right-mid': '┤', 'middle': '│',
    },
    colWidths: [16, 32, 10, 40],
    wordWrap: true,
  });

  for (const action of result.actions) {
    let statusText: string;
    switch (action.status) {
      case 'success':
        statusText = chalk.green('Success');
        break;
      case 'failed':
        statusText = chalk.red('Failed');
        break;
      case 'skipped':
        statusText = chalk.yellow('Skipped');
        break;
      case 'pending':
        statusText = chalk.gray('Pending');
        break;
    }

    const details = action.dryRun
      ? chalk.dim('(dry-run)')
      : action.error ?? '';

    table.push([
      action.type,
      action.target,
      statusText,
      details,
    ]);
  }

  console.log(table.toString());
  console.log();

  // Summary
  const { summary } = result;
  console.log(chalk.bold('Summary:'));
  console.log(`  Total: ${summary.total}`);
  console.log(`  ${chalk.green('Success:')} ${summary.success}`);
  console.log(`  ${chalk.red('Failed:')} ${summary.failed}`);
  console.log(`  ${chalk.yellow('Skipped:')} ${summary.skipped}`);
  console.log();
}

/**
 * Print isolation results to console.
 */
export function printIsolationResult(result: IsolationResult): void {
  console.log();
  console.log(chalk.bold('Isolation Results:'));
  console.log();

  const table = new Table({
    head: [
      chalk.bold('Action'),
      chalk.bold('Target'),
      chalk.bold('Status'),
      chalk.bold('Details'),
    ],
    chars: {
      'top': '─', 'top-mid': '┬', 'top-left': '┌', 'top-right': '┐',
      'bottom': '─', 'bottom-mid': '┴', 'bottom-left': '└', 'bottom-right': '┘',
      'left': '│', 'left-mid': '├', 'mid': '─', 'mid-mid': '┼',
      'right': '│', 'right-mid': '┤', 'middle': '│',
    },
    colWidths: [16, 32, 10, 40],
    wordWrap: true,
  });

  for (const action of result.actions) {
    let statusText: string;
    switch (action.status) {
      case 'success':
        statusText = chalk.green('Success');
        break;
      case 'failed':
        statusText = chalk.red('Failed');
        break;
      case 'pending':
        statusText = chalk.gray('Pending');
        break;
    }

    const details = action.quarantinePath ?? action.error ?? '';

    table.push([
      action.type,
      action.target,
      statusText,
      details,
    ]);
  }

  console.log(table.toString());
  console.log();

  // Quarantine info
  if (result.quarantine) {
    console.log(chalk.bold('Quarantine Info:'));
    console.log(`  ID: ${result.quarantine.id}`);
    console.log(`  Path: ${result.quarantine.path}`);
    console.log(`  Artifacts: ${result.quarantine.manifest.artifacts.length}`);
    console.log();
  }
}

/**
 * Print a simple status message.
 */
export function printStatus(message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info'): void {
  const prefix = {
    info: chalk.blue('ℹ'),
    success: chalk.green('✓'),
    warning: chalk.yellow('⚠'),
    error: chalk.red('✖'),
  };
  console.log(`${prefix[type]} ${message}`);
}

/**
 * Print quarantine notice box for scan results.
 */
export function printQuarantineNotice(quarantined: QuarantineManifest[]): void {
  if (quarantined.length === 0) return;

  // Create a distinctive box for quarantine notice
  const boxWidth = 60;
  const horizontalLine = '═'.repeat(boxWidth - 2);
  const emptyLine = '║' + ' '.repeat(boxWidth - 2) + '║';

  console.log();
  console.log(chalk.cyan('╔' + horizontalLine + '╗'));
  console.log(chalk.cyan(emptyLine));
  
  // Title
  const title = `🔒 ${quarantined.length} QUARANTINED ITEM${quarantined.length > 1 ? 'S' : ''} FOUND`;
  const titlePadding = Math.floor((boxWidth - 2 - title.length) / 2);
  console.log(chalk.cyan('║') + ' '.repeat(titlePadding) + chalk.bold.cyan(title) + ' '.repeat(boxWidth - 2 - titlePadding - title.length) + chalk.cyan('║'));
  
  console.log(chalk.cyan(emptyLine));

  // Show each quarantined item
  for (const item of quarantined) {
    const idLine = `   ID: ${item.id}`;
    console.log(chalk.cyan('║') + chalk.white(idLine) + ' '.repeat(Math.max(0, boxWidth - 2 - idLine.length)) + chalk.cyan('║'));
    
    const artifactLine = `   Artifacts: ${item.artifacts.length} quarantined`;
    console.log(chalk.cyan('║') + chalk.dim(artifactLine) + ' '.repeat(Math.max(0, boxWidth - 2 - artifactLine.length)) + chalk.cyan('║'));
    
    if (item.detection?.model) {
      const modelLine = `   Model: ${item.detection.model}`;
      const truncatedModel = modelLine.length > boxWidth - 4 ? modelLine.substring(0, boxWidth - 7) + '...' : modelLine;
      console.log(chalk.cyan('║') + chalk.dim(truncatedModel) + ' '.repeat(Math.max(0, boxWidth - 2 - truncatedModel.length)) + chalk.cyan('║'));
    }
    
    if (quarantined.indexOf(item) < quarantined.length - 1) {
      console.log(chalk.cyan('║') + chalk.dim('   ' + '─'.repeat(boxWidth - 6)) + '   ' + chalk.cyan('║'));
    }
  }
  
  console.log(chalk.cyan(emptyLine));
  
  // Footer hint
  const hint1 = 'Use "nox isolate list" for details';
  const hint1Padding = Math.floor((boxWidth - 2 - hint1.length) / 2);
  console.log(chalk.cyan('║') + ' '.repeat(hint1Padding) + chalk.dim(hint1) + ' '.repeat(boxWidth - 2 - hint1Padding - hint1.length) + chalk.cyan('║'));
  
  const hint2 = '"nox isolate revert" to restore, "nox purge" to delete';
  const hint2Padding = Math.floor((boxWidth - 2 - hint2.length) / 2);
  console.log(chalk.cyan('║') + ' '.repeat(hint2Padding) + chalk.dim(hint2) + ' '.repeat(boxWidth - 2 - hint2Padding - hint2.length) + chalk.cyan('║'));
  
  console.log(chalk.cyan(emptyLine));
  console.log(chalk.cyan('╚' + horizontalLine + '╝'));
  console.log();
}
