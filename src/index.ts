/**
 * Nox OpenClaw Detector CLI - Entry point
 * OpenClaw Detection & Enforcement by Nox Security
 */

import { run } from './cli.js';

run().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(2);
});
