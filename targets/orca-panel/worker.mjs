// Orca 侧边栏面板的后台程序。面板页面不能联网、不能读写文件，都由这里代办。
import { createRequire } from 'node:module';
import { homedir } from 'node:os';

// Orca 启动的程序不一定带终端里的 PATH，补上 orca 命令常见的位置
process.env.PATH = [
  process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin', `${homedir()}/.local/bin`, '/Applications/Orca.app/Contents/Resources/bin',
].filter(Boolean).join(':');

const require = createRequire(import.meta.url);
const { ACTIONS, run } = require('./app/lib/panel-actions.js');
const tool = require('./app/targets/orca.js');

export default function activate(orca) {
  for (const name of Object.keys(ACTIONS)) orca.panels.handle(name, (input) => run(name, input ?? {}, tool));
}
