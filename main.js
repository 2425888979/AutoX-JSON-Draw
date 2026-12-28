/* 你画我猜 · 手机端自动画图 (AutoX.js v7 / Rhino)
 *
 * 用法：
 *   1. AutoX.js 里开启无障碍服务、悬浮窗权限
 *   2. 词库在脚本目录的 words/ 文件夹，一个词一个 .json，文件名即词语
 *   3. 打开游戏，点「标定」，依次点画布左上角、右下角
 *   4. 出词后点「输入词」输入词语（或「词表」选择），立即开始画
 *
 * 坐标全部按屏幕像素，不做缩放；换屏幕方向或分辨率后需重新标定。
 */

// ---------------------------------------------------------------- 常量
var APP_PKG = "org.autojs.autoxjs.v7";
var STORE_NAME = "sketch_injector_v1";
var SPEEDS = [320, 480, 720];
var SPEED_NAMES = ["慢", "中", "快"];
var COMMON = [
    "猫", "狗", "房子", "树", "太阳", "花", "鱼", "鸟", "苹果", "香蕉",
    "蛋糕", "雨伞", "杯子", "小汽车", "飞机", "星星", "月亮", "熊", "老虎",
    "大象", "冰淇淋", "彩虹", "雪人", "气球", "船", "篮球", "铅笔", "书",
    "手机", "手表", "帽子", "眼镜"
];
var DEFAULT_GROUPS = [
    "动物", "食物", "物品", "自然", "交通",
    "建筑", "人物", "服饰", "运动", "符号"
];

// ---------------------------------------------------------------- 全局状态
var store = storages.create(STORE_NAME);
var cfg = {
    rect: null,          // {left,top,right,bottom} 屏幕像素
    speed: 480,          // 笔速，像素/秒
    autoRead: false,     // 读屏取词
    stretch: false       // true 铺满矩形，false 保持比例居中
};
var lib = null;
var words = null;
var wordKeys = [];
var realCount = 0;
var lastWord = "";
var busy = false;
var stopFlag = false;
var paused = 0;
var calibrating = false;
var win = null;
var ball = null;
var autoLast = null;
var autoMiss = 0;
var lastVariantKey = "";
var lastVariant = 0;
var libSource = "";
var badFiles = 0;

// ---------------------------------------------------------------- 工具
importClass("android.view.MotionEvent");
importClass(android.graphics.drawable.GradientDrawable);

var density = context.getResources().getDisplayMetrics().density;
function dp(v) {
    return Math.round(v * density);
}

function logLine(s) {
    try { log("[sketch] " + s); } catch (e) {}
}

function toastMsg(s) {
    try { toast(s); } catch (e) {}
}

// ---------------------------------------------------------------- 词库
function findWordsDir() {
    var list = [];
    try {
        var cwd = files.cwd();
        if (cwd) list.push(files.join(cwd, "words"));
    } catch (e) {}
    list.push("/sdcard/脚本/sketch-injector/words");
    list.push("/sdcard/脚本/words");
    list.push("/sdcard/Download/DSH-Go/sketch-injector/words");
    list.push("/sdcard/Download/DSH-Go/words");
    for (var i = 0; i < list.length; i++) {
        try {
            if (files.isDir(list[i])) return list[i];
        } catch (e) {}
    }
    return null;
}

function countStrokesPoints(strokes) {
    var n = 0;
    for (var i = 0; i < strokes.length; i++) n += strokes[i].length;
    return n;
}

// 校验并整理笔画：点坐标必须是 0~1 的数字
function parseStrokes(strokes) {
    if (!strokes || typeof strokes.length !== "number") return null;
    var out = [];
    for (var i = 0; i < strokes.length; i++) {
        var s = strokes[i];
        if (!s || typeof s.length !== "number" || s.length < 2) continue;
        var pts = [];
        for (var j = 0; j < s.length; j++) {
            var p = s[j];
            if (!p || typeof p.length !== "number" || p.length < 2) continue;
            var x = Number(p[0]);
            var y = Number(p[1]);
            if (isNaN(x) || isNaN(y) || x < 0 || x > 1 || y < 0 || y > 1) continue;
            pts.push([x, y]);
        }
        if (pts.length >= 2) out.push(pts);
    }
    return out.length ? out : null;
}

function makeVariant(v) {
    if (!v || !v.strokes) return null;
    var st = parseStrokes(v.strokes);
    if (!st) return null;
    return { strokes: st, points: countStrokesPoints(st) };
}

// 单文件可以写成：
//   {"group":"动物","variants":[{"strokes":[...]}, ...]}
// 也兼容 {"strokes":[...]}、[变体...]、纯笔画数组、{"alias":"猫"}
function parseEntryData(data, wordName) {
    if (!data) return null;
    if (data.words && typeof data.words === "object") {
        if (Object.prototype.hasOwnProperty.call(data.words, wordName)) {
            data = data.words[wordName];
        } else {
            for (var wk in data.words) {
                if (Object.prototype.hasOwnProperty.call(data.words, wk)) {
                    data = data.words[wk];
                    break;
                }
            }
        }
    }
    if (!data) return null;
    if (data.alias) {
        return { alias: String(data.alias), group: String(data.group || "其他") };
    }
    var variants = [];
    if (data.variants && data.variants.length) {
        for (var i = 0; i < data.variants.length; i++) {
            var v = makeVariant(data.variants[i]);
            if (v) variants.push(v);
        }
    } else if (data.strokes) {
        var v1 = makeVariant(data);
        if (v1) variants.push(v1);
    } else if (Object.prototype.toString.call(data) === "[object Array]") {
        if (data.length && data[0] && data[0].strokes) {
            for (var j = 0; j < data.length; j++) {
                var v2 = makeVariant(data[j]);
                if (v2) variants.push(v2);
            }
        } else {
            var st = parseStrokes(data);
            if (st) variants.push({ strokes: st, points: countStrokesPoints(st) });
        }
    }
    if (!variants.length) return null;
    return { group: String(data.group || "其他"), variants: variants };
}

function buildGroups(w, keys) {
    var counts = {};
    for (var i = 0; i < keys.length; i++) {
        var e = w[keys[i]];
        if (!e || !e.variants) continue;
        var g = e.group || "其他";
        counts[g] = (counts[g] || 0) + 1;
    }
    var groups = [];
    for (var d = 0; d < DEFAULT_GROUPS.length; d++) {
        if (counts[DEFAULT_GROUPS[d]]) groups.push(DEFAULT_GROUPS[d]);
    }
    var extras = [];
    for (var k in counts) {
        if (!Object.prototype.hasOwnProperty.call(counts, k)) continue;
        if (groups.indexOf(k) < 0) extras.push(k);
    }
    extras.sort();
    return groups.concat(extras);
}

function loadLib() {
    // 只读 words/ 文件夹
    var dir = findWordsDir();
    if (!dir) return false;
    try {
        var names = files.listDir(dir);
        var w = {};
        var bad = 0;
        for (var i = 0; i < names.length; i++) {
            var name = names[i];
            if (!/\.json$/i.test(name)) continue;
            if (name.charAt(0) === "_" || name.charAt(0) === ".") continue;
            var path = files.join(dir, name);
            try {
                if (!files.isFile(path)) continue;
            } catch (e) { continue; }
            var word = name.replace(/\.json$/i, "").trim();
            if (!word) continue;
            try {
                var txt = String(files.read(path)).replace(/^\uFEFF/, "").trim();
                if (txt.indexOf("```") === 0) {
                    txt = txt.replace(/^```[a-zA-Z]*\s*/, "")
                             .replace(/```\s*$/, "");
                }
                var entry = parseEntryData(JSON.parse(txt), word);
                if (!entry) {
                    bad++;
                    logLine("跳过坏文件 " + name);
                } else {
                    w[word] = entry;
                }
            } catch (e) {
                bad++;
                logLine("文件错误 " + name + ": " + e);
            }
        }
        var keys = [];
        for (var k in w) {
            if (!Object.prototype.hasOwnProperty.call(w, k)) continue;
            var item = w[k];
            if (item && item.variants && item.variants.length) keys.push(k);
        }
        keys.sort(function (a, b) { return b.length - a.length; });
        lib = { version: 2, groups: buildGroups(w, keys), words: w };
        words = w;
        wordKeys = keys;
        realCount = keys.length;
        libSource = dir;
        badFiles = bad;
        autoLast = null;
        lastVariantKey = "";
        lastVariant = 0;
        logLine("词库目录 " + dir + " 共 " + realCount + " 词，坏文件 " + bad);
        return true;
    } catch (e) {
        logLine("读词库目录失败: " + e);
        return false;
    }
}

function loadCfg() {
    var r = store.get("rect", "");
    if (r) {
        try { cfg.rect = JSON.parse(r); } catch (e) { cfg.rect = null; }
    }
    var sp = store.get("speed", 480);
    cfg.speed = sp || 480;
    cfg.autoRead = !!store.get("autoRead", false);
    cfg.stretch = !!store.get("stretch", false);
}

function saveCfg() {
    try {
        store.put("rect", cfg.rect ? JSON.stringify(cfg.rect) : "");
        store.put("speed", cfg.speed);
        store.put("autoRead", cfg.autoRead);
        store.put("stretch", cfg.stretch);
    } catch (e) {}
}

function normText(s) {
    s = String(s).replace(/\s+/g, "");
    var prefixes = [
        "提示词：", "提示词:", "提示：", "提示:", "词语：", "词语:",
        "请画：", "请画", "你来画：", "你来画", "画：", "画:"
    ];
    for (var i = 0; i < prefixes.length; i++) {
        var p = prefixes[i];
        if (s.indexOf(p) === 0 && s.length > p.length) {
            s = s.substring(p.length);
            break;
        }
    }
    return s;
}

// 返回词库中真实存在的 key，找不到返回 null
function findKey(raw) {
    if (!raw) return null;
    var s = normText(raw);
    if (!s) return null;
    if (Object.prototype.hasOwnProperty.call(words, s)) return s;
    for (var i = 0; i < wordKeys.length; i++) {
        var k = wordKeys[i];
        if (k.length >= 2 && s.indexOf(k) >= 0) return k;
    }
    // 单字词只在手动输入时做子串兜底（自动读词走精确匹配）
    if (s.length <= 8) {
        for (var j = 0; j < wordKeys.length; j++) {
            var one = wordKeys[j];
            if (one.length === 1 && s.indexOf(one) >= 0) return one;
        }
    }
    return null;
}

function entryOf(key) {
    var e = words[key];
    if (e && e.alias) {
        e = words[e.alias];
    }
    return (e && e.variants && e.variants.length) ? e : null;
}

// ---------------------------------------------------------------- 画布标定
function calibrate() {
    var st = { first: null, rect: null, cancel: false };
    var ov = null;
    try {
        ov = floaty.rawWindow(
            <frame id="mask" bg="#99000000">
                <vertical gravity="center" padding="20">
                    <text id="tip" text="点画布左上角" textColor="#ffffff"
                          textSize="18sp" gravity="center" />
                    <text text="再点右下角，点下方取消" textColor="#e2e8f0"
                          textSize="14sp" gravity="center" layout_marginTop="8" />
                    <text id="cancel" text="取消" textColor="#fecaca"
                          textSize="16sp" gravity="center" padding="12" layout_marginTop="16" />
                </vertical>
            </frame>
        );
        ov.setCoverStatusBar(true);
        ov.setSize(-1, -1);
        ov.setPosition(0, 0);
        ov.setTouchable(true);
        ov.cancel.click(function () {
            st.cancel = true;
        });
        ov.mask.setOnTouchListener(function (v, ev) {
            if (ev.getAction() === MotionEvent.ACTION_DOWN) {
                var x = Math.round(ev.getRawX());
                var y = Math.round(ev.getRawY());
                if (!st.first) {
                    st.first = [x, y];
                    ui.run(function () {
                        ov.tip.setText("左上 " + x + "," + y + "  再点右下角");
                    });
                } else {
                    var l = Math.min(st.first[0], x);
                    var t = Math.min(st.first[1], y);
                    var r = Math.max(st.first[0], x);
                    var b = Math.max(st.first[1], y);
                    if (r - l < 120 || b - t < 120) {
                        st.first = null;
                        toastMsg("范围太小，请依次点左上角、右下角");
                        ui.run(function () {
                            ov.tip.setText("点画布左上角");
                        });
                    } else {
                        st.rect = { left: l, top: t, right: r, bottom: b };
                    }
                }
                return true;
            }
            return true;
        });
        while (!st.rect && !st.cancel) {
            sleep(30);
        }
    } catch (e) {
        logLine("标定异常: " + e);
    } finally {
        try { if (ov) ov.close(); } catch (e) {}
    }
    return st.rect;
}

// ---------------------------------------------------------------- 绘制
function strokePoints(stroke) {
    var r = cfg.rect;
    var W = r.right - r.left;
    var H = r.bottom - r.top;
    var pts = [];
    var lastX = -1e9;
    var lastY = -1e9;
    if (cfg.stretch) {
        for (var i = 0; i < stroke.length; i++) {
            var px = Math.round(r.left + stroke[i][0] * W);
            var py = Math.round(r.top + stroke[i][1] * H);
            if (px !== lastX || py !== lastY) {
                pts.push([px, py]);
                lastX = px;
                lastY = py;
            }
        }
    } else {
        var side = Math.min(W, H) * 0.94;
        var ox = r.left + (W - side) / 2;
        var oy = r.top + (H - side) / 2;
        for (var j = 0; j < stroke.length; j++) {
            var qx = Math.round(ox + stroke[j][0] * side);
            var qy = Math.round(oy + stroke[j][1] * side);
            if (qx !== lastX || qy !== lastY) {
                pts.push([qx, qy]);
                lastX = qx;
                lastY = qy;
            }
        }
    }
    return pts;
}

function strokeDuration(pts) {
    var len = 0;
    for (var i = 1; i < pts.length; i++) {
        var dx = pts[i][0] - pts[i - 1][0];
        var dy = pts[i][1] - pts[i - 1][1];
        len += Math.sqrt(dx * dx + dy * dy);
    }
    var d = len / cfg.speed * 1000;
    if (d < 90) d = 90;
    if (d > 1600) d = 1600;
    return Math.round(d);
}

function drawVariant(variant) {
    var strokes = variant.strokes;
    for (var i = 0; i < strokes.length; i++) {
        if (stopFlag) break;
        var pts = strokePoints(strokes[i]);
        if (pts.length < 2) continue;
        var dur = strokeDuration(pts);
        var args = [dur];
        for (var j = 0; j < pts.length; j++) {
            args.push(pts[j]);
        }
        var ok = false;
        try {
            ok = gesture.apply(null, args);
        } catch (e) {
            logLine("手势异常: " + e);
            toastMsg("手势异常：" + e);
            break;
        }
        if (ok === false) {
            toastMsg("手势被拒（检查无障碍服务）");
            break;
        }
        // 抬笔间隔，略随机更接近手绘
        sleep(85 + Math.floor(Math.random() * 40));
    }
}

function requestDraw(rawWord, fromAuto) {
    if (busy) {
        if (!fromAuto) toastMsg("正在绘制中");
        return false;
    }
    var key = findKey(rawWord);
    if (!key) {
        if (!fromAuto) {
            toastMsg("词库没有「" + rawWord + "」，可用「词表」挑选");
        }
        return false;
    }
    var entry = entryOf(key);
    if (!entry) return false;
    if (!cfg.rect) {
        if (!fromAuto) toastMsg("先点「标定」，在游戏画布上点左上、右下两角");
        return false;
    }
    busy = true;
    stopFlag = false;
    lastWord = key;
    var vi = 0;
    if (lastVariantKey === key) {
        vi = (lastVariant + 1) % entry.variants.length;
    }
    lastVariantKey = key;
    lastVariant = vi;
    setStatus("绘制：" + key);
    threads.start(function () {
        try {
            setTouchable(false);
            sleep(60);
            if (fromAuto) toastMsg("读到：" + key);
            drawVariant(entry.variants[vi]);
        } catch (e) {
            logLine("绘制异常: " + e);
            toastMsg("绘制异常：" + e);
        } finally {
            setTouchable(true);
            busy = false;
            stopFlag = false;
            setStatus(cfg.rect ? "就绪" : "就绪 · 未标定");
        }
    });
    return true;
}

// ---------------------------------------------------------------- 读屏取词
function scanScreenWord() {
    try {
        if (!auto.service) return null;
        var pkg = currentPackage();
        if (!pkg || pkg === APP_PKG || pkg === "com.android.systemui" ||
                pkg.indexOf("autojs") >= 0 || pkg.indexOf("autox") >= 0) {
            return null;
        }
        var root = auto.service.getRootInActiveWindow();
        if (!root) return null;
        var stack = [root];
        var visited = 0;
        while (stack.length > 0 && visited < 400) {
            visited++;
            var node = stack.pop();
            if (!node) continue;
            var txt = node.getText ? node.getText() : null;
            if (txt) {
                var s = String(txt).trim();
                if (s && s.length <= 8 &&
                        Object.prototype.hasOwnProperty.call(words, s)) {
                    return s;
                }
            }
            var n = node.getChildCount ? node.getChildCount() : 0;
            for (var i = 0; i < n; i++) {
                var child = node.getChild(i);
                if (child) stack.push(child);
            }
        }
    } catch (e) {
        // 读屏失败就安静跳过
    }
    return null;
}

function startAutoLoop() {
    threads.start(function () {
        while (true) {
            sleep(500);
            if (!cfg.autoRead || paused > 0 || calibrating || busy) {
                continue;
            }
            var w = scanScreenWord();
            if (w) {
                autoMiss = 0;
                if (w !== autoLast) {
                    autoLast = w;
                    requestDraw(w, true);
                }
            } else {
                autoMiss++;
                if (autoMiss > 4) autoLast = null;
            }
        }
    });
}

// ---------------------------------------------------------------- 悬浮窗
function setStatus(s) {
    if (!win) return;
    try {
        ui.run(function () {
            try { win.status.setText(s); } catch (e) {}
        });
    } catch (e) {}
}

function setTouchable(b) {
    try {
        if (win) ui.run(function () {
            try { win.setTouchable(b); } catch (e) {}
        });
    } catch (e) {}
    try {
        if (ball) ui.run(function () {
            try { ball.setTouchable(b); } catch (e) {}
        });
    } catch (e) {}
}

function closeBall() {
    try { if (ball) ball.close(); } catch (e) {}
    ball = null;
}

function closePanel() {
    try { if (win) win.close(); } catch (e) {}
    win = null;
    try {
        ui.run(function () {
            try { if (ball) ball.ballText.setText("画"); } catch (e) {}
        });
    } catch (e) {}
}

function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
}

// 悬浮球：点一下展开面板，拖动可移动
function createBall() {
    closeBall();
    ball = floaty.rawWindow(
        <frame id="ballBg" w="56dp" h="56dp" gravity="center">
            <text id="ballText" text="画" textColor="#FFFFFF"
                  textSize="18sp" gravity="center" />
        </frame>
    );
    ball.setSize(dp(56), dp(56));
    try {
        var d = new GradientDrawable();
        d.setShape(GradientDrawable.OVAL);
        d.setColor(colors.parseColor("#2563EB"));
        d.setStroke(dp(2), colors.parseColor("#E2E8F0"));
        ball.ballBg.setBackground(d);
    } catch (e) {
        logLine("悬浮球背景失败: " + e);
    }
    var size = dp(56);
    var bx = store.get("ballX", -1);
    var by = store.get("ballY", -1);
    if (bx === null || bx < 0) bx = device.width - size - dp(8);
    if (by === null || by < 0) by = Math.round(device.height * 0.4);
    bx = clamp(Math.round(bx), 0, Math.max(0, device.width - size));
    by = clamp(Math.round(by), 0, Math.max(0, device.height - size));
    ball.setPosition(bx, by);

    var drag = { x: 0, y: 0, wx: 0, wy: 0, moved: false };
    ball.ballBg.setOnTouchListener(function (v, ev) {
        var a = ev.getAction();
        if (a === MotionEvent.ACTION_DOWN) {
            drag.x = ev.getRawX();
            drag.y = ev.getRawY();
            drag.wx = ball.getX();
            drag.wy = ball.getY();
            drag.moved = false;
            return true;
        } else if (a === MotionEvent.ACTION_MOVE) {
            var nx = drag.wx + (ev.getRawX() - drag.x);
            var ny = drag.wy + (ev.getRawY() - drag.y);
            ball.setPosition(Math.round(nx), Math.round(ny));
            if (Math.abs(nx - drag.wx) > dp(6) || Math.abs(ny - drag.wy) > dp(6)) {
                drag.moved = true;
            }
            return true;
        } else if (a === MotionEvent.ACTION_UP) {
            if (drag.moved) {
                var fx = clamp(Math.round(ball.getX()), 0, Math.max(0, device.width - size));
                var fy = clamp(Math.round(ball.getY()), 0, Math.max(0, device.height - size));
                ball.setPosition(fx, fy);
                store.put("ballX", fx);
                store.put("ballY", fy);
                if (win) threads.start(function () { closePanel(); });
            } else {
                threads.start(function () {
                    try {
                        if (win) {
                            closePanel();
                        } else {
                            createPanel();
                        }
                    } catch (e) {
                        logLine("展开面板失败: " + e);
                    }
                });
            }
            return true;
        }
        return true;
    });
}

function updateButtons() {
    if (!win) return;
    ui.run(function () {
        try {
            win.btnAuto.setText("自动:" + (cfg.autoRead ? "开" : "关"));
            var si = 1;
            for (var i = 0; i < SPEEDS.length; i++) {
                if (SPEEDS[i] === cfg.speed) si = i;
            }
            win.btnSpeed.setText("速度:" + SPEED_NAMES[si]);
            win.status.setText("就绪" + (cfg.rect ? " · 已标定" : " · 未标定"));
        } catch (e) {}
    });
}

function openInputDialog() {
    paused++;
    try {
        var s = dialogs.rawInput("输入提示词", lastWord || "");
        if (s === null) return;
        s = String(s).trim();
        if (!s) return;
        if (!findKey(s)) {
            dialogs.alert("词库没有「" + s + "」",
                "可用「词表」选择已有词。词库共 " + realCount + " 词。");
            return;
        }
        requestDraw(s, false);
    } finally {
        paused--;
    }
}

function openWordPicker() {
    paused++;
    try {
        if (!lib || realCount === 0) {
            toastMsg("词库为空：把词条 .json 放进 words/ 后重载");
            return;
        }
        var groups = lib.groups || [];
        var counts = {};
        for (var i = 0; i < wordKeys.length; i++) {
            var e = words[wordKeys[i]];
            if (!e || !e.variants) continue;
            counts[e.group] = (counts[e.group] || 0) + 1;
        }
        var labels = ["常用"];
        for (var g = 0; g < groups.length; g++) {
            labels.push(groups[g] + (counts[groups[g]] ? "(" + counts[groups[g]] + ")" : ""));
        }
        var gi = dialogs.select("选择分类", labels);
        if (gi < 0) return;
        var list = [];
        if (gi === 0) {
            for (var c = 0; c < COMMON.length; c++) {
                if (Object.prototype.hasOwnProperty.call(words, COMMON[c])) {
                    list.push(COMMON[c]);
                }
            }
        } else {
            var grp = groups[gi - 1];
            for (var k = 0; k < wordKeys.length; k++) {
                var w = words[wordKeys[k]];
                if (w && w.variants && w.group === grp) list.push(wordKeys[k]);
            }
        }
        if (!list.length) return;
        var wi = dialogs.select("选择词语", list);
        if (wi < 0) return;
        requestDraw(list[wi], false);
    } finally {
        paused--;
    }
}

function openSettings() {
    paused++;
    try {
        var items = [
            "拉伸铺满：" + (cfg.stretch ? "开" : "关"),
            "清除画布标定",
            "重新载入词库",
            "词库信息"
        ];
        var i = dialogs.select("设置", items);
        if (i === 0) {
            cfg.stretch = !cfg.stretch;
            saveCfg();
            toastMsg("拉伸铺满：" + (cfg.stretch ? "开" : "关"));
        } else if (i === 1) {
            cfg.rect = null;
            saveCfg();
            toastMsg("标定已清除");
            updateButtons();
        } else if (i === 2) {
            if (busy) {
                toastMsg("正在绘制中");
                return;
            }
            var ok = loadLib();
            updateButtons();
            if (ok) {
                toastMsg("词库已重载：" + realCount + " 词" +
                    (badFiles ? "，跳过 " + badFiles + " 个" : ""));
            } else {
                toastMsg("词库加载失败");
            }
        } else if (i === 3) {
            dialogs.alert("词库信息",
                "目录：" + (libSource || "未找到") +
                "\n词语：" + realCount +
                "\n跳过：" + badFiles + " 个文件（格式或坐标不符）");
        }
    } finally {
        paused--;
    }
}

function createPanel() {
    closePanel();
    win = floaty.rawWindow(
        <vertical bg="#F4F6FA" padding="4">
            <horizontal>
                <button id="btnInput" text="输入词" textSize="11sp"
                        w="68dp" h="34dp" padding="0" />
                <button id="btnWords" text="词表" textSize="11sp"
                        w="68dp" h="34dp" padding="0" />
            </horizontal>
            <horizontal>
                <button id="btnCal" text="标定" textSize="11sp"
                        w="68dp" h="34dp" padding="0" />
                <button id="btnAuto" text="自动:关" textSize="11sp"
                        w="68dp" h="34dp" padding="0" />
            </horizontal>
            <horizontal>
                <button id="btnSpeed" text="速度:中" textSize="11sp"
                        w="68dp" h="34dp" padding="0" />
                <button id="btnRedraw" text="重画" textSize="11sp"
                        w="68dp" h="34dp" padding="0" />
            </horizontal>
            <horizontal>
                <button id="btnCfg" text="设置" textSize="11sp"
                        w="68dp" h="34dp" padding="0" />
                <button id="btnExit" text="退出" textSize="11sp"
                        w="68dp" h="34dp" padding="0" />
            </horizontal>
            <text id="status" text="就绪" textColor="#475569"
                  textSize="10sp" padding="1" w="136dp" />
        </vertical>
    );
    var pw = dp(144);
    var ph = dp(160);
    win.setSize(pw, -2);
    // 贴着悬浮球展开，并收在屏幕内
    var bs = dp(56);
    var bx = store.get("ballX", -1);
    var by = store.get("ballY", -1);
    if (ball) {
        try { bx = ball.getX(); by = ball.getY(); } catch (e) {}
    }
    if (bx === null || bx < 0) bx = device.width - bs - dp(8);
    if (by === null || by < 0) by = Math.round(device.height * 0.4);
    var gap = dp(6);
    var sx, sy;
    if (device.width - (bx + bs) >= pw + gap) {
        sx = bx + bs + gap;
        sy = by + bs / 2 - ph / 2;
    } else if (bx >= pw + gap) {
        sx = bx - pw - gap;
        sy = by + bs / 2 - ph / 2;
    } else {
        sx = bx + bs / 2 - pw / 2;
        sy = device.height - (by + bs) >= ph + gap
            ? by + bs + gap
            : by - ph - gap;
    }
    sx = clamp(Math.round(sx), dp(4), Math.max(dp(4), device.width - pw - dp(4)));
    sy = clamp(Math.round(sy), dp(4), Math.max(dp(4), device.height - ph - dp(4)));
    win.setPosition(sx, sy);
    try {
        ui.run(function () {
            try { if (ball) ball.ballText.setText("收"); } catch (e) {}
        });
    } catch (e) {}

    win.btnInput.click(function () {
        threads.start(openInputDialog);
    });
    win.btnWords.click(function () {
        threads.start(openWordPicker);
    });
    win.btnCfg.click(function () {
        threads.start(openSettings);
    });
    win.btnExit.click(function () {
        threads.start(function () {
            try { if (win) win.close(); } catch (e) {}
            try { if (ball) ball.close(); } catch (e) {}
            exit();
        });
    });
    win.btnRedraw.click(function () {
        if (busy) {
            toastMsg("正在绘制中");
            return;
        }
        if (!lastWord) {
            toastMsg("还没有画过");
            return;
        }
        requestDraw(lastWord, false);
    });
    win.btnAuto.click(function () {
        cfg.autoRead = !cfg.autoRead;
        saveCfg();
        updateButtons();
        toastMsg(cfg.autoRead
            ? "自动读词已开：屏幕上出现词库里的词就画"
            : "自动读词已关");
    });
    win.btnSpeed.click(function () {
        threads.start(function () {
            var i = dialogs.select("绘制速度", SPEED_NAMES);
            if (i < 0) return;
            cfg.speed = SPEEDS[i];
            saveCfg();
            updateButtons();
            toastMsg("速度：" + SPEED_NAMES[i]);
        });
    });
    win.btnCal.click(function () {
        if (busy) {
            toastMsg("正在绘制中");
            return;
        }
        calibrating = true;
        threads.start(function () {
            try {
                closePanel();
                closeBall();
                var r = calibrate();
                if (r) {
                    cfg.rect = r;
                    saveCfg();
                    toastMsg("画布已保存");
                } else {
                    toastMsg("已取消标定");
                }
            } catch (e) {
                logLine("标定失败: " + e);
                toastMsg("标定失败：" + e);
            } finally {
                calibrating = false;
                createBall();
            }
        });
    });
    updateButtons();
}

// ---------------------------------------------------------------- 主体
function main() {
    loadCfg();
    if (!loadLib()) {
        toastMsg("未找到 words/ 目录：放好 *.json 后重试");
        logLine("未找到 words 目录");
        return;
    }
    if (realCount === 0) {
        toastMsg("词库为空：放好 .json 后用 设置→重新载入词库");
    }
    if (!auto.service) {
        toastMsg("请开启 AutoX 无障碍服务");
        auto.waitFor();
        sleep(300);
    }
    if (!floaty.checkPermission()) {
        toastMsg("请授予 AutoX 悬浮窗权限");
        floaty.requestPermission();
        var waited = 0;
        while (!floaty.checkPermission() && waited < 60000) {
            sleep(200);
            waited += 200;
        }
        if (!floaty.checkPermission()) {
            toastMsg("未授予悬浮窗权限，退出");
            return;
        }
    }

    events.on("exit", function () {
        try { if (win) win.close(); } catch (e) {}
        try { if (ball) ball.close(); } catch (e) {}
        try { floaty.closeAll(); } catch (e) {}
    });
    try {
        events.observeKey();
        events.onKeyDown("volume_down", function () {
            if (busy) {
                stopFlag = true;
                toastMsg("停止");
            }
        });
    } catch (e) {
        logLine("按键监听失败: " + e);
    }

    createBall();
    startAutoLoop();
    setInterval(function () {}, 1000); // 保持脚本运行
    toastMsg(realCount === 0
        ? "自动画图已就绪（词库为空）"
        : "自动画图已就绪（" + realCount + " 词）");
    while (true) {
        sleep(1000);
    }
}

main();
