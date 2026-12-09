const { execSync } = require('child_process');

const msg = process.argv.slice(2).join(' ').trim() || `chore: update site (${new Date().toISOString().slice(0, 16).replace('T', ' ')})`;
const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };

function run(cmd) {
  console.log('> ' + cmd);
  execSync(cmd, { stdio: 'inherit', env, timeout: 120000 });
}

run('node scripts/normalize_tizi.js');
run('node build.js');
run('node scripts/verify.js');
run('node scripts/audit_links_and_content.js');
run('git add -A');

const status = execSync('git status --porcelain', { env }).toString().trim();
if (!status) {
  console.log('Nothing new to commit. Pushing to ensure remote is up to date...');
} else {
  run(`git commit -m ${JSON.stringify(msg)}`);
}
run('git push -u origin main');
console.log('Published successfully!');
