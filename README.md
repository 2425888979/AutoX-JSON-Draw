# 你画我猜 · 手机自动画图

AutoX.js 脚本 + 本地 QuickDraw 简笔画词库。在悬浮窗里给出词语后，按
“一笔一笔”变成真实触摸手势，直接画进当前前台 App 的画布。

## 文件

```
main.js                AutoX.js 脚本（Rhino）
words/                 词库文件夹，一个词一个 .json，文件名即词语
```

## 安装

1. 安装 AutoX.js（官网：https://www.autoxjs.com/ ，下载：https://github.com/aiselp/AutoX/releases）

2. 打开 AutoX.js，授予：
   - 悬浮窗 / 显示在其他应用上层
   - 后台弹出界面（魅族等系统在应用权限里单独给）
   - 无障碍服务（系统设置 → 无障碍 → 已下载的服务 → AutoX.js）
   - 关闭电池优化，后台保活
   - 侧拉菜单里打开「前台服务」，避免切到游戏后脚本被回收
3. 把 `main.js` 和整个 `words/` 文件夹放到 AutoX 的脚本目录，建议：

```
/sdcard/脚本/sketch-injector/
```

   这个目录下应有 `main.js` 和 `words/`。
   主脚本只读 `words/`，不放 `sketches.json` 也能运行。

## 使用

1. 在 AutoX 里运行 `main.js`，屏幕上出现“自动画图”悬浮条。
2. 打开你画我猜 App，进入可以落笔的画布界面。
3. 点「标定」，依次点画布左上角、右下角；悬浮条会暂时消失，标定完自动回来。
   可拖动标题移动悬浮条，尽量放在画布外。
4. 出词后点「输入词」，输入词语（如 `猫`），立即开始画；
   或在「词表」里按分类点选。
5. 打开「自动:关」可改为自动读屏取词：当前 App 的无障碍节点里出现
   词库中的词就自动画（Canvas 绘制的文字读不到）。

## 按钮

```
输入词   输入提示词，查词库并开始画
词表     常用 / 按分类列出 words/ 里的词
标定     重新量画布矩形
自动     自动读词开关（默认关）
速度     慢 / 中 / 快
重画     把上一个词再画一遍（轮换下一个变体）
         绘制中面板会穿透不接点击；按音量下键可停
设置     拉伸铺满 / 清除标定 / 重新载入词库 / 词库信息
退出     结束脚本
```

## 词库文件

目录：

```
/sdcard/脚本/sketch-injector/words/
```

文件名就是提示词，比如 `猫.json`、`房子.json`；`_` 开头的文件不加载
（`_模板.json` 可直接复制改名）。增删文件后在悬浮条
**设置 → 重新载入词库**，不用重启脚本。

一个词的文件格式（坐标 0~1）：

```json
{
  "group": "动物",
  "variants": [
    {
      "strokes": [
        [[0.1, 0.2], [0.3, 0.4], [0.5, 0.3]],
        [[0.2, 0.6], [0.4, 0.7]]
      ]
    }
  ]
}
```

- `variants` 可放多个变体，重画时轮换
- 只写一个变体时可直接 `{"group":"动物","strokes":[...]}` 
- 别名文件：`{"alias":"猫","group":"动物"}`
- 点坐标必须在 0~1，每笔至少 2 点
- `group` 可省略（归入“其他”）；分类名自由
- 只需要 `words/`；旧的 `sketches.json` 已不再读取，可以删除

## 注意

- 坐标按屏幕像素记录，换横竖屏或分辨率后需重新标定。
- 现有词库 232 词加 18 个别名；查不到的词不会画，可在 words/ 自行补。
- 笔画按弧长匀速，首笔几乎立即落下，整幅通常 3~5 秒。
- 个别 App 会拒收无障碍手势或判定为外挂，先在系统画板 / 便签上试一次。
- 自动读词可能被聊天区的同名词误触发，默认关闭。
- 数据来源：Google QuickDraw simplified dataset（CC BY 4.0）。
- 请只在允许的场合使用。

## 词库来源与重新生成

工程目录下：

```
tools/wordmap.py      中文 → QuickDraw 分类映射
tools/gen_library.py  下载前 400KB/类，过滤 recognized，RDP 抽稀
tools/split_lib.py    把 data/sketches.json 拆成 words/ 单文件
tools/sample.png      样例渲染
```

重新生成：

```
cd sketch-injector
python3 tools/gen_library.py
python3 tools/split_lib.py
```
