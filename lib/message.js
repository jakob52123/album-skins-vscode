// 给用户看的报错，命令行和面板共用。
'use strict';

module.exports = function message(error) {
  if (error.rateLimited) return 'iTunes 限流了，过几分钟再试';
  if (error.name === 'TimeoutError' || error.message === 'fetch failed') return '连不上 iTunes，看看网络再试';
  if (error.killed) return `${error.cmd.split(' ')[0]} 命令一直没有回应，过会儿再试`;
  return (error.stderr?.toString().trim() || error.message).split('\n')[0]; // 外部命令的报错可能有几十行，只留第一行
};
