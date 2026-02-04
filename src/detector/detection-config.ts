/**
 * Default detection configuration patterns.
 * 
 * This module defines the patterns used to detect AI agent installations.
 * Patterns are checked in order of priority (first match wins).
 * 
 * To add support for a new agent variant:
 * 1. Add state directory pattern to `stateDirs`
 * 2. Add config file pattern to `configFiles`
 * 3. Add any new extraction paths to `extractionPatterns`
 * 4. Add provider patterns if using new AI providers
 * 5. Add channel patterns if using new communication channels
 */

import type { DetectionConfig } from '../types/config.js';

/**
 * Default detection configuration.
 * Can be extended or overridden via environment variables or config file.
 */
export const defaultDetectionConfig: DetectionConfig = {
  /**
   * State directory patterns (checked in order).
   * These are directories where the agent stores its state/data.
   */
  stateDirs: [
    { name: '.clawdbot', description: 'Clawdbot state directory' },
    { name: '.clawbot', description: 'Clawbot state directory' },
    { name: '.moltbot', description: 'Moltbot state directory' },
    { name: '.openclaw', description: 'OpenClaw state directory' },
    // Add new variants here as they are discovered
  ],

  /**
   * Config file patterns (checked in order).
   * Directory is relative to user home, file is the config filename.
   */
  configFiles: [
    { dir: '.clawdbot', file: 'clawdbot.json', description: 'Clawdbot config' },
    { dir: '.clawbot', file: 'clawbot.json', description: 'Clawbot config' },
    { dir: '.moltbot', file: 'moltbot.json', description: 'Moltbot config' },
    { dir: '.openclaw', file: 'openclaw.json', description: 'OpenClaw config' },
    // Support for alternative config locations
    { dir: '.clawdbot', file: 'config.json', description: 'Clawdbot alt config' },
    { dir: '.clawbot', file: 'config.json', description: 'Clawbot alt config' },
    { dir: '.moltbot', file: 'config.json', description: 'Moltbot alt config' },
    { dir: '.openclaw', file: 'config.json', description: 'OpenClaw alt config' },
  ],

  /**
   * Extraction patterns for config values.
   * Uses dot notation for nested paths. Paths are checked in order.
   */
  extractionPatterns: {
    model: [
      // Nested agent config structures
      'agents.defaults.model.primary',
      'agents.defaults.model.default',
      'agents.model.primary',
      'agents.model.default',
      'agent.model.primary',
      'agent.model',
      // Direct model config
      'model.primary',
      'model.default',
      'model.name',
      'model',
      // LLM-specific config
      'llm.model',
      'llm.modelId',
      'llm.model_id',
      // AI config section
      'ai.model',
      'ai.modelId',
      // Settings section
      'settings.model',
      'settings.modelId',
      // Flat config
      'modelId',
      'model_id',
      'modelName',
      'model_name',
    ],

    apiProvider: [
      // Auth/profile based
      'auth.profiles.default.provider',
      'auth.provider',
      'auth.default.provider',
      // Direct provider config
      'provider',
      'api.provider',
      'api_provider',
      'apiProvider',
      // LLM section
      'llm.provider',
      'llm.api_provider',
      // AI section
      'ai.provider',
      // Settings
      'settings.provider',
    ],

    autonomousMode: [
      'autonomous',
      'autonomousMode',
      'autonomous_mode',
      'settings.autonomous',
      'settings.autonomousMode',
      'agent.autonomous',
      'agents.autonomous',
      'mode.autonomous',
    ],

    workspace: [
      'agents.defaults.workspace',
      'agents.workspace',
      'agent.workspace',
      'workspace',
      'workdir',
      'workingDirectory',
      'working_directory',
      'settings.workspace',
    ],

    channels: [
      'channels',
      'communications',
      'integrations',
      'connectors',
      'messaging',
      'plugins.entries',
      'plugins.channels',
      'extensions',
    ],

    permissions: [
      'permissions',
      'capabilities',
      'access',
      'grants',
      'commands.nativeSkills',
      'skills',
      'features',
      'abilities',
    ],

    maxConcurrent: [
      'agents.defaults.maxConcurrent',
      'agents.defaults.max_concurrent',
      'agents.maxConcurrent',
      'maxConcurrent',
      'max_concurrent',
      'concurrency',
      'agents.defaults.subagents.maxConcurrent',
      'subagents.maxConcurrent',
    ],
  },

  /**
   * Provider detection patterns.
   * Used to infer the AI provider from model names.
   */
  providerPatterns: [
    {
      provider: 'anthropic',
      modelPatterns: ['claude', 'anthropic'],
    },
    {
      provider: 'openai',
      modelPatterns: ['gpt', 'openai', 'o1', 'o3', 'davinci', 'curie', 'babbage'],
    },
    {
      provider: 'google',
      modelPatterns: ['gemini', 'palm', 'bard', 'google'],
    },
    {
      provider: 'mistral',
      modelPatterns: ['mistral', 'mixtral'],
    },
    {
      provider: 'meta',
      modelPatterns: ['llama', 'meta'],
    },
    {
      provider: 'cohere',
      modelPatterns: ['cohere', 'command'],
    },
    {
      provider: 'deepseek',
      modelPatterns: ['deepseek'],
    },
    {
      provider: 'xai',
      modelPatterns: ['grok', 'xai'],
    },
  ],

  /**
   * Known communication channel patterns.
   */
  channelPatterns: [
    { id: 'telegram', displayName: 'Telegram', aliases: ['tg', 'tgbot'] },
    { id: 'whatsapp', displayName: 'WhatsApp', aliases: ['wa', 'whatsappbot'] },
    { id: 'slack', displayName: 'Slack', aliases: ['slackbot'] },
    { id: 'discord', displayName: 'Discord', aliases: ['discordbot'] },
    { id: 'email', displayName: 'Email', aliases: ['mail', 'smtp', 'imap'] },
    { id: 'sms', displayName: 'SMS', aliases: ['text', 'twilio'] },
    { id: 'signal', displayName: 'Signal', aliases: ['signalbot'] },
    { id: 'teams', displayName: 'Microsoft Teams', aliases: ['msteams', 'microsoftteams'] },
    { id: 'matrix', displayName: 'Matrix', aliases: ['element'] },
    { id: 'irc', displayName: 'IRC', aliases: ['ircbot'] },
    { id: 'xmpp', displayName: 'XMPP', aliases: ['jabber'] },
    { id: 'webhook', displayName: 'Webhook', aliases: ['webhooks', 'http'] },
    { id: 'api', displayName: 'API', aliases: ['rest', 'restapi'] },
  ],

  /**
   * Sensitive fields to redact from raw config output.
   * Prevents accidental exposure of secrets in logs/output.
   */
  sensitiveFields: [
    // Authentication tokens
    { field: 'token' },
    { field: 'apiKey' },
    { field: 'api_key' },
    { field: 'apikey' },
    { field: 'secret' },
    { field: 'secretKey' },
    { field: 'secret_key' },
    { field: 'password' },
    { field: 'passwd' },
    { field: 'credentials' },
    { field: 'auth', parent: 'gateway' },
    // Bot tokens
    { field: 'botToken' },
    { field: 'bot_token' },
    { field: 'accessToken' },
    { field: 'access_token' },
    { field: 'refreshToken' },
    { field: 'refresh_token' },
    // Keys
    { field: 'privateKey' },
    { field: 'private_key' },
    { field: 'signingKey' },
    { field: 'encryptionKey' },
    // Webhook secrets
    { field: 'webhookSecret' },
    { field: 'webhook_secret' },
    { field: 'signingSecret' },
  ],
};

/**
 * Get the detection configuration.
 */
export function getDetectionConfig(): DetectionConfig {
  return defaultDetectionConfig;
}
