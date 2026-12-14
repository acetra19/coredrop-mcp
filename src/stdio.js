#!/usr/bin/env node
// Local use: add to Claude Desktop / Claude Code / Cursor as a stdio MCP server.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerTools, SERVER_INFO, INSTRUCTIONS } from './tools.js';
import { registerPrompts } from './prompts.js';
import { registerSafetyTools } from './safety.js';

const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });
registerTools(server);
registerSafetyTools(server);
registerPrompts(server);
await server.connect(new StdioServerTransport());
