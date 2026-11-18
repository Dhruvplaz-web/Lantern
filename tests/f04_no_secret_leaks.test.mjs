import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function walkFiles(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!['node_modules', '.git', '__pycache__'].includes(e.name)) out.push(...walkFiles(full, exts));
    } else if (exts.some((x) => e.name.endsWith(x))) {
      out.push(full);
    }
  }
  return out;
}

test('F-04: zero hardcoded Mappls or xAI secrets in src/ and dist/, and build secret guard script exists', () => {
  const mapplsKeyRegex = /['"]([a-z]{30,40})['"]/;
  const xaiKeyRegex = /xai-[0-9A-Za-z_-]{15,}/;

  for (const file of walkFiles('src', ['.ts', '.tsx', '.js', '.mjs'])) {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (/mappls/i.test(line) || /DEFAULT_MAPPLS_KEY/.test(line)) {
        const m = line.match(mapplsKeyRegex);
        assert.ok(
          !m,
          `Hardcoded Mappls key literal found in ${file}:${idx + 1} (${m ? m[1].slice(0, 4) + '...' : ''})`
        );
      }
      assert.ok(!xaiKeyRegex.test(line), `Hardcoded xAI key found in ${file}:${idx + 1}`);
    });
  }

  // Verify build-time dist secret check script exists and is wired into package.json build script
  assert.ok(fs.existsSync('scripts/check_dist_secrets.mjs'), 'scripts/check_dist_secrets.mjs must exist');
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.ok(
    pkg.scripts.build.includes('check_dist_secrets.mjs'),
    `package.json build script must execute check_dist_secrets.mjs (got: "${pkg.scripts.build}")`
  );
});
