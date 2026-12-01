const assert = require('node:assert/strict');
const path = require('node:path');

const nodeModules = path.resolve(process.argv[2]);
const includeLazy = process.argv.includes('--include-lazy');

async function main() {
  const sharp = require(path.join(nodeModules, 'sharp'));
  const image = await sharp({ create: { width: 1, height: 1, channels: 4, background: '#000' } }).png().toBuffer();
  assert.ok(image.length, 'Sharp returned an empty image');
  console.log(`[native-probe] Loaded Sharp ${sharp.versions.sharp}`);

  if (includeLazy) {
    const zvec = require(path.join(nodeModules, '@zvec', 'zvec'));
    assert.equal(typeof zvec.ZVecOpen, 'function');
    console.log('[native-probe] Loaded Zvec');
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
