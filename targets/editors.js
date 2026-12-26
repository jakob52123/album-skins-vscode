// VS Code 系编辑器（VS Code、Cursor、Antigravity IDE、Windsurf…）：直接装同一个 .vsix。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const EXTENSION = 'jakob.album-skins';
const ROOT = path.join(__dirname, '..');

const EDITORS = [
  ['vscode', 'VS Code', ['code', '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code']],
  ['cursor', 'Cursor', ['/Applications/Cursor.app/Contents/Resources/app/bin/cursor', 'cursor']],
  ['antigravity', 'Antigravity IDE', ['/Applications/Antigravity IDE.app/Contents/Resources/app/bin/antigravity-ide', 'antigravity-ide']],
  ['windsurf', 'Windsurf', ['windsurf', '/Applications/Windsurf.app/Contents/Resources/app/bin/windsurf']],
];

function findBin(candidates) {
  const dirs = (process.env.PATH || '').split(path.delimiter);
  return candidates.flatMap((c) => (path.isAbsolute(c) ? [c] : dirs.map((d) => path.join(d, c)))).find((f) => fs.existsSync(f));
}

function build(dir) {
  const file = path.join(dir, 'album-skins.vsix');
  fs.mkdirSync(dir, { recursive: true });
  execFileSync('npx', ['--yes', '@vscode/vsce', 'package', '--out', file], { cwd: ROOT, stdio: 'pipe' });
  return file;
}

module.exports = EDITORS.map(([id, title, candidates]) => ({
  id, title, build,
  detect: () => Boolean(findBin(candidates)),
  install() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'album-skins-vsix-'));
    try {
      execFileSync(findBin(candidates), ['--install-extension', build(dir), '--force'], { stdio: 'pipe' });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return `扩展已装进 ${title}。命令面板搜「专辑皮肤」。渐隐封面仍需装 background 扩展，见 README。`;
  },
  uninstall() {
    if (!findBin(candidates)) throw new Error(`本机没找到 ${title}`);
    execFileSync(findBin(candidates), ['--uninstall-extension', EXTENSION], { stdio: 'pipe' });
    return `已从 ${title} 卸载。`;
  },
}));
