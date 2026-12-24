const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

test('Windows cleanup expires only stale plugin outputs, preserving profile and foreign files', () => {
  const script = execFileSync('wslpath', ['-w', path.resolve(__dirname, '../scripts/output.js')], { encoding:'utf8' }).trim();
  const result = execFileSync('/mnt/c/Program Files/nodejs/node.exe', ['-', script], {
    encoding: 'utf8',
    input: `
      const fs = require('node:fs/promises'), path = require('node:path');
      const {compactOutputs, cleanupExpiredOutputs} = require(process.argv[2]);
      (async () => {
        const root = await fs.mkdtemp(path.join(require('node:os').tmpdir(),'pf-retention-test-'));
        try {
          const tempDir = path.join(root, 'Outputs');
          await fs.mkdir(tempDir);
          const save = async () => (await compactOutputs({outputs:{sample:'a'.repeat(18000)}},{tempDir})).outputArtifact.path;
          const file = await save(), recent = await save(), extra = await save();
          const other = path.join(tempDir, 'another-plugin');
          const profile = path.join(root, 'Chrome');
          await fs.writeFile(other, 'keep');
          await fs.writeFile(profile, 'keep');
          await fs.writeFile(path.join(path.dirname(extra),'keep.txt'), 'keep');
          const old = new Date(Date.now()-25*3600000);
          for (const f of [file,extra]) {
            await fs.utimes(f,old,old);
            await fs.utimes(path.dirname(f),old,old);
          }
          await cleanupExpiredOutputs(tempDir);
          console.log(JSON.stringify([file,recent,extra,other,profile].map(f=>require('node:fs').existsSync(f))));
        } finally { await fs.rm(root,{recursive:true}); }
      })();
    `
  });
  assert.deepEqual(JSON.parse(result), [false,true,true,true,true]);
});
