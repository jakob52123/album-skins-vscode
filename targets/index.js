// 适配器清单。加一个新工具：在本目录写一个文件，导出 { id, title, detect, build, install, uninstall }
// （能用命令切换主题的再加 use），然后放进这个数组。
'use strict';
module.exports = [require('./t3code'), require('./orca'), ...require('./editors')];
