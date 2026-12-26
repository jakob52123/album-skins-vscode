# 专辑皮肤 Album Skins

把专辑封面变成编辑器和 AI 编程工具的主题，支持 VS Code、Cursor、Antigravity IDE、T3 Code、Orca。内置 16 张周杰伦专辑，每张深浅各一套；也能搜任意歌手的任意专辑（中文就行，歌名也能搜），从封面自动取色生成主题。每天自动换一张，右下角显示今天的专辑名；还可以在窗口右侧显示一张往左渐隐的专辑封面。

![16 张内置专辑的浅色与深色配色](docs/palettes.png)

内置专辑：Jay · 范特西 · 八度空间 · 叶惠美 · 七里香 · 11月的萧邦 · 依然范特西 · 我很忙 · 魔杰座 · 跨时代 · 惊叹号 · 十二新作 · 哎呦，不错哦 · 周杰伦的床边故事 · 最伟大的作品 · 太阳之子

## 用在其他工具里

同一份专辑配色和渐隐封面，可以用命令行装进下面这些工具。需要 Node 20 以上，不用装依赖；装进 VS Code 系编辑器时会用 `npx` 临时下载打包工具。

| 工具 | 工具名 | 配色 | 封面背景 | 说明 |
|---|---|---|---|---|
| T3 Code | `t3code` | ✓ | ✓ | 在网页里换专辑，深浅跟随 T3 Code 的外观设置 |
| Orca | `orca` | ✓ 含终端 16 色 | ✓ | 在 Orca 侧边栏里换专辑，深浅成对 |
| Cursor / Antigravity IDE / Windsurf / VS Code | `cursor` `antigravity` `windsurf` `vscode` | ✓ | 需 background 扩展 | 装的就是本扩展，功能同下文 |

搜歌手、专辑名或歌名，点封面就换上，已经打开的窗口会直接变：

- **Orca**：点右侧栏的音符图标。
- **T3 Code**：它没有侧边栏接口，用网页。macOS 上双击 `专辑皮肤.command`，或运行 `node cli.js ui`。

也可以全用命令：

```sh
git clone https://github.com/jakob52123/album-skins-vscode && cd album-skins-vscode
node cli.js targets                            # 看本机装了哪些工具
node cli.js install t3code --album 范特西       # 装进 T3 Code 并切到这张
node cli.js use t3code 七里香                   # 换一张
node cli.js install orca                       # 装进 Orca，照它的提示做完首次设置
node cli.js use orca 跨时代                     # 换 Orca 的专辑，深浅一起换
node cli.js add 林俊杰 江南                     # 搜专辑，再加 --pick 序号 添加
node cli.js uninstall t3code                   # 卸载
```

- **T3 Code**：封面不透明度默认深色 0.30、浅色 0.22，用 `install t3code --opacity 0.4` 调整（0.05–0.6）。
- **Orca 的首次设置**：侧边栏面板带代码（联网搜专辑、更新主题），第一次装要你运行它打印的那条批准命令。然后在 Orca 设置里改两处，以后不用再进设置：
  1. 搜「背景不透明度」，改成 0.75，**再按回车**。不按回车就关掉设置，数值不会保存；默认的 1 会让 Orca 完全不画封面。
  2. 打开「插件」，在「专辑皮肤」卡片上点「使用」，深浅主题和终端配色一起换好。终端配色没跟着变的话，到「外观」里手动选「专辑皮肤」。
- **Orca 的封面范围**：封面从聊天栏和终端下面透出来；侧边栏和文档栏是 Orca 自己画的不透明底色，不会有封面。聊天栏最多透 20%，这是 Orca 的限制。
- **专辑数量**：内置加自己加的一共最多 32 张，这是 T3 Code 的上限。内置的也能移除，搜回来就恢复；移除时哪个工具正在用它，会用到你换下一张为止。数据存在 `~/.album-skins/`，和 VS Code 扩展里添加的专辑互不相通。
- **更新**：`git pull` 之后重跑一次 `node cli.js install all`，侧边栏面板才会用上新版。
- 两个工具用的都是官方的主题接口，不修改应用文件。卸载只删本项目写入的主题。

要支持新工具，在 `targets/` 加一个适配器文件并登记到 `targets/index.js`，接口说明写在那个文件开头。

## VS Code 扩展的功能

- **32 个内置主题**：配色是看着每张专辑的封面手调的，界面、代码高亮、终端 16 色、括号彩虹色都覆盖到，也给 [Error Lens](https://marketplace.visualstudio.com/items?itemName=usernamehw.errorlens) 配了色。代码文字与背景的对比度不低于 4.5:1（WCAG AA），注释不低于 3.2:1。
- **添加任意专辑**：边打边搜，歌手、专辑名、歌名都行，中文、昵称也认（「霉霉」「林俊杰」「晴天」）；搜歌名会列出收录这首歌的专辑（走 Apple iTunes 公开接口），选中后用封面自动取色，生成深浅两套配色，先预览再决定保不保留。最多 10 张。
- **每日换专辑**：三种方式——全部洗牌（一轮内不重复）、只从收藏里洗牌、按发行年份依次轮换。不喜欢的专辑可以排除。
- **选专辑时预览**：在列表里上下移动，配色就跟着变；按 Esc 还原。
- **状态栏角标**：右下角用这张专辑的金色显示「♪ 专辑名」。点一下打开专辑列表。
- **低调模式**：一键隐藏角标和封面，只留配色，适合开会投屏。
- **跟随系统外观**：同一张专辑，白天浅色、晚上深色。
- **渐隐封面（可选）**：窗口右侧显示当前专辑的封面，往左慢慢淡掉。换专辑时封面跟着换，不用重载窗口。

## 安装

1. 到 [Releases](https://github.com/jakob52123/album-skins-vscode/releases) 下载最新的 `.vsix` 文件。
2. 在 VS Code 的扩展面板点右上角「…」，选「从 VSIX 安装…」（Install from VSIX…）；或者在终端运行：

   ```sh
   code --install-extension album-skins-2.4.0.vsix
   ```

装好后会自动切到今天的专辑。

## 用法

点状态栏右下角的专辑名，或在命令面板（`Cmd/Ctrl+Shift+P`）搜「专辑皮肤」。

| 想做什么 | 怎么做 |
|---|---|
| 换专辑 | 「专辑皮肤：选专辑」，上下移动预览，回车确定 |
| 收藏 / 排除某张 | 在专辑列表里点这一行右边的 ☆ / ⊘ |
| 加一张别的专辑 | 「专辑皮肤：添加专辑…」，或在专辑列表里选「添加专辑…」，然后直接打歌手、专辑名或歌名 |
| 删掉自己加的专辑 | 专辑列表里点这一行右边的 🗑 |
| 随机换一张 | 「专辑皮肤：换一张」 |
| 取消手动选择，回到每天自动换 | 「专辑皮肤：恢复每日随机」 |
| 开会时隐藏角标和封面 | 「专辑皮肤：低调模式（开/关）」 |
| 改每日换的方式 | 设置 `albumSkins.shuffle`：`all` / `favorites` / `release-order` |
| 白天浅色、晚上深色 | 设置里打开 `albumSkins.followSystemAppearance` |

换成别的主题后，扩展就不会再自动换，角标也会隐藏。

### 自己加的专辑是怎么存的

- 取色结果和封面存在 VS Code 给扩展的全局存储目录里，不会写进你的项目。
- VS Code 的主题必须在安装时就声明好，所以扩展预留了 10 个「专辑皮肤 · 自定义 NN」空位主题。你加的专辑会占用一个空位，它的颜色通过 VS Code 官方的 `workbench.colorCustomizations`（以及代码高亮的两个同类设置）按主题名写进用户设置。扩展只写当前正在用的那一张，切走时会换成下一张的颜色。
- 自动取色不如手调：有的封面颜色很少（比如黑白照片），生成的配色会偏素。

## 渐隐封面

这个功能依赖另一个扩展 [background](https://marketplace.visualstudio.com/items?itemName=shalldie.background)（shalldie.background），默认是关着的。

1. 安装 background 扩展。
2. 在设置里打开 `albumSkins.syncBackground`。
3. 第一次打开时，扩展会从 Apple iTunes 下载 16 张内置封面到本机，大约 3 MB。
4. background 扩展会提示重载窗口，点确认。之后换专辑、加专辑，封面都会直接跟着换。

### 背景透明度

| 设置 | 默认值 | 作用 |
|---|---|---|
| `albumSkins.backgroundOpacity` | `null` | 通用不透明度；`null` 使用深色 **0.30**、浅色 **0.22** |
| `albumSkins.backgroundOpacityDark` | `null` | 深色主题覆盖；`null` / 未设置时继承通用值或深色默认值 |
| `albumSkins.backgroundOpacityLight` | `null` | 浅色主题覆盖；`null` / 未设置时继承通用值或浅色默认值 |

数值范围为 **0.05–0.6**，越大封面越明显；越界数值会限制到此范围，非法值按未设置处理。优先级：深浅覆盖 > 通用值 > 主题默认值。仅在 `albumSkins.syncBackground` 开启时生效。

点状态栏专辑名，在列表里选「调整背景透明度…」，可为当前深浅主题选择预设或「自动」（恢复继承），不会修改另一个主题的覆盖值。

修改后立即重新同步 background 的配置，无需手动重启本扩展；是否能直接显示取决于 background 版本，如提示「Apply and Reload」，仍需确认重载。

需要知道的几件事：

- 这会接管 background 扩展的「全屏」（fullscreen）背景设置。原来的设置会先保存起来，关掉 `albumSkins.syncBackground` 后自动还原。
- background 扩展靠修改 VS Code 自己的文件来显示背景图，这是它本身的工作方式，它的文档里有说明。因此 VS Code 可能提示「安装似乎已损坏」（实测 1.143 会出现），可以忽略。
- 换封面不用重载，靠的是借 background 扩展的自定义样式写入一组「主题 → 封面」的 CSS 规则；低调模式即时隐藏封面，靠的是规则里判断状态栏角标在不在。这些都不是 background 扩展官方支持的用法，它以后升级如果改了样式处理方式，封面可能不显示，但配色不受影响。

## 自己构建

主题文件、`albums.json` 和 `package.json` 都是 `build.js` 从 `data/albums.json` 生成的。配色映射在 `lib/theme.js`，内置专辑和自加专辑共用；自动取色在 `lib/palette.js`。要改内置配色，就改 `data/albums.json`，然后：

```sh
node build.js                        # 重新生成 themes/、albums.json、package.json、docs/palettes.svg
node --test lib/*.test.js            # 对比度、取色、构建产物检查
npx @vscode/vsce package             # 打包成 .vsix
```

## 版权说明

- 本项目是粉丝自制作品，与周杰伦本人、杰威尔音乐、各唱片公司以及其他任何歌手都没有关系，也没有得到他们的认可。专辑名称只用于标明配色的灵感来源。
- 本仓库**不包含**任何专辑封面。封面只在你需要时（显示封面、专辑列表的小图、添加专辑时取色）从 Apple iTunes 下载到你自己的电脑上，版权归原权利人所有。
- 代码和配色数据以 [MIT 许可证](LICENSE) 开源。

---

**English:** Turn album covers into VS Code color themes. Ships 32 hand-tuned themes from 16 Jay Chou albums (light + dark), and lets you add any album from Apple iTunes — its palette is generated automatically from the cover. Daily rotation (shuffle / favorites only / release order), live preview while picking, a status-bar album label, a discreet mode for screen sharing, follow-system light/dark, and an optional fading album-cover background (requires the `shalldie.background` extension). Covers are downloaded at runtime and are not distributed with this repository. Fan-made, not affiliated with or endorsed by any artist or label. MIT licensed.
