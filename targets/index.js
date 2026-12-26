// 适配器清单。加一个新工具：在本目录写一个文件，导出 { id, title, detect, build, install, uninstall }
// （能换专辑的再加 current、use；专辑库变了要跟着变的加 sync），然后放进这个数组。
'use strict';
module.exports = [require('./t3code'), require('./orca'), ...require('./editors')];
