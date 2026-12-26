#!/bin/zsh -l
# 双击打开专辑皮肤面板；关掉这个终端窗口就是退出。
cd "${0:A:h}" && exec node cli.js ui
