# 希腊字母不酷？谁不喜欢看雷霆大字母（GreekLetterChaos）

作者：SilentieLa

osu! 的 [tosu](https://github.com/tosuapp/tosu) 插件。打图时，段位封面上的希腊字母 α β γ δ ε ζ η 会跳脸、下落、飞弹幕、跟着 Kiai 蹦迪。**仅用于 osu!mania 4K**，其他模式和键数不会显示任何东西。稳定版和 lazer 都可用。

![预览](docs/preview.png)

*A [tosu](https://github.com/tosuapp/tosu) in-game overlay for osu!mania 4K: Greek letters from dan covers jump, fall and dance beside your playfield. Double-tap F8 to switch modes.*

详细的安装步骤、设置和常见问题见 [使用说明](使用说明.md)。

## 安装

1. 在本仓库的 [Releases](../../releases/latest) 下载 `GreekLetterChaos.zip` 并解压，把 `GreekLetterChaos` 文件夹放进 tosu 的 `static` 文件夹。
2. 在 tosu 设置里打开游戏内叠加层（`ENABLE_INGAME_OVERLAY`），启动 osu!。
3. 在游戏里按叠加层编辑快捷键（默认 `Ctrl + Shift + Space`），在画面左上角附近右键，添加“希腊字母不酷？谁不喜欢看雷霆大字母”。
4. 把它拖到画面最左上角，右键点它选 `reset`，就会铺满整个画面。再按一次快捷键退出编辑。

任何分辨率都会自动适应。用 OBS 的话，把浏览器源的宽高设成和游戏画面一样。

## 游戏内切换

**快速连按两次 F8**（打开聊天栏后马上关上），会依次切换，并在画面上显示当前状态：

开（不挡谱） → 开（全屏） → 炫酷模式 → 关 → 开（不挡谱）……

两次间隔要在 0.9 秒以内，正常看聊天不会触发。状态会自动保存。没有反应时，可以在 tosu 设置页里改“总开关”和“不遮挡读谱区”，保存后立即生效。

## 炫酷模式

不受任何约束的满屏超级演出：字母铺天盖地，会直接挡住读谱区，并无视“不遮挡读谱区”、整活强度、不透明度和各项演出开关，只有总开关能关掉它。

## F8 监听程序（可选）

插件文件夹里的 `F8监听.exe` 能数准你连按 F8 有多快，手速够了会有惊喜。不运行它，其他功能都不受影响。

- 双击运行。tosu 没开的话会顺便打开，所以可以用它代替 `tosu.exe`。**退出 tosu 后，它会在几秒内自动关闭**，也可以右键托盘图标退出。
- 只在 osu! 窗口处于前台时查询 F8 这一个键，不装键盘钩子，不看其他按键，不联网，不写文件，不加开机启动。源码是 [helper/F8Listener.cs](helper/F8Listener.cs)。
- 程序没有数字签名，Windows 或杀毒软件可能会提示。不放心就不用运行，或者自己编译。

## 不挡谱

打开时，所有字母都只出现在轨道两侧，靠近轨道就整个淡出。

- **稳定版**：自动读取当前皮肤 `skin.ini` 里的 4K 轨道位置和宽度，换皮肤会跟着变。
- **lazer**：读不到皮肤，按默认的居中布局估算。位置不对时，把“识别方式”改成“手动”。

## tosu 版本兼容

建议使用 **v4.15.2 或更新**的版本。

| tosu 版本 | 情况 |
| --- | --- |
| v4.15.2 – v4.27.0 | 全部功能可用 |
| v4.2.0 – v4.15.1 | 可用。没有死亡演出；lazer 不能用 F8 切换，请在设置页里改 |
| v4.0.0 – v4.1.7 | 同上，另外没有 Kiai 蹦迪 |
| v2.7.1 – v3.6.0 | 没有游戏内叠加层，只能在 OBS 里用，功能同上一行 |
| 更早 | 不支持 |

v4.22.1 和 v4.27.0 用真实的 tosu 测试过；其他版本是对照 tosu 源码核对，并用模拟数据测试的。lazer 没有实机测试过。

## 帧率

叠加层帧率由 tosu 的 `INGAME_OVERLAY_MAX_FPS` 决定，默认 60（v4.12.0 起可以改）。想更流畅就改成自己屏幕的刷新率，最高 240。这个设置对所有插件都有效。

## 预览

直接双击插件文件夹里的 `index.html`，不开游戏也能逐个看演出。

## 开发

插件本身没有依赖，也不用构建，直接改 `GreekLetterChaos` 里的文件即可。改完运行测试（需要 Node.js 20 以上）：

```bash
node test/run.mjs
```

改了 `helper` 里的监听程序，就在 Windows 上运行 `helper\build.cmd`，它用系统自带的编译器生成 `F8监听.exe`，不用安装任何东西。

推送 `v` 开头的标签会自动测试、打包并创建 Release。

## 素材来源

字母图案取自 osu!mania 社区段位谱面的封面，版权归原作者：

- α β γ δ ε：Dan ~ REFORM ~（[2nd Pack](https://osu.ppy.sh/beatmapsets/1079998) 及配套单曲包）
- ζ：[Dan ~ Reform ~ Missingmap](https://osu.ppy.sh/beatmapsets/2193535)
- η：[Dan ~ REFORM ~ Finalmaps](https://osu.ppy.sh/beatmapsets/1188968)
