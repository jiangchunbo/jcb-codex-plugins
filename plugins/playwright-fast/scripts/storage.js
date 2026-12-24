const fs = require('node:fs');
const path = require('node:path');
const { cleanupExpiredOutputs } = require('./output');

function prepareStorage() {
  const root = path.join(process.env.LOCALAPPDATA, 'PlaywrightFast');
  const temp = path.join(root, 'Temp');
  const outputs = path.join(root, 'Outputs');
  for (const dir of [root, temp, outputs]) {
    fs.mkdirSync(dir, { recursive: true });
    if (fs.lstatSync(dir).isSymbolicLink()) throw new Error('Unexpected storage link: ' + dir);
  }

  // An idle MCP needs no scratch directory. Only its browser inherits these paths.
  let scratch;
  function beginSession() {
    scratch = fs.mkdtempSync(path.join(temp, 'run-' + process.pid + '-'));
    process.env.TMP = process.env.TEMP = scratch;
  }
  function endSession() {
    if (!scratch) return;
    try { fs.rmdirSync(scratch); }
    catch (error) {
      if (error.code !== 'ENOTEMPTY') console.error(error.message);
    }
    scratch = undefined;
  }

  async function sweep() {
    await cleanupExpiredOutputs(outputs);
    for (const entry of await fs.promises.readdir(temp, { withFileTypes: true })) {
      const match = /^run-([1-9]\d{0,8})-[a-zA-Z0-9]{6}$/.exec(entry.name);
      if (!match || !entry.isDirectory() || entry.isSymbolicLink()) continue;
      const dir = path.join(temp, entry.name);
      const stat = await fs.promises.lstat(dir).catch(e => {
        if (e.code !== 'ENOENT') throw e;
      });
      if (!stat || stat.isSymbolicLink() || Date.now() - stat.mtimeMs < 86400000) continue;
      try { process.kill(Number(match[1]), 0); }
      catch (error) {
        if (error.code === 'ESRCH') await fs.promises.rm(dir, {recursive:true, force:true});
      }
    }
  }
  const run = () => sweep().catch(error => console.error('playwright-fast cleanup:', error.message));
  run();
  setInterval(run, 3600000).unref();
  return { outputs, beginSession, endSession };
}

module.exports = { prepareStorage };
