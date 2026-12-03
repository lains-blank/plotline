// Release tags must be "v" + package.json's version, so installers carry the right number.
// Usage: node scripts/check-version.cjs <tag>
const fs = require('node:fs');
const path = require('node:path');

/** @returns {string|null} null when the tag matches, otherwise an error message */
function checkVersion(tag, pkgVersion) {
  if (!/^v\d/.test(tag)) return `Release tags look like v${pkgVersion} (got "${tag}")`;
  if (tag.slice(1) !== pkgVersion) return `Tag ${tag} does not match package.json version ${pkgVersion}: bump the version or retag`;
  return null;
}

if (require.main === module) {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const err = checkVersion(process.argv[2] || '', pkg.version);
  if (err) {
    console.error(err);
    process.exit(1);
  }
  console.log(`version ok: ${pkg.version}`);
}

module.exports = { checkVersion };
