// Independent local fixtures used by source tests only. Never bundled in the MCP.
const path = require('node:path');
const os = require('node:os');
const { playwrightVersion } = require('../runtime.json');
exports.resolveRuntime = () => {
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const nodeModules = path.join(home, 'runtimes', 'playwright-fast', playwrightVersion, 'node_modules');
  const { chromium } = require(path.join(nodeModules, 'playwright'));
  return { nodeModules, browserExecutablePath: chromium.executablePath() };
};
