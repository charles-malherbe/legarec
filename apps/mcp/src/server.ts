import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { LegarecClient } from './client';
import { ConfigError, readConfig } from './config';
import { logger } from './log';
import { createServer } from './tools';

/**
 * The Legarec MCP server, over stdio. Its configuration comes from the environment alone (LEGAREC_API_URL, LEGAREC_TOKEN or
 * LEGAREC_TOKEN_FILE). A wrong configuration does not stop it: each tool then answers with the French message, so that the
 * person reads in Claude what to fix.
 */
let client: LegarecClient | undefined;
let problem: ConfigError | undefined;
try {
  client = new LegarecClient(readConfig({ env: process.env }));
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  problem = error;
  logger.error('configuration refused', { hint: error.message });
}

const server = createServer(() => {
  if (problem) throw problem;
  return client as LegarecClient;
});
await server.connect(new StdioServerTransport());
logger.info('legarec mcp ready');
