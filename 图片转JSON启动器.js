/*
 * 图片转 JSON · 本地启动器（AutoX）
 *
 * 作用：在本机 127.0.0.1 起一个只供本机访问的小 HTTP 服务，
 * 把 img2json.html 以 http:// 方式打开。Via 只有在 http(s) 页面
 * 才会按输入的名字保存下载文件；直接打开本地 HTML 会变成随机名。
 *
 * 用法：在 AutoX 里运行本脚本，它会自动打开 Via。
 * 停用：在 AutoX 里停止本脚本即可，服务随之关闭。
 */
var HTML_CANDIDATES = [
  "/sdcard/脚本/img2json.html",
  "/sdcard/A我的/你画我猜/img2json.html",
  "/sdcard/A我的/你画我猜/tools/img2json.html",
  "/sdcard/ADSH/你画我猜/img2json.html"
];
var PORT_START = 18765;

var htmlPath = null;
for (var i = 0; i < HTML_CANDIDATES.length; i++) {
  if (files.exists(HTML_CANDIDATES[i])) {
    htmlPath = HTML_CANDIDATES[i];
    break;
  }
}
if (!htmlPath) {
  toast("找不到 img2json.html");
  exit();
}

function send(socket, status, text, type) {
  try {
    var body = new java.lang.String(text || "").getBytes("UTF-8");
    var head = "HTTP/1.1 " + status + "\r\n"
      + "Content-Type: " + (type || "text/plain; charset=utf-8") + "\r\n"
      + "Content-Length: " + body.length + "\r\n"
      + "Cache-Control: no-store\r\n"
      + "Connection: close\r\n\r\n";
    var out = socket.getOutputStream();
    out.write(new java.lang.String(head).getBytes("UTF-8"));
    out.write(body);
    out.flush();
  } catch (e) {}
}

function handleClient(socket) {
  try {
    socket.setSoTimeout(5000);
    var input = new java.io.BufferedReader(new java.io.InputStreamReader(socket.getInputStream()));
    var requestLine = input.readLine();
    if (!requestLine) return;
    var parts = String(requestLine).split(" ");
    var method = parts[0] || "GET";
    var rawPath = parts[1] || "/";
    while (true) {
      var line = input.readLine();
      if (!line || String(line).length === 0) break;
    }
    var path = rawPath.split("?")[0];
    if (method !== "GET" && method !== "HEAD") {
      send(socket, "405 Method Not Allowed", "Method Not Allowed");
      return;
    }
    if (path === "/favicon.ico") {
      send(socket, "204 No Content", "");
      return;
    }
    if (path !== "/" && path !== "/img2json.html") {
      send(socket, "404 Not Found", "Not Found");
      return;
    }
    var html = files.read(htmlPath);
    var bytes = new java.lang.String(html).getBytes("UTF-8");
    var head = "HTTP/1.1 200 OK\r\n"
      + "Content-Type: text/html; charset=utf-8\r\n"
      + "Content-Length: " + bytes.length + "\r\n"
      + "Cache-Control: no-store\r\n"
      + "Connection: close\r\n\r\n";
    var out = socket.getOutputStream();
    out.write(new java.lang.String(head).getBytes("UTF-8"));
    if (method !== "HEAD") out.write(bytes);
    out.flush();
  } catch (e) {
    // 单次请求失败不影响后续使用
  }
}

var server = null;
var port = 0;
for (var p = PORT_START; p < PORT_START + 20; p++) {
  try {
    server = new java.net.ServerSocket(p, 30, java.net.InetAddress.getByName("127.0.0.1"));
    port = p;
    break;
  } catch (e) {}
}
if (!server) {
  toast("本地服务启动失败：端口被占用");
  exit();
}

threads.start(function () {
  while (true) {
    var socket = null;
    try {
      socket = server.accept();
      handleClient(socket);
    } catch (e) {
    } finally {
      if (socket) {
        try { socket.close(); } catch (e) {}
      }
    }
  }
});

var url = "http://127.0.0.1:" + port + "/img2json.html";
sleep(300);
try {
  app.startActivity({
    action: "android.intent.action.VIEW",
    data: url,
    packageName: "mark.via"
  });
} catch (e) {
  try {
    app.startActivity({
      action: "android.intent.action.VIEW",
      data: url
    });
  } catch (e2) {
    toast("请手动打开：" + url);
  }
}
toast("转图服务已启动；在 AutoX 里停止本脚本即可关闭\n" + url);
while (true) sleep(60000);
