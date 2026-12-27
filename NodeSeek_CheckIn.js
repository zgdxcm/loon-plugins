//2026.4.8

/*
@Name：NS论坛签到
@Author：怎么肥事
1️⃣使用方法：点击个人头像进入信息页面获取
[Loon 插件]
由 NodeSeek_CheckIn.lpx 引用本脚本：
- http-request 在打开个人头像信息页时捕获签到所需的请求头（含 Cookie）
- cron 每天 08:00 自动签到（插件参数 nsCron 可改）
- 存储 key 与原版相同（NS_NodeseekHeaders），已抓过的请求头可直接沿用
原 QX 版：https://raw.githubusercontent.com/ZenmoFeiShi/Qx/refs/heads/main/Nodeseek_NsCheckin.js
Loon 适配：存储、通知、HTTP 请求已换成 Loon 对应 API，请求超时放宽到 30 秒，
捕获时不再把含 Cookie 的请求头打印到日志，签到逻辑与原版一致。
*/

const NS_HEADER_KEY = "NS_NodeseekHeaders";
const isGetHeader = typeof $request !== "undefined";

const NEED_KEYS = [
  "Connection",
  "Accept-Encoding",
  "Priority",
  "Content-Type",
  "Origin",
  "refract-sign",
  "User-Agent",
  "refract-key",
  "Sec-Fetch-Mode",
  "Cookie",
  "Host",
  "Referer",
  "Accept-Language",
  "Accept",
];

function pickNeedHeaders(src = {}) {
  const dst = {};
  const get = (name) =>
    src[name] ??
    src[name.toLowerCase()] ??
    src[name.toUpperCase()];
  for (const k of NEED_KEYS) {
    const v = get(k);
    if (v !== undefined) dst[k] = v;
  }
  return dst;
}

if (isGetHeader) {
  const allHeaders = $request.headers || {};
  const picked = pickNeedHeaders(allHeaders);

  if (!picked || Object.keys(picked).length === 0) {
    console.log("[NS] picked headers empty:", JSON.stringify(allHeaders));
    $notification.post("NS Headers 获取失败", "", "未获取到指定请求头，请重新再试一次。");
    $done({});
  } else {
    const ok = $persistentStore.write(JSON.stringify(picked), NS_HEADER_KEY);
    console.log("[NS] saved picked headers, keys:", Object.keys(picked).join(","));
    if (ok) {
      $notification.post("NS Headers 获取成功", "", "指定请求头已持久化保存。");
    } else {
      $notification.post("NS Headers 保存失败", "", "写入持久化存储失败，请检查配置。");
    }
    $done({});
  }
} else {
  (async () => {
  // 🔹 读取已保存指定 headers，重放签到请求：https://www.nodeseek.com/api/attendance?random=true/false（插件开关控制，默认固定 5 鸡腿）
  const raw = $persistentStore.read(NS_HEADER_KEY);
  if (!raw) {
    $notification.post("NS签到结果", "无法签到", "本地没有已保存的请求头，请先抓包访问一次 个人页面。");
    $done();
    return;
  }

  let savedHeaders = {};
  try {
    savedHeaders = JSON.parse(raw) || {};
  } catch (e) {
    console.log("[NS] parse saved headers failed:", e);
    $notification.post("NS签到结果", "无法签到", "本地保存的请求头数据损坏，请重新访问一次个人页面。");
    $done();
    return;
  }

  const nsRandom = typeof $argument !== "undefined" && $argument && $argument.nsRandom === true;
  const url = `https://www.nodeseek.com/api/attendance?random=${nsRandom ? "true" : "false"}`;
  const method = `POST`;

  const headers = {
    Connection: savedHeaders["Connection"] || `keep-alive`,
    "Accept-Encoding":
      savedHeaders["Accept-Encoding"] || `gzip, deflate, br`,
    Priority: savedHeaders["Priority"] || `u=3, i`,
    "Content-Type":
      savedHeaders["Content-Type"] || `text/plain;charset=UTF-8`,
    Origin: savedHeaders["Origin"] || `https://www.nodeseek.com`,
    "refract-sign": savedHeaders["refract-sign"] || ``,
    "User-Agent":
      savedHeaders["User-Agent"] ||
      `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7.2 Mobile/15E148 Safari/604.1`,
    "refract-key": savedHeaders["refract-key"] || ``,
    "Sec-Fetch-Mode": savedHeaders["Sec-Fetch-Mode"] || `cors`,
    Cookie: savedHeaders["Cookie"] || ``,
    Host: savedHeaders["Host"] || `www.nodeseek.com`,
    Referer:
      savedHeaders["Referer"] ||
      `https://www.nodeseek.com/sw.js?v=0.3.33`,
    "Accept-Language":
      savedHeaders["Accept-Language"] || `zh-CN,zh-Hans;q=0.9`,
    Accept: savedHeaders["Accept"] || `*/*`,
  };

  const body = ``;

  const myRequest = {
    url: url,
    headers: headers,
    body: body,
    timeout: 30000,
  };

  new Promise((resolve, reject) => {
    $httpClient.post(myRequest, (error, response, data) => {
      if (error) reject({ error: String(error) });
      else resolve({ statusCode: response ? response.status : 0, body: data || "" });
    });
  }).then(
    (resp) => {
      const status = resp.statusCode;
      const body = resp.body || "";

      let msg = "";
      try {
        const obj = JSON.parse(body);
        msg = obj?.message ? String(obj.message) : "";
        console.log(`[NS签到] parsed message: ${msg || "(empty)"}`);
      } catch (e) {
        console.log(`[NS签到] JSON parse failed: ${e}`);
      }

      if (status === 403) {
        const content = `暂时被风控，稍后再试\n${
          msg ? `内容：${msg}` : `响应体：${body}`
        }`;
        console.log(`[NS签到] notify(403): ${content}`);
        $notification.post("NS签到结果", "403 风控", content);
      } else if (status === 500) {
        const content = msg || body || "服务器错误(500)，无返回内容";
        console.log(`[NS签到] notify(500): ${content}`);
        $notification.post("NS签到结果", "500 服务器错误", content);
      } else if (status >= 200 && status < 300) {
        const content = msg || "NS签到成功，但未返回 message";
        console.log(`[NS签到] notify(success): ${content}`);
        $notification.post("NS签到结果", "签到成功", content);
      } else {
        const content = msg || body || `请求失败，status=${status}`;
        console.log(`[NS签到] notify(other): ${content}`);
        $notification.post("NS签到结果", `请求异常 ${status}`, content);
      }

      $done();
    },
    (reason) => {
      const err = reason?.error ? String(reason.error) : String(reason || "");
      console.log(`[NS签到] request error: ${err}`);
      $notification.post("NS签到结果", "请求错误", err);
      $done();
    }
  );
  })();
}
