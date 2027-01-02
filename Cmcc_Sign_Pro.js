// Cmcc_Sign_Pro.js — 中国移动 App 每日签到 + AI豆任务 + 周三充值日拼图（Loon 版）
// 由 FFFF 同步的 Surge 单文件版（中国移动签到-d73ae58f.js，2027-01-02）适配 Loon：
//   - 响应头按 Loon 对象格式解析 Set-Cookie（兼容 Surge 数组格式）
//   - $httpClient 超时单位秒改毫秒；去掉 Surge 专属 full-header-mode
//   - 自动兑换话费券 / 秒杀 / 周六抽奖改为插件开关，默认关（会动账号权益，验证后再开）
// 入口与 MitM 见 Cmcc_Sign_Pro.lpx；存储键与 Surge 版一致：cmcc_cred 等。
// ============================================================
// 【功能说明】
//   1. http-request 入口：抓取登录凭证（appTokenLogin 请求体含 token），并做诊断通知节流。
//   2. cron/generic 入口：每日签到 + 领取累计/连签奖励；签到页 AI豆任务（mark/task 体系）；
//      周三执行「周三充值日」拼图抽奖（hlwyxhdhub/api/wedrecharge）。
//
// 【安装】导入 Cmcc_Sign_Pro.lpx 插件即可，入口与 MitM 已在插件内。
//
// 【使用说明】
//   - 首次使用：打开中国移动 App「签到领流量」页面一次，模块会自动抓取凭证。
//   - 抓到凭证后，可将 http-request pattern 收窄为 appTokenLogin 以节省流量。
//   - 存储键：cmcc_cred（凭证）、cmcc_jwt（jwt 缓存）、cmcc_diag_at（诊断节流）。
//
// 【免责声明】本脚本仅供学习交流，请勿用于商业用途，使用后果自负。
// ============================================================

var BASE = 'https://wx.10086.cn';
var AUTO_EXCHANGE = (typeof $argument !== 'undefined' && $argument && typeof $argument === 'object' && $argument.autoExchange === true);
var ACTIVITY_ID = '1021122301';
var CHANNEL_ID = 'P00000109876';
var WED_ACT_URL = BASE + '/hlwyxhdhub/act-wedrecharge/1024101716?pageId=1849008675699650560&channelId=P00000093619';
var UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) ' +
  'AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.5.2/CMCCIT';

// 拼图档位与领取映射（来自 cmcc_wed.py）
var TIER_NAMES = { 1: '95折话费券', 2: '9折话费券', 3: '8折话费券' };
var PUZZLE_RECEIVE = { 1: 'r6', 2: 'r5', 3: 'r4' };
var RECEIVE_LABELS = { r6: '95折话费券', r5: '9折话费券', r4: '8折话费券' };

function todayStr() {
  var d = new Date();
  function p(n) { return (n < 10 ? '0' : '') + n; }
  return '' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate());
}
function isWednesday() { return new Date().getDay() === 3; }
function randInt(a, b) { return Math.floor(Math.random() * (b - a + 1)) + a; }
function randFloat(a, b) { return a + Math.random() * (b - a); }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function tryJson(s) { try { return JSON.parse(s); } catch (e) { return null; } }
function log(msg) { console.log('[中国移动签到] ' + msg); }

// ========================= 抓凭证入口（http-request） =========================
function captureEntry() {
  if (/139\.com|feixin\.10086\.cn/.test($request.url || '')) { ydCaptureEntry(); $done({}); return; }
  try {
    var url = ($request && $request.url) || '';
    // AI豆苗凭证：移动爱购大网 cookie（SessionServer-unity）
    if (url.indexOf('client.app.coc.10086.cn') >= 0) {
      // 自动登录模板：App 冷启动 autoLogin 请求，解密保存，CK 失效时重放刷新
      if (/\/biz-orange\/LN\/.+\/autoLogin/i.test(url) && $request.body) {
        try {
          var plain = aesDecStr($request.body, CMCC_REQ_KEY, CMCC_REQ_IV);
          var tplObj = plain ? tryJson(plain) : null;
          if (tplObj && tplObj.xk) {
            var hadTpl = !!$persistentStore.read('cmcc_autologin_tpl');
            $persistentStore.write(JSON.stringify({
              tpl: plain, xk: String(tplObj.xk), url: url,
              ua: ($request.headers || {})['User-Agent'] || ($request.headers || {})['user-agent'] || '',
              tel: tplObj.tel ? String(tplObj.tel) : '',
              prov: tplObj.prov ? String(tplObj.prov) : '',
              city: tplObj.city ? String(tplObj.city) : '',
              cv: tplObj.cv ? String(tplObj.cv) : '',
              saved_at: Date.now()
            }), 'cmcc_autologin_tpl');
            console.log('[自动登录模板] 已保存，CK 失效可自动刷新');
            if (!hadTpl) $notification.post('中国移动签到', '自动登录模板已保存', '之后 CK 失效脚本自动刷新，无需再打开 App');
          }
        } catch (e2) { console.log('[自动登录模板] 捕获失败：' + e2); }
      }
      var headers = $request.headers || {};
      var cookie = headers['Cookie'] || headers['cookie'] || '';
      if (cookie && cookie.indexOf('SessionServer-unity') >= 0) {
        var oldC = $persistentStore.read('cmcc_coc3') || '';
        if (oldC !== cookie) {
          $persistentStore.write(cookie, 'cmcc_coc3');
          console.log('[AI豆苗凭证抓取] 已更新爱购凭证');
          // 平时静默更新；首次抓到必须通知（现签方案下抓取仅作兜底）
          if (!oldC) {
            $notification.post('中国移动签到', 'AI豆苗凭证已保存', '之后每天自动做豆苗任务领阳光值');
          }
        }
      }
      $done({});
      return;
    }
    var payload = null;
    try { payload = JSON.parse($request.body || ''); } catch (e) { payload = null; }
    if (payload && payload.token) {
      var old = null;
      try { old = JSON.parse($persistentStore.read('cmcc_cred') || 'null'); } catch (e) { old = null; }
      var cred = {
        token: String(payload.token),
        provinceCode: String(payload.provinceCode || ''),
        cityCode: String(payload.cityCode || ''),
        userCheckId: String(payload.userCheckId || ''),
        saved_at: Date.now()
      };
      $persistentStore.write(JSON.stringify(cred), 'cmcc_cred');
      console.log('[中国移动凭证抓取] 已保存凭证，省份 ' + cred.provinceCode + ' 城市 ' + cred.cityCode);
      if (!old || old.token !== cred.token) {
        $notification.post('中国移动签到', '凭证已保存', '之后每天 11:01 自动签到，无需再打开 App');
      }
    } else {
      var last = Number($persistentStore.read('cmcc_diag_at') || 0);
      if (Date.now() - last > 60000) {
        $persistentStore.write(String(Date.now()), 'cmcc_diag_at');
        console.log('[中国移动凭证抓取] 抓到无 token 请求：' + ($request.method || '') + ' ' + url.split('?')[0]);
        var path = url.replace(/^https:\/\/wx\.10086\.cn/, '').split('?')[0];
        $notification.post('中国移动签到诊断', '抓到 wx 请求但无 token',
          ($request.method || '') + ' ' + path);
      }
    }
  } catch (e) {
    console.log('[中国移动凭证抓取] 出错：' + e);
  }
  $done({});
}

// ========================= 通用 HTTP 封装（自动 cookie jar） =========================
// 每个会话对象持有独立的 cookie jar，避免签到会话与周三活动会话互相污染。
function createSession() {
  var jar = {};
  function absorbCookies(headers) {
    // Surge full-header-mode: [{field,value}]；Loon: 对象，set-cookie 为字符串或数组
    var list = [];
    if (Array.isArray(headers)) {
      headers.forEach(function (h) {
        if (h && String(h.field).toLowerCase() === 'set-cookie') list.push(String(h.value || ''));
      });
    } else if (headers && typeof headers === 'object') {
      Object.keys(headers).forEach(function (k) {
        if (k.toLowerCase() !== 'set-cookie') return;
        var v = headers[k];
        if (Array.isArray(v)) v.forEach(function (x) { list.push(String(x || '')); });
        else String(v || '').split(/,(?=\s*[A-Za-z][A-Za-z0-9_\-]*=)/).forEach(function (x) { list.push(x); });
      });
    }
    list.forEach(function (raw) {
      var first = String(raw || '').split(';')[0].trim();
      var eq = first.indexOf('=');
      if (eq > 0) jar[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
    });
  }
  function cookieHeader() {
    return Object.keys(jar).map(function (k) { return k + '=' + jar[k]; }).join('; ');
  }
  function request(method, options) {
    return new Promise(function (resolve, reject) {
      options.url = options.url;
      options.timeout = (options.timeout || 15) * 1000;
      options['auto-cookie'] = false;
      options.headers = options.headers || {};
      if (!options.headers['user-agent']) options.headers['user-agent'] = UA;
      if (!options.headers['accept-language']) options.headers['accept-language'] = 'zh-CN,zh-Hans;q=0.9';
      var c = cookieHeader();
      if (c && !options.headers['cookie']) options.headers['cookie'] = c;
      $httpClient[method](options, function (error, response, data) {
        if (error) return reject(new Error(String(error)));
        absorbCookies(response && response.headers);
        resolve({ status: response && response.status, data: data, headers: response && response.headers });
      });
    });
  }
  return {
    request: request,
    get: function (opts) { return request('get', opts); },
    post: function (opts) { return request('post', opts); },
    cookieHeader: cookieHeader,
    hasSessionToken: function () {
      return Object.keys(jar).some(function (k) { return /SESSION_TOKEN$/.test(k); });
    },
    clear: function () { jar = {}; }
  };
}


// ========================= 自动登录刷新 CK（autoLogin 模板重放） =========================
// 机制：捕获 App 冷启动 autoLogin 请求模板（AES 加密体），CK 失效时重新签名重放，
// 铸造新 appToken。带风控保护：两次刷新间隔 >=10 分钟，风控码触发静默期。
var CMCC_REQ_KEY = 'tVkdaRWRY0ZkV1Vr';
var CMCC_REQ_IV = 'VjFSQ1ZtVkQxRTlQ';
var CMCC_RESP_KEY = 'RYV0hCV1lV25KYVJ';
var CMCC_TOK_KEY = 'bAIgvwAuA4tbDr9d';
var CMCC_TOK_IV = '9791027341711819';
var CMCC_SALT = 'Leadeon/SecurityOrganization';

// 纯 JS AES-128-CBC（PKCS7），Surge JSC 无 WebCrypto 时的兜底实现
var AES_SBOX = [], AES_INV = [], AES_RCON = [1,2,4,8,16,32,64,128,27,54];
(function () {
  var p = 1, q = 1;
  do {
    p = p ^ ((p << 1) & 255) ^ (p & 128 ? 27 : 0);
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255;
    if (q & 128) q ^= 9; q &= 255;
    var x = q, s = q;
    for (var i = 0; i < 4; i++) { x = ((x << 1) | (x >> 7)) & 255; s ^= x; }
    s ^= 99;
    AES_SBOX[p] = s; AES_INV[s] = p;
  } while (p !== 1);
  AES_SBOX[0] = 99; AES_INV[99] = 0;
})();
function aesKeyExpand(key) {
  var w = key.slice();
  for (var i = 16; i < 176; i += 4) {
    var t = w.slice(i - 4, i);
    if (i % 16 === 0) {
      t = [AES_SBOX[t[1]] ^ AES_RCON[i / 16 - 1], AES_SBOX[t[2]], AES_SBOX[t[3]], AES_SBOX[t[0]]];
    }
    for (var j = 0; j < 4; j++) w.push(w[i - 16 + j] ^ t[j]);
  }
  return w;
}
function aesBlock(block, w, decrypt) {
  var s = block.slice();
  function addRound(r) { for (var i = 0; i < 16; i++) s[i] ^= w[r * 16 + i]; }
  function sub(inv) { for (var i = 0; i < 16; i++) s[i] = inv ? AES_INV[s[i]] : AES_SBOX[s[i]]; }
  function shift(inv) {
    var t = s.slice();
    for (var r = 0; r < 4; r++) for (var c = 0; c < 4; c++) {
      var src = inv ? (c - r + 4) % 4 : (c + r) % 4;
      s[c * 4 + r] = t[src * 4 + r];
    }
  }
  function xtime(x) { return ((x << 1) ^ (x & 128 ? 27 : 0)) & 255; }
  function mul(a, b) { var r = 0; while (b) { if (b & 1) r ^= a; a = xtime(a); b >>= 1; } return r; }
  function mix(inv) {
    for (var c = 0; c < 4; c++) {
      var a = s.slice(c * 4, c * 4 + 4);
      if (!inv) {
        s[c*4]   = mul(a[0],2) ^ mul(a[1],3) ^ a[2] ^ a[3];
        s[c*4+1] = a[0] ^ mul(a[1],2) ^ mul(a[2],3) ^ a[3];
        s[c*4+2] = a[0] ^ a[1] ^ mul(a[2],2) ^ mul(a[3],3);
        s[c*4+3] = mul(a[0],3) ^ a[1] ^ a[2] ^ mul(a[3],2);
      } else {
        s[c*4]   = mul(a[0],14) ^ mul(a[1],11) ^ mul(a[2],13) ^ mul(a[3],9);
        s[c*4+1] = mul(a[0],9) ^ mul(a[1],14) ^ mul(a[2],11) ^ mul(a[3],13);
        s[c*4+2] = mul(a[0],13) ^ mul(a[1],9) ^ mul(a[2],14) ^ mul(a[3],11);
        s[c*4+3] = mul(a[0],11) ^ mul(a[1],13) ^ mul(a[2],9) ^ mul(a[3],14);
      }
    }
  }
  if (!decrypt) {
    addRound(0);
    for (var r = 1; r < 10; r++) { sub(false); shift(false); mix(false); addRound(r); }
    sub(false); shift(false); addRound(10);
  } else {
    addRound(10);
    for (var r2 = 9; r2 >= 1; r2--) { shift(true); sub(true); addRound(r2); mix(true); }
    shift(true); sub(true); addRound(0);
  }
  return s;
}
function utf8Bytes(str) {
  var out = [], enc = unescape(encodeURIComponent(str));
  for (var i = 0; i < enc.length; i++) out.push(enc.charCodeAt(i));
  return out;
}
function bytesUtf8(bytes) {
  var s = '';
  for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
}
function b64Enc(bytes) {
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', out = '';
  for (var i = 0; i < bytes.length; i += 3) {
    var a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    out += chars[a >> 2] + chars[((a & 3) << 4) | (b === undefined ? 0 : b >> 4)] +
      (b === undefined ? '=' : chars[((b & 15) << 2) | (c === undefined ? 0 : c >> 6)]) +
      (c === undefined ? '=' : chars[c & 63]);
  }
  return out;
}
function b64Dec(str) {
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', out = [], buf = 0, bits = 0;
  str = String(str || '').replace(/[^A-Za-z0-9+/]/g, '');
  for (var i = 0; i < str.length; i++) {
    buf = (buf << 6) | chars.indexOf(str[i]); bits += 6;
    if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
  }
  return out;
}
function strBytes(s) { var o = []; for (var i = 0; i < s.length; i++) o.push(s.charCodeAt(i) & 255); return o; }
function aesCbcEncrypt(plainBytes, keyStr, ivStr) {
  var w = aesKeyExpand(strBytes(keyStr)), iv = strBytes(ivStr);
  var data = plainBytes.slice(), pad = 16 - (data.length % 16);
  for (var i = 0; i < pad; i++) data.push(pad);
  var out = [], prev = iv;
  for (var off = 0; off < data.length; off += 16) {
    var block = [];
    for (var j = 0; j < 16; j++) block.push(data[off + j] ^ prev[j]);
    prev = aesBlock(block, w, false);
    out = out.concat(prev);
  }
  return out;
}
function aesCbcDecrypt(cipherBytes, keyStr, ivStr) {
  if (!cipherBytes.length || cipherBytes.length % 16) return null;
  var w = aesKeyExpand(strBytes(keyStr)), prev = strBytes(ivStr), out = [];
  for (var off = 0; off < cipherBytes.length; off += 16) {
    var block = cipherBytes.slice(off, off + 16);
    var dec = aesBlock(block, w, true);
    for (var j = 0; j < 16; j++) out.push(dec[j] ^ prev[j]);
    prev = block;
  }
  var pad = out[out.length - 1];
  if (pad < 1 || pad > 16) return null;
  return out.slice(0, out.length - pad);
}
function aesEncStr(text, keyStr, ivStr) { return b64Enc(aesCbcEncrypt(utf8Bytes(text), keyStr, ivStr)); }
function aesDecStr(body, keyStr, ivStr) {
  if (typeof body !== 'string' || !body) return null;
  var pt = aesCbcDecrypt(b64Dec(body), keyStr, ivStr);
  return pt ? bytesUtf8(pt) : null;
}

// 用 autoLogin 模板铸造新 appToken；成功返回 token 并更新 cmcc_cred
async function mintFreshToken(cred) {
  var tplRec = tryJson($persistentStore.read('cmcc_autologin_tpl') || 'null');
  if (!tplRec || !tplRec.tpl || !tplRec.xk) throw new Error('无自动登录模板，请冷启动中国移动 App 一次捕获');
  var now = Date.now();
  var blockedUntil = Number($persistentStore.read('cmcc_mint_blocked_until') || 0);
  if (blockedUntil > now) throw new Error('登录风控静默中，' + new Date(blockedUntil).toLocaleString() + ' 后再试');
  var lastMint = Number($persistentStore.read('cmcc_mint_at') || 0);
  if (now - lastMint < 10 * 60 * 1000) throw new Error('距上次自动刷新不足 10 分钟，稍后再试');
  var url = tplRec.url || 'https://client.app.coc.10086.cn/biz-orange/LN/uamrandcodelogin/autoLogin';
  var plain = tplRec.tpl, xk = tplRec.xk;
  var ts = String(now);
  var nonce = String(10000000 + Math.floor(Math.random() * 90000000));
  var jsid = ydUuid();
  var path = url.replace(/^https?:\/\/[^/]+/, '');
  var tok = aesEncStr(xk + '_' + path + '_' + ts + '_' + nonce, CMCC_TOK_KEY, CMCC_TOK_IV);
  var xs = md5(url + '_' + plain + '_' + CMCC_SALT);
  var sign = md5(tok + '_' + ts + '_' + nonce + '_' + jsid);
  var payload = aesEncStr(plain, CMCC_REQ_KEY, CMCC_REQ_IV);
  $persistentStore.write(String(now), 'cmcc_mint_at');
  log('CK 已失效，用自动登录模板刷新...');
  var res = await new Promise(function (resolve, reject) {
    $httpClient.post({
      url: url, timeout: 20000, 'auto-redirect': false, 'auto-cookie': false,
      headers: {
        'accept': '*/*', 'xs': xs, 'x-sign': sign, 'x-nonce': nonce, 'x-token': tok,
        'x-qen': '14', 'x-time': ts, 'accept-encoding': 'deflate',
        'accept-language': 'zh-Hans-CN;q=1', 'content-type': 'application/Json',
        'user-agent': tplRec.ua || 'ChinaMobile/12.5.9 (iPhone; iOS 27.0.1; Scale/3.00)',
        'cookie': 'JSESSIONID=' + jsid + '; UID=placeholder'
      },
      body: payload
    }, function (error, response, data) {
      if (error) reject(new Error(String(error)));
      else resolve({ status: response && response.status, headers: response && response.headers, data: data });
    });
  });
  var dec = aesDecStr(res.data, CMCC_RESP_KEY, CMCC_REQ_IV);
  var obj = dec ? tryJson(dec) : null;
  if (!obj) throw new Error('自动登录返回无法解密（HTTP ' + res.status + '）');
  var code = String(obj.retCode || '');
  if (code !== '000000') {
    var blockMap = { '214100': 2, '214103': 24, '213245': 2, '233031': 0, '420000': 2 };
    if (code in blockMap) {
      var blockMs = code === '233031' ? 10 * 60 * 1000 : blockMap[code] * 3600 * 1000;
      $persistentStore.write(String(Date.now() + blockMs), 'cmcc_mint_blocked_until');
    }
    throw new Error('自动登录失败：' + code + ' ' + (obj.retDesc || ''));
  }
  var newToken = '';
  var scList = [];
  if (Array.isArray(res.headers)) res.headers.forEach(function (h) {
    if (h && String(h.field).toLowerCase() === 'set-cookie') scList.push(String(h.value || ''));
  });
  else if (res.headers) Object.keys(res.headers).forEach(function (k) {
    if (k.toLowerCase() !== 'set-cookie') return;
    var v = res.headers[k];
    if (Array.isArray(v)) v.forEach(function (x) { scList.push(String(x || '')); });
    else String(v || '').split(/,(?=\s*[A-Za-z][A-Za-z0-9_\-]*=)/).forEach(function (x) { scList.push(x); });
  });
  scList.forEach(function (v) { if (/JSESSIONID=/.test(v)) newToken = v.trim(); });
  if (!newToken) throw new Error('自动登录未返回新的 App 会话');
  cred.token = newToken;
  cred.saved_at = Date.now();
  if (!cred.provinceCode && tplRec.prov) cred.provinceCode = tplRec.prov;
  if (!cred.cityCode && tplRec.city) cred.cityCode = tplRec.city;
  if (!cred.userCheckId && tplRec.tel) cred.userCheckId = parseInt(tplRec.tel, 10).toString(16);
  $persistentStore.write(JSON.stringify(cred), 'cmcc_cred');
  $persistentStore.write('0', 'cmcc_mint_blocked_until');
  log('已自动刷新 CK');
  return newToken;
}

// ========================= SSO 登录（参数化，供签到/周三复用） =========================
// 传入：session（独立会话）、cred（凭证）、actUrl（目标活动页地址）
// 返回：{ referer, jwt }
async function ssoLogin(session, cred, actUrl) {
  log('请求登录中转页取 sid...');
  var page = await session.get({
    url: BASE + '/qwhdsso/login?dlwmh=true&actUrl=' + encodeURIComponent(actUrl)
  });
  var m = String(page.data || '').match(/loginPath\s*=\s*'([^']+)'/);
  if (!m) throw new Error('登录页未返回 sid，SSO 入口可能已变更');
  var loginUrl = BASE + '/qwhdsso' + m[1];

  function loginBody(jwtToken, token) {
    return JSON.stringify({
      provinceCode: cred.provinceCode,
      cityCode: cred.cityCode,
      userCheckId: cred.userCheckId,
      carrierOperator: '002',
      appVersionCode: '12.5.2',
      took: randInt(120, 900),
      jwtToken: jwtToken,
      token: token
    });
  }
  async function doLogin(jwtToken, token) {
    var r = await session.post({
      url: loginUrl,
      headers: { 'content-type': 'application/json;charset=UTF-8' },
      body: loginBody(jwtToken, token)
    });
    return tryJson(r.data);
  }

  var resp = null;
  var cachedJwt = $persistentStore.read('cmcc_jwt');
  if (cachedJwt) {
    log('尝试用缓存 jwt 续期登录');
    resp = await doLogin(cachedJwt, '');
    if (!resp || resp.code !== 'SUCCESS') resp = null;
  }
  if (!resp) {
    log('用 app_token 引导登录');
    resp = await doLogin(null, cred.token);
    if (!resp || resp.code !== 'SUCCESS') {
      // CK 失效：用自动登录模板铸造新 token 后重试一次
      var fresh = await mintFreshToken(cred);
      resp = await doLogin(null, fresh);
      if (!resp || resp.code !== 'SUCCESS') {
        throw new Error('登录失败：' + (resp ? resp.code + ' ' + (resp.msg || '') : '无响应') +
          '。自动刷新后仍失败，请打开 App 签到页刷新凭证');
      }
    }
  }
  log('登录成功');
  if (resp.data && resp.data.jwt) $persistentStore.write(String(resp.data.jwt), 'cmcc_jwt');
  var referer = resp.data && resp.data.url;
  if (!referer || !/^https:\/\/wx\.10086\.cn\//.test(referer)) {
    throw new Error('登录响应活动页地址异常');
  }
  // 兑换活动页会话
  log('兑换活动页会话...');
  await session.get({ url: referer, 'auto-redirect': false });
  if (!session.hasSessionToken()) throw new Error('未取得活动会话令牌，会话兑换失败');
  return { referer: referer, jwt: resp.data && resp.data.jwt };
}

// ========================= 签到模块 =========================
async function runSignIn(session, cred) {
  var lines = [];
  var actUrl = BASE + '/qwhdhub/qwhdmark/' + ACTIVITY_ID + '?channelId=' + CHANNEL_ID;
  var loginRes = await ssoLogin(session, cred, actUrl);
  var referer = loginRes.referer;

  var apiHeaders = {
    'accept': '*/*',
    'content-type': 'application/json;charset=UTF-8',
    'origin': BASE,
    'referer': referer,
    'login-check': '1',
    'x-requested-with': 'XMLHttpRequest'
  };
  async function api(path, body) {
    var r = await session.post({
      url: BASE + '/qwhdhub/api/mark' + path,
      headers: Object.assign({}, apiHeaders),
      body: JSON.stringify(body || {})
    });
    return tryJson(r.data);
  }

  var today = todayStr();
  log('查询签到状态...');
  var st = await api('/mark31/markstatus');
  if (!st || st.code !== 'SUCCESS') throw new Error('查询签到状态失败：' + (st ? st.code + ' ' + (st.msg || '') : '无响应'));
  var data = st.data || {};
  var acc = (data.userinfo || {}).accumulateTimes;
  var signed = (data.markstatus || []).some(function (d) {
    return d && String(d.date) === today && String(d.status) === '1';
  });

  log('今日状态：' + (signed ? '已签到' : '未签到') + '，累计 ' + acc + ' 天');
  if (signed) {
    lines.push('每日签到✅ : 今日已签 · 累计 ' + acc + ' 天');
  } else {
    log('执行签到 ' + today + '...');
    var r = await api('/mark31/domark', { date: today });
    var ok = r && (r.code === 'SUCCESS' || r.status === 'HAVE_MARKED' ||
      String(r.msg || '').indexOf('已签') >= 0);
    if (!ok) throw new Error('签到失败：' + (r ? r.code + ' / ' + (r.status || '') + ' / ' + (r.msg || '') : '无响应'));
    var prize = r.data && r.data.markPrize;
    var st2 = await api('/mark31/markstatus');
    if (st2 && st2.data) { data = st2.data; acc = (data.userinfo || {}).accumulateTimes; }
    lines.push('每日签到✅ : ' + (r.status === 'HAVE_MARKED' ? '今日已签' : '成功') + ' · 累计 ' + acc + ' 天');
    if (prize && prize.name) {
      var unit = prize.prizeCategory === 'FLOW' ? 'MB' : '元';
      lines.push('签到奖品🎁 : ' + prize.name + (prize.prizeValue ? ' ' + prize.prizeValue + unit : ''));
    }
  }

  // 领取累计/连签奖励
  var chances = data.taskAwardChance || [];
  log('可领取奖励 ' + chances.length + ' 个');
  for (var i = 0; i < chances.length; i++) {
    var t = chances[i];
    if (!t || !t.id) continue;
    await sleep(randInt(1000, 2000));
    log('领取奖励任务 ' + t.id + '...');
    var a = await api('/mark31/taskAward/' + t.id);
    if (a && a.data && a.data.prizeName) {
      var u = a.data.prizeCategory === 'FLOW' ? 'MB' : (a.data.prizeCategory === 'FEE' ? '元' : '');
      lines.push('累计奖励🎁 : ' + a.data.prizeName + (a.data.prizeValue ? '（' + a.data.prizeValue + u + '）' : ''));
    } else {
      lines.push('累计奖励🌿 : 任务' + t.id + ' ' + (a ? (a.status || a.code || '?') + ' ' + (a.msg || '') : '无响应'));
    }
  }


  // 复用会话执行 AI豆任务
  try {
    var aiLines = await runAiDouTasks(session, apiHeaders, referer, cred);
    lines = lines.concat(aiLines);
  } catch (e) {
    log('AI豆任务异常：' + (e && e.message));
    lines.push('豆子任务🌿 : 异常 ' + (e && e.message));
  }

  // 暂存签到会话，供 AI豆苗现签 ext 换票（免抓包持久化）
  globalThis.__cmccSession = session;
  globalThis.__cmccReferer = referer;

  // AI豆余额汇报 + 自动兑换话费券（插件开关 autoExchange，默认关：只报余额不兑换）
  try {
    var goldLines = await runGoldExchange(session, apiHeaders, AUTO_EXCHANGE);
    lines = lines.concat(goldLines);
  } catch (e) {
    log('AI豆兑换异常：' + (e && e.message));
    lines.push('豆子兑换🌿 : 异常 ' + (e && e.message));
  }

  return lines;
}


// 用签到会话现签 ext 票据（coc3 豆苗用，targetSourceId=056002）
async function freshExt(session, referer) {
  var r = await session.get({
    url: BASE + '/qwhdhub/user/getYDRZToken?targetSourceId=056002',
    headers: { 'accept': '*/*', 'origin': BASE, 'referer': referer, 'login-check': '1', 'x-requested-with': 'XMLHttpRequest' }
  });
  var ext = (tryJson(r.data) || {}).data;
  return (ext && typeof ext === 'string') ? ext : null;
}

// ========================= AI豆任务 =========================
async function runAiDouTasks(session, apiHeaders, referer, cred) {
  var lines = [];
  async function api(path, body, hdrReferer) {
    var headers = Object.assign({}, apiHeaders);
    if (hdrReferer) headers['referer'] = hdrReferer;
    var r = await session.post({
      url: BASE + '/qwhdhub/api/mark' + path,
      headers: headers,
      body: JSON.stringify(body || {})
    });
    return tryJson(r.data);
  }

  // 开放平台握手：hlwyxhdhub 独立会话跨任务复用，getOneTaskInfo 取 cToken 后 openFinish
  var openCache = null;
  async function openSession() {
    if (openCache) return openCache;
    var lastErr = null;
    for (var attempt = 0; attempt < 2; attempt++) {
      if (attempt) await sleep(3000);
      try {
        var s2 = createSession();
        var lr = await ssoLogin(s2, cred, WED_ACT_URL);
        openCache = { session: s2, referer: lr.referer };
        return openCache;
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  }
  async function openHandshake(jtToken, scan) {
    try {
      var oc = await openSession();
      var headers = {
        'accept': '*/*',
        'content-type': 'application/json;charset=UTF-8',
        'origin': BASE,
        'referer': oc.referer,
        'login-check': '1',
        'x-requested-with': 'XMLHttpRequest'
      };
      async function openApi(path, body) {
        var r = await oc.session.post({
          url: BASE + '/hlwyxhdhub/api/open/_pub/task/' + path,
          headers: Object.assign({}, headers),
          body: JSON.stringify(body || {})
        });
        return tryJson(r.data);
      }
      async function getCt() {
        var info = await openApi('getOneTaskInfo', { jtToken: jtToken });
        var d = (info && info.data) || {};
        return { ct: d.cToken || '', scanTime: parseInt(d.scanTime || 0, 10) || 0 };
      }
      var first = await getCt();
      if (!first.ct) return false;
      var fin = await openApi('openFinish', { cToken: first.ct });
      if (fin && fin.code === 'SUCCESS') return true;
      var second = await getCt();
      if (!second.ct) return false;
      await sleep(((second.scanTime || scan || 0) + 1) * 1000);
      fin = await openApi('openFinish', { cToken: second.ct });
      return !!(fin && fin.code === 'SUCCESS');
    } catch (e) {
      log('[AI豆] 开放平台握手异常：' + (e && e.message));
      return false;
    }
  }

  log('查询 AI豆任务列表...');
  var tl = await api('/task/taskList', {});
  var tasks = (tl && tl.data && tl.data.tasks) || [];
  var ext = tasks.filter(function (t) { return t && t.status === 0 && t.taskClasifiName === '外部合作区'; });
  var todo = tasks.filter(function (t) { return t && t.status === 0 && t.taskClasifiName !== '外部合作区'; });
  var finished = tasks.filter(function (t) { return t && t.status === 1; });

  var got = 0, skipped = 0;

  // 补领已完成待领奖的遗留
  for (var k = 0; k < finished.length; k++) {
    var ft = finished[k];
    var ftid = String(ft.taskId || '');
    if (!ftid) continue;
    await sleep(randInt(200, 500));
    var aw = await api('/task/getTaskAward', { taskId: ftid });
    if (aw && aw.code === 'SUCCESS') {
      var n = aw.data && aw.data.awardNum;
      log('[AI豆] 补领 ' + (ft.taskName || ftid) + ' +' + n);
      got += 1;
    }
  }

  async function finish(tid, ttype, hdrReferer) {
    return await api('/task/finishTask', { taskId: tid, taskType: ttype }, hdrReferer);
  }

  for (var i = 0; i < todo.length; i++) {
    var t = todo[i];
    var tid = String(t.taskId || '');
    if (!tid) continue;
    var ju = String(t.jumpUrl || '');
    var info = await api('/task/taskInfo', { taskId: tid });
    var d = (info && info.data) || {};
    var taskType = String(d.taskType || '');
    var scan = parseInt(d.scanTime || 0, 10) || 0;
    var taskToken = d.taskToken || '';

    var done = false;
    var r = null;
    if (taskToken) {
      done = await openHandshake(taskToken, scan);
      if (!done) log('[AI豆] ' + (t.taskName || tid) + ' 握手未完成，回落 finishTask');
    }
    if (!done) {
      r = await finish(tid, taskType);
    }
    var msg = (r && r.msg) || '';

    // 提示需真实关注公众号，立即放弃
    if (r && r.code !== 'SUCCESS' && msg.indexOf('公众号') >= 0) {
      log('[AI豆] ' + (t.taskName || tid) + ' 需关注公众号，跳过');
      skipped += 1;
      await sleep(randInt(200, 500));
      continue;
    }

    // 访问目标页后带目标页 Referer 重试
    if (r && r.code !== 'SUCCESS' && /^https:\/\//.test(ju)) {
      try {
        await session.get({ url: ju, timeout: 15 });
        r = await finish(tid, taskType, ju);
        if (r && r.code !== 'SUCCESS' && scan) {
          await sleep((Math.min(scan, 15) + 1) * 1000);
          r = await finish(tid, taskType, ju);
        }
        msg = (r && r.msg) || '';
      } catch (e) {
        log('[AI豆] 访问目标页异常：' + (e && e.message));
      }
    }

    if (!done && r && r.code !== 'SUCCESS' && (msg.indexOf('特殊处理') >= 0 || msg.indexOf('openFinish') >= 0)) {
      var jm = ju.match(/taskToken=([^&]+)/);
      if (jm) done = await openHandshake(decodeURIComponent(jm[1]), scan);
    }
    if (!done && r && r.code === 'SUCCESS') done = true;

    if (done) {
      var aw2 = await api('/task/getTaskAward', { taskId: tid });
      var n2 = (aw2 && aw2.code === 'SUCCESS' && aw2.data) ? aw2.data.awardNum : '?';
      log('[AI豆] ' + (t.taskName || tid) + ' +' + n2);
      log('[AI豆] ' + (t.taskName || tid) + ' 完成 +' + n2);
      got += 1;
    } else {
      log('[AI豆] ' + (t.taskName || tid) + ' 失败：' + (r ? (r.code || '') + ' ' + (r.msg || '') : '无响应'));
      skipped += 1;
    }
    await sleep(randInt(500, 1500));
  }

  lines.push('豆子任务🫛 : 完成 ' + got + '/' + todo.length + (skipped ? ' · 跳过 ' + skipped : ''));
  return lines;
}


// ========================= AI豆兑换话费券 =========================
// getExchangeList 余额 currentFee；只兑 5/2/1.5/1 元话费券，面额从高到低顶格；
// 库存 <=100 视为抢光；每兑一张重取状态；已兑过/不足/抢光安全跳过，幂等。
async function runGoldExchange(session, apiHeaders, doExchange) {
  var lines = [];
  var TIERS = ['5元话费券', '2元话费券', '1.5元话费券', '1元话费券'];
  async function api(path, body) {
    var r = await session.post({
      url: BASE + '/qwhdhub/api/mark/task' + path,
      headers: Object.assign({}, apiHeaders),
      body: JSON.stringify(body || {})
    });
    return tryJson(r.data);
  }
  async function fetchState() {
    var resp = await api('/getExchangeList', { channel: 'app' });
    var data = (resp && resp.data) || {};
    return {
      balance: parseFloat(data.currentFee || 0) || 0,
      total: parseFloat(data.totalFee || 0) || 0,
      exchangedFee: parseFloat(data.exchangeFee || 0) || 0,
      prizes: Array.isArray(data.prizes) ? data.prizes : []
    };
  }
  var st = await fetchState();
  log('AI豆余额 ' + st.balance + '（累计 ' + st.total + '，已兑 ' + st.exchangedFee + '）');
  lines.push('豆子余额🫛 : ' + st.balance + ' · 累计 ' + st.total + ' · 已兑 ' + st.exchangedFee);
  TIERS.forEach(function (name) {
    var p = st.prizes.filter(function (x) { return x && x.name === name; })[0];
    if (!p) return;
    var stock = parseInt(parseFloat(p.stock || 0), 10);
    var state = p.status === 'WITHOUT' ? (stock <= 100 ? '已抢光' : '可兑')
      : (p.status === 'USED' ? '已兑过' : p.status);
    log('档位 ' + name + ' ' + parseInt(parseFloat(p.cost || 0), 10) + '豆 库存 ' + stock + '（' + state + '）');
  });

  if (!doExchange) { log('自动兑换开关未开，仅汇报余额'); return lines; }
  var excluded = {};
  for (var round = 0; round < 8; round++) {
    var cur = await fetchState();
    var target = null;
    for (var i = 0; i < TIERS.length; i++) {
      var p2 = cur.prizes.filter(function (x) { return x && x.name === TIERS[i]; })[0];
      if (!p2 || excluded[p2.id]) continue;
      if (p2.status !== 'WITHOUT') continue;
      if (parseFloat(p2.stock || 0) <= 100) continue;
      if (parseFloat(p2.cost || 0) > cur.balance) continue;
      target = p2;
      break;
    }
    if (!target) break;
    var stockResp = await api('/checkStock', { prizeId: target.id });
    var left = stockResp && stockResp.data && stockResp.data.stock;
    if (typeof left !== 'number' || left <= 100) {
      log(target.name + ' 库存不足（' + left + '），看下一档');
      excluded[target.id] = 1;
      continue;
    }
    log('兑换 ' + target.name + '（' + parseInt(parseFloat(target.cost || 0), 10) + '豆）...');
    var resp2 = await api('/exchange', { prizeId: target.id });
    if (resp2 && resp2.code === 'SUCCESS') {
      excluded[target.id] = 1; // 每期限兑一次，本地也排除防重复
      lines.push('兑换成功🎉 : ' + target.name + '，去 App「我的奖品」核销');
      log('兑换 ' + target.name + ' 成功');
      await sleep(1000);
      continue;
    }
    var err = resp2 && resp2.data;
    var reason = err === 1 ? '内部员工不在兑换范围'
      : (err === 2 || err === 3) ? '今日已抢光' : '错误码 ' + err;
    lines.push('豆子兑换🌿 : ' + target.name + ' 失败 ' + reason);
    log('兑换 ' + target.name + ' 失败：' + reason);
    excluded[target.id] = 1;
    if (err === 1) break;
  }
  return lines;
}





// ========================= 周六游戏中心 =========================
// 机制（学自 QLPublic 青龙版 saturday/coins/lottery，只学机制）：
//   独立 SSO 会话进活动页；getClockInStatus/clockIn 打卡；
//   diyTask 代币任务赚游戏币；周六 12 点后 diyLottery 抽奖（10 币/次，未中即停，余额 31 天清零）。
var SAT_ENTRY = BASE + '/qwhdhub/diy-client/1126086939?A_C_CODE=pXMkQhEmZ7&channelId=P00000119581';
var SAT_COMPONENT = '50HQAg0-9YaSW4St7MDT';
async function runSaturday(cred) {
  var lines = [];
  var session = createSession();
  var loginRes = await ssoLogin(session, cred, SAT_ENTRY);
  var headers = { 'accept': '*/*', 'content-type': 'application/json;charset=UTF-8',
                  'origin': BASE, 'referer': loginRes.referer, 'login-check': '1',
                  'x-requested-with': 'XMLHttpRequest' };
  async function api(method, path) {
    var r = await session[method]({ url: BASE + path, headers: Object.assign({}, headers), body: '{}' });
    return tryJson(r.data) || {};
  }
  // 打卡
  var st = await api('post', '/qwhdhub/api/diySaturdayGame/getClockInStatus');
  var d = st.data || {};
  if (d.signed || String(d.message || '').indexOf('已签到') >= 0) {
    lines.push('周六游戏🎮 : 今日已打卡');
  } else {
    var r = await api('post', '/qwhdhub/api/diySaturdayGame/clockIn');
    var ok = r.code === 'SUCCESS' || String(r.msg || '').indexOf('已签') >= 0;
    lines.push('周六游戏🎮 : 打卡' + (ok ? '成功' : '失败 ' + (r.code || '') + ' ' + (r.msg || '')));
    log('周六游戏打卡：' + (r.code || '?') + ' ' + (r.msg || ''));
  }
  // 代币任务
  var lst = await api('get', '/qwhdhub/diyTask/list/' + SAT_COMPONENT);
  var tasks = Array.isArray(lst.data) ? lst.data : [];
  var todo = tasks.filter(function (t) { return t && t.taskStage === 'UNDO'; });
  var done = 0;
  for (var i = 0; i < todo.length; i++) {
    var tid = todo[i].taskId;
    if (!tid) continue;
    await api('post', '/qwhdhub/diyTask/finish/' + tid);
    var chk = await api('get', '/qwhdhub/diyTask/list/' + SAT_COMPONENT);
    var cur = (Array.isArray(chk.data) ? chk.data : []).filter(function (x) { return x.taskId === tid; })[0];
    if (!cur || cur.taskStage === 'DONE') done++;
    else log('周六游戏任务未生效：' + tid);
    await sleep(randInt(800, 1800));
  }
  if (todo.length) lines.push('游戏任务🎮 : 完成 ' + done + '/' + todo.length);
  // 抽奖（周六 12 点后，10 币/次，未中即停）
  var rem = await api('post', '/qwhdhub/diyLottery/period/remain/' + SAT_COMPONENT);
  var rd = rem.data || {};
  var wallet = Number(rd.remainGameVal || 0);
  var limit = rd.remain != null ? Number(rd.remain) : Infinity;
  var n = Math.min(Math.floor(wallet / 10), limit);
  var now = new Date();
  if (now.getDay() === 6 && now.getHours() >= 12 && n > 0) {
    var res = [];
    for (var k = 0; k < n; k++) {
      var lr = await api('get', '/qwhdhub/diyLottery/lotterySafely/' + SAT_COMPONENT);
      log('游戏抽奖第' + (k + 1) + '抽返回 code=' + (lr.code || '') + ' msg=' + (lr.msg || '') + ' data=' + JSON.stringify(lr.data || null).slice(0, 200));
      var won = lr.code === 'SUCCESS' && Array.isArray(lr.data) && lr.data[0];
      if (won) res.push(lr.data[0].prizeName || '中奖');
      // FAILED 实测扣 10 币且无奖品，即未中奖（2027-01-02 真机：140→130）
      else if (lr.code === 'SUCCESS' || lr.code === 'NOT_WON' || lr.code === 'FAILED') { res.push('未中'); break; }
      else { res.push('失败 ' + (lr.code || '')); break; }
      await sleep(randInt(1200, 2800));
    }
    var rem2 = await api('post', '/qwhdhub/diyLottery/period/remain/' + SAT_COMPONENT);
    var wallet2 = rem2 && rem2.data && rem2.data.remainGameVal != null ? Number(rem2.data.remainGameVal) : wallet - res.length * 10;
    lines.push('游戏抽奖🎮 : ' + res.join(' / ') + '（余 ' + wallet2 + ' 币）');
  } else {
    lines.push('游戏币额🎮 : ' + wallet + ' 币（周六 12 点后抽）');
  }
  return lines;
}

// ========================= AI豆苗养成记 =========================
// 移动爱购活动（activityId 17692）：签到+浏览/直播/分享任务赚阳光值，自动领取气泡。
// 凭证为爱购大网 cookie（cmcc_coc3，抓取规则捕获），每次运行换新 token 作 phone 头。
async function runSeed() {
  var lines = [];
  // 持久化方案：优先用签到会话现签 ext 换票（每次运行现签，不依赖抓包凭证）；
  // 现签失败才回落到抓包存的爱购凭证 cmcc_coc3。
  var ticket = '';
  if (globalThis.__cmccSession) {
    try {
      ticket = await freshExt(globalThis.__cmccSession, globalThis.__cmccReferer) || '';
      if (ticket) log('AI豆苗：ext 现签成功');
    } catch (e) { log('AI豆苗 ext 现签异常：' + (e && e.message)); }
  }
  if (!ticket) {
    ticket = $persistentStore.read('cmcc_coc3') || '';
    if (ticket) log('AI豆苗：ext 现签失败，回落抓包凭证');
  }
  if (!ticket) {
    log('AI豆苗：无可用凭证，跳过');
    lines.push('豆苗养成🌿 : 凭证失败，打开 App「移动爱购」刷新');
    return lines;
  }
  var SEED_BASE = 'https://dev.coc.10086.cn/coc3/coc3-market-activity';
  var CHANNEL = 'P00000011939';
  var session = createSession();
  var headers = {
    'accept': 'application/json, text/plain, */*',
    'content-type': 'application/json;charset=utf-8',
    'origin': 'https://dev.coc.10086.cn',
    'referer': 'https://dev.coc.10086.cn/coc3/canvas/rightsmarket-h5-canvas/online/2026dmycj?pageRecorded=true'
  };
  async function post(url, body) {
    var r = await session.post({ url: url, headers: Object.assign({}, headers), body: JSON.stringify(body || {}) });
    return tryJson(r.data) || {};
  }
  var login = await post('https://dev.coc.10086.cn/coc3/gr/login/ssoRights/userLoginV2', {
    ticket: ticket, ticketType: 11, businessType: 'RIGHTS_MARKET',
    wxoaType: '', m1: '', m2: '', s1: '', s2: '', from: ''
  });
  var token = login.data && login.data.token;
  if (!token) {
    lines.push('豆苗养成🌿 : 换 token 失败（' + (login.code || login.resultCode || '?') + '）');
    log('AI豆苗换 token 失败：' + JSON.stringify(login).slice(0, 150));
    return lines;
  }
  headers['phone'] = token;
  log('AI豆苗登录成功（' + ((login.data && login.data.mobileMask) || '') + '）');
  async function api(path, body) { return post(SEED_BASE + path, body); }
  async function growth() {
    var r = await api('/api/activity/slgCredits/queryGrowthValue', { activityId: 17692 });
    return r.resultCode === 0 && r.data ? r.data.growthValue : null;
  }
  var before = await growth();
  // 签到（本地日期去重 + accumulateCount 双判断简化版）
  var today = new Date().toISOString().slice(0, 10);
  var state = {};
  try { state = JSON.parse($persistentStore.read('cmcc_seed_state') || '{}'); } catch (e) { state = {}; }
  if (state.last_sign_date === today) {
    log('AI豆苗今日已签到，跳过');
  } else {
    var info = await api('/cmpp-manage/task/getTaskSignInfo', { taskId: 3115, needQyCredits: 1, needLimit: 0 });
    var count = info.data ? Number(info.data.accumulateCount || 0) : 0;
    if (state.last_sign_count != null && count > state.last_sign_count) {
      state.last_sign_date = today; state.last_sign_count = count;
      log('AI豆苗今日已签到（天数已增加）');
    } else if (state.last_sign_count == null && count > 0) {
      state.last_sign_date = today; state.last_sign_count = count;
      log('AI豆苗已有签到记录，今日不重复签');
    } else {
      var sign = await api('/cmpp-manage/task/accumulateSign', {
        taskId: 3115, channelCode: CHANNEL, needLimit: 0,
        wtAc: 'P00000008211_', wtAcId: 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
          var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
        })
      });
      if (sign.resultCode === 0 && Array.isArray(sign.data) && sign.data.length) {
        state.last_sign_date = today; state.last_sign_count = count + 1;
        lines.push('豆苗签到🌱 : ' + sign.data.map(function (a) { return a.awardName || '奖励'; }).join('、'));
      } else {
        log('AI豆苗签到结果：' + sign.resultCode + ' ' + (sign.msg || ''));
        if (sign.resultCode === 500 || sign.resultCode === 502 || /已签|重复/.test(String(sign.msg || ''))) {
          state.last_sign_date = today; state.last_sign_count = count;
        }
      }
    }
    $persistentStore.write(JSON.stringify(state), 'cmcc_seed_state');
  }
  // 任务
  var taskResp = await api('/cmpp-manage/task/getGrowthTaskList', { taskListId: 55 });
  var tasks = (taskResp.resultCode === 0 && Array.isArray(taskResp.data)) ? taskResp.data : [];
  var done = 0;
  for (var i = 0; i < tasks.length; i++) {
    var t = tasks[i];
    if (t.isFinish !== 0) continue;
    var title = t.taskMainTitle || ('任务' + t.taskId);
    if (t.taskType === 3 || t.taskType === 6) { log('AI豆苗跳过（需真实办理/助力）：' + title); continue; }
    if ([1, 2, 4, 5].indexOf(t.taskType) < 0) { log('AI豆苗跳过类型' + t.taskType + '：' + title); continue; }
    var m = /\/online\/([^/?#]+)/.exec(String(t.unfinishRedirectUrl || ''));
    var target = m ? m[1] : '';
    if (t.taskType !== 2 && !target) { log('AI豆苗跳过（无目标页）：' + title); continue; }
    var resp = t.taskType === 2
      ? await api('/cmpp-manage/task/share', { channelCode: CHANNEL, visitUrl: '2026dmycj', taskId: t.taskId })
      : await api('/cmpp-manage/task/visit', { channelCode: CHANNEL, visitUrl: target, taskId: t.taskId });
    if (resp.resultCode === 0) { done++; log('AI豆苗任务已上报：' + title); }
    else log('AI豆苗任务失败：' + title + ' ' + (resp.msg || resp.resultCode));
    await sleep(1000);
  }
  if (done) lines.push('豆苗任务🌱 : 完成 ' + done + ' 个');
  // 领取阳光值气泡
  await sleep(1500);
  var home = await api('/api/activity/slgCredits/getSlgCreditsHomePage', { activityId: 17692 });
  var records = (home.data && home.data.unreceivedCreditsVOList) || [];
  var got = 0;
  for (var j = 0; j < records.length; j++) {
    var rec = records[j];
    var cr = await api('/api/activity/slgCredits/getGrowthBubble', {
      activityId: 17692, creditsRecordId: rec.recordId, referer: '2026dmycj', channelNo: CHANNEL
    });
    if (cr.resultCode === 0) { got += Number(rec.showNum || 0); log('AI豆苗领取 ' + rec.showName + ' +' + rec.showNum); }
    await sleep(500);
  }
  var after = await growth();
  lines.push('豆苗阳光🌱 : ' + (after == null ? '?' : after) + (got ? '（+' + got + '）' : ''));
  return lines;
}

// ========================= 周三拼图 =========================
async function runWedPuzzle(cred) {
  var lines = [];
  var session = createSession(); // 独立 cookie jar
  log('周三拼图：开始 SSO 登录独立会话...');
  var loginRes = await ssoLogin(session, cred, WED_ACT_URL);
  var referer = loginRes.referer;

  var apiHeaders = {
    'accept': '*/*',
    'content-type': 'application/json;charset=UTF-8',
    'origin': BASE,
    'referer': referer,
    'login-check': '1',
    'x-requested-with': 'XMLHttpRequest'
  };
  async function wedApi(path, body) {
    var r = await session.post({
      url: BASE + '/hlwyxhdhub/api/wedrecharge/' + path,
      headers: Object.assign({}, apiHeaders),
      body: JSON.stringify(body || {})
    });
    var resp = tryJson(r.data);
    if (!resp || resp.code !== '0') {
      throw new Error(path + ' 失败：' + (resp ? resp.code + ' ' + resp.msg : '无响应'));
    }
    return resp.data || {};
  }

  var actInfo = await wedApi('queryActivityInfo');
  if (!actInfo.isPictureShow) {
    log('周三拼图未对当前账号开放（isPictureShow=false），跳过');
    lines.push('周三拼图🧩 : 未开放');
    return lines;
  }

  var state = await wedApi('queryPictureActInfo');
  var tasks = await wedApi('taskList');

  var active = parseInt(state.activeIndex || 1, 10) || 1;
  lines.push('周三拼图🧩 : 剩余 ' + (state.drawTimes || 0) + ' 次，当前 ' +
    (TIER_NAMES[active] || ('拼图' + active)));

  // 打印拼图进度
  var pics = state.pictureList || {};
  Object.keys(pics).sort(function (a, b) { return parseInt(a, 10) - parseInt(b, 10); }).forEach(function (idx) {
    var pieces = pics[idx] || {};
    var keys = Object.keys(pieces);
    var have = 0;
    keys.forEach(function (k) { if (parseInt(pieces[k], 10) >= 1) have += 1; });
    lines.push('  拼图' + idx + '（' + (TIER_NAMES[parseInt(idx, 10)] || ('dp' + idx)) + '）碎片 ' +
      have + '/' + keys.length);
  });

  // 做任务（黑名单：邀请/充值/每日登录/签到浏览）
  var MANUAL_SKIP = { yqyh: 1, czhf: 1, llym: 1, dlhd: 1 };
  async function finishOnce(tid) {
    var resp = null;
    var waits = [0, 3, 8];
    for (var w = 0; w < waits.length; w++) {
      if (waits[w]) await sleep(waits[w] * 1000);
      try {
        var r = await session.post({
          url: BASE + '/hlwyxhdhub/api/wedrecharge/finishTask',
          headers: Object.assign({}, apiHeaders),
          body: JSON.stringify({ taskId: tid })
        });
        var j = tryJson(r.data);
        if (!j || j.code !== '0') throw new Error(j ? j.code + ' ' + j.msg : '无响应');
        resp = j.data || {};
        break;
      } catch (e) {
        if (String(e.message).indexOf('160030') < 0) throw e;
      }
    }
    return resp;
  }

  var todoTasks = tasks.filter(function (t) {
    return t && !MANUAL_SKIP[t.taskId] && t.status !== 2;
  });
  for (var ti = 0; ti < todoTasks.length; ti++) {
    var t = todoTasks[ti];
    var tid = t.taskId;
    var title = t.title || tid;
    try {
      var resp = await finishOnce(tid);
      var add = resp ? resp.addDrawTimes : 0;
      lines.push('  任务 ' + title + ' 完成' + (add ? '（+' + add + '次）' : ''));
      log('周三任务 ' + title + ' 完成');
    } catch (e) {
      lines.push('  任务 ' + title + ' 失败：' + (e && e.message));
      log('周三任务 ' + title + ' 失败：' + (e && e.message));
    }
    await sleep(randInt(1000, 2000));
  }

  // 抽奖：抽光剩余次数（上限 30）
  var totalDraw = 0;
  for (var di = 0; di < 30; di++) {
    var st2 = await wedApi('queryPictureActInfo');
    var times = parseInt(st2.drawTimes || 0, 10);
    if (times <= 0) break;
    var act2 = parseInt(st2.activeIndex || 1, 10) || 1;
    var pieces2 = (st2.pictureList || {})[String(act2)] || {};
    var full = Object.keys(pieces2).length > 0 && Object.keys(pieces2).every(function (k) {
      return parseInt(pieces2[k], 10) >= 1;
    });
    if (full) {
      lines.push('  拼图' + act2 + '已集齐但剩 ' + times + ' 次，暂存');
      break;
    }
    var dr = await session.post({
      url: BASE + '/hlwyxhdhub/api/wedrecharge/drawPicture',
      headers: Object.assign({}, apiHeaders),
      body: JSON.stringify({ round: 'dp' + act2 })
    });
    var jr = tryJson(dr.data);
    if (!jr || jr.code !== '0') {
      lines.push('  抽奖停止：' + (jr ? jr.code + ' ' + jr.msg : '无响应'));
      break;
    }
    totalDraw += 1;
    await sleep(randInt(1000, 2000));
  }
  lines.push('  共抽 ' + totalDraw + ' 次');

  // 领取集齐档位
  var final = await wedApi('queryPictureActInfo');
  var finalPics = final.pictureList || {};
  var completedIdxs = Object.keys(finalPics).filter(function (idx) {
    var pieces3 = finalPics[idx] || {};
    return Object.keys(pieces3).length > 0 && Object.keys(pieces3).every(function (k) {
      return parseInt(pieces3[k], 10) >= 1;
    });
  }).sort(function (a, b) { return parseInt(a, 10) - parseInt(b, 10); });

  for (var ci = 0; ci < completedIdxs.length; ci++) {
    var idx2 = parseInt(completedIdxs[ci], 10);
    var rnd = PUZZLE_RECEIVE[idx2];
    if (!rnd) continue;
    var label = RECEIVE_LABELS[rnd] || rnd;
    var rr = await session.post({
      url: BASE + '/hlwyxhdhub/api/wedrecharge/receiveNew',
      headers: Object.assign({}, apiHeaders),
      body: JSON.stringify({ round: rnd })
    });
    var jrr = tryJson(rr.data);
    if (jrr && jrr.code === '0') {
      var prizes = (jrr.data && jrr.data.actPrizes) || [];
      var names = prizes.map(function (p) { return p.prizeName; }).filter(Boolean).join('、');
      lines.push('  领取 ' + label + ' 成功' + (names ? '（' + names + '）' : ''));
    } else if (jrr && String(jrr.msg || '').indexOf('已领取') >= 0) {
      lines.push('  领取 ' + label + ' 已领取过');
    } else {
      lines.push('  领取 ' + label + ' 失败：' + (jrr ? (jrr.msg || jrr.code) : '无响应'));
    }
    await sleep(randInt(1000, 2000));
  }

  lines.push('周三拼图🧩 : 剩余 ' + (final.drawTimes || 0) + ' 次');
  return lines;
}

// ========================= cron 入口 =========================
async function cronEntry() {
  var startTs = Date.now();
  var lines = [];
  var delay = randInt(0, 10);
  log('开始执行，随机延迟 ' + delay + ' 秒');
  await sleep(delay * 1000);

  var cred = tryJson($persistentStore.read('cmcc_cred') || 'null');
  log(cred && cred.token ? '凭证读取成功（保存于 ' + new Date(cred.saved_at).toLocaleString() + '）' : '未找到凭证');
  if (!cred || !cred.token) {
    $notification.post('中国移动签到', '缺少凭证', '请打开中国移动 App「签到领流量」页面一次，模块会自动抓取凭证');
    return;
  }

  // 签到 + AI豆（同一会话）
  try {
    var signLines = await runSignIn(createSession(), cred);
    lines = lines.concat(signLines);
  } catch (e) {
    log('签到失败：' + (e && e.message));
    lines.push('每日签到❌ : 失败 ' + (e && e.message));
  }

  // AI豆苗养成记（需爱购凭证，未抓到时提示）
  try {
    var seedLines = await runSeed();
    lines = lines.concat(seedLines);
  } catch (e) {
    log('AI豆苗失败：' + (e && e.message));
    lines.push('豆苗养成❌ : 失败 ' + (e && e.message));
  }

  // 周六游戏中心（打卡+代币任务+周六抽奖）
  try {
    var satLines = await runSaturday(cred);
    lines = lines.concat(satLines);
  } catch (e) {
    log('周六游戏失败：' + (e && e.message));
    lines.push('周六游戏❌ : 失败 ' + (e && e.message));
  }

  // 周三拼图（仅周三）
  if (isWednesday()) {
    try {
      var wedLines = await runWedPuzzle(cred);
      lines = lines.concat(wedLines);
    } catch (e) {
      log('周三拼图失败：' + (e && e.message));
      lines.push('周三拼图❌ : 失败 ' + (e && e.message));
    }
  } else {
    log('今日非周三，跳过拼图');
  }

  try {
    var ydLines = await ydCronEntry();
    ydLines.forEach(function (l) { lines.push(l); });
  } catch (e) {
    lines.push('云盘签到❌ : 失败 ' + (e && e.message));
  }
  lines.forEach(function (l) { log(l); });
  log('全部完成，耗时 ' + Math.round((Date.now() - startTs) / 1000) + ' 秒');
  $notification.post('中国移动签到', '执行完成', lines.join('\n'));
  log('通知已发送');
}


// ========================= 移动云盘签到（合并） =========================
var YD_MARKET = 'https://mrp.mcloud.139.com';
var YD_SOURCE_ID = '1097';
var YD_CLIENT_VERSION = '13.0.0';
var YD_SIGN_SECRET = 'sekaMdYYLIZfbCfm';
function ydLog(m) { console.log('[移动云盘] ' + m); }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function tryJson(s) { try { return JSON.parse(s); } catch (e) { return null; } }
function ydUuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    var r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}
function md5cycle(x,k){var a=x[0],b=x[1],c=x[2],d=x[3];
a=ff(a,b,c,d,k[0],7,-680876936);d=ff(d,a,b,c,k[1],12,-389564586);c=ff(c,d,a,b,k[2],17,606105819);b=ff(b,c,d,a,k[3],22,-1044525330);
a=ff(a,b,c,d,k[4],7,-176418897);d=ff(d,a,b,c,k[5],12,1200080426);c=ff(c,d,a,b,k[6],17,-1473231341);b=ff(b,c,d,a,k[7],22,-45705983);
a=ff(a,b,c,d,k[8],7,1770035416);d=ff(d,a,b,c,k[9],12,-1958414417);c=ff(c,d,a,b,k[10],17,-42063);b=ff(b,c,d,a,k[11],22,-1990404162);
a=ff(a,b,c,d,k[12],7,1804603682);d=ff(d,a,b,c,k[13],12,-40341101);c=ff(c,d,a,b,k[14],17,-1502002290);b=ff(b,c,d,a,k[15],22,1236535329);
a=gg(a,b,c,d,k[1],5,-165796510);d=gg(d,a,b,c,k[6],9,-1069501632);c=gg(c,d,a,b,k[11],14,643717713);b=gg(b,c,d,a,k[0],20,-373897302);
a=gg(a,b,c,d,k[5],5,-701558691);d=gg(d,a,b,c,k[10],9,38016083);c=gg(c,d,a,b,k[15],14,-660478335);b=gg(b,c,d,a,k[4],20,-405537848);
a=gg(a,b,c,d,k[9],5,568446438);d=gg(d,a,b,c,k[14],9,-1019803690);c=gg(c,d,a,b,k[3],14,-187363961);b=gg(b,c,d,a,k[8],20,1163531501);
a=gg(a,b,c,d,k[13],5,-1444681467);d=gg(d,a,b,c,k[2],9,-51403784);c=gg(c,d,a,b,k[7],14,1735328473);b=gg(b,c,d,a,k[12],20,-1926607734);
a=hh(a,b,c,d,k[5],4,-378558);d=hh(d,a,b,c,k[8],11,-2022574463);c=hh(c,d,a,b,k[11],16,1839030562);b=hh(b,c,d,a,k[14],23,-35309556);
a=hh(a,b,c,d,k[1],4,-1530992060);d=hh(d,a,b,c,k[4],11,1272893353);c=hh(c,d,a,b,k[7],16,-155497632);b=hh(b,c,d,a,k[10],23,-1094730640);
a=hh(a,b,c,d,k[13],4,681279174);d=hh(d,a,b,c,k[0],11,-358537222);c=hh(c,d,a,b,k[3],16,-722521979);b=hh(b,c,d,a,k[6],23,76029189);
a=hh(a,b,c,d,k[9],4,-640364487);d=hh(d,a,b,c,k[12],11,-421815835);c=hh(c,d,a,b,k[15],16,530742520);b=hh(b,c,d,a,k[2],23,-995338651);
a=ii(a,b,c,d,k[0],6,-198630844);d=ii(d,a,b,c,k[7],10,1126891415);c=ii(c,d,a,b,k[14],15,-1416354905);b=ii(b,c,d,a,k[5],21,-57434055);
a=ii(a,b,c,d,k[12],6,1700485571);d=ii(d,a,b,c,k[3],10,-1894986606);c=ii(c,d,a,b,k[10],15,-1051523);b=ii(b,c,d,a,k[1],21,-2054922799);
a=ii(a,b,c,d,k[8],6,1873313359);d=ii(d,a,b,c,k[15],10,-30611744);c=ii(c,d,a,b,k[6],15,-1560198380);b=ii(b,c,d,a,k[13],21,1309151649);
a=ii(a,b,c,d,k[4],6,-145523070);d=ii(d,a,b,c,k[11],10,-1120210379);c=ii(c,d,a,b,k[2],15,718787259);b=ii(b,c,d,a,k[9],21,-343485551);
x[0]=add32(a,x[0]);x[1]=add32(b,x[1]);x[2]=add32(c,x[2]);x[3]=add32(d,x[3]);}
function cmn(q,a,b,x,s,t){a=add32(add32(a,q),add32(x,t));return add32((a<<s)|(a>>>(32-s)),b);}
function ff(a,b,c,d,x,s,t){return cmn((b&c)|(~b&d),a,b,x,s,t);}
function gg(a,b,c,d,x,s,t){return cmn((b&d)|(c&~d),a,b,x,s,t);}
function hh(a,b,c,d,x,s,t){return cmn(b^c^d,a,b,x,s,t);}
function ii(a,b,c,d,x,s,t){return cmn(c^(b|~d),a,b,x,s,t);}
function md51(s){var n=s.length,state=[1732584193,-271733879,-1732584194,271733878],i;
for(i=64;i<=n;i+=64)md5cycle(state,md5blk(s.substring(i-64,i)));
s=s.substring(i-64);var tail=new Array(16).fill(0);
for(i=0;i<s.length;i++)tail[i>>2]|=s.charCodeAt(i)<<((i%4)<<3);
tail[i>>2]|=0x80<<((i%4)<<3);
if(i>55){md5cycle(state,tail);tail=new Array(16).fill(0);}
tail[14]=n*8;md5cycle(state,tail);return state;}
function md5blk(s){var md5blks=[],i;for(i=0;i<64;i+=4){md5blks[i>>2]=s.charCodeAt(i)+(s.charCodeAt(i+1)<<8)+(s.charCodeAt(i+2)<<16)+(s.charCodeAt(i+3)<<24);}return md5blks;}
function rhex(n){var s='',j;for(j=0;j<4;j++)s+=('0'+((n>>(j*8+4))&0x0F).toString(16)).slice(-1)+('0'+((n>>(j*8))&0x0F).toString(16)).slice(-1);return s;}
function add32(a,b){return (a+b)&0xFFFFFFFF;}
function md5(s){return md51(unescape(encodeURIComponent(s))).map(rhex).join('');}

function ydHttp(opts) {
  return new Promise(function (resolve) {
    var method = (opts.method || 'GET').toLowerCase();
    $httpClient[method]({ url: opts.url, headers: opts.headers || {}, body: opts.body, timeout: 15000, 'auto-cookie': false },
      function (err, resp, data) { resolve({ err: err, status: resp && resp.status, data: data }); });
  });
}
function ydB64decode(s) {
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var out = '', buf = 0, bits = 0;
  for (var i = 0; i < s.length; i++) {
    var v = chars.indexOf(s[i]); if (v < 0) continue;
    buf = (buf << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out += String.fromCharCode((buf >> bits) & 0xFF); }
  }
  return out;
}
function ydHeaderCI(headers, name) {
  for (var k in headers) if (k.toLowerCase() === name) return headers[k];
  return '';
}
// ================= 凭证抓取 =================
function ydCaptureEntry() {
  try {
    var h = $request.headers || {};
    var auth = ydHeaderCI(h, 'authorization');
    if (!auth) {
      var _all = JSON.stringify(h) + ' ' + (typeof $request.body === 'string' ? $request.body : '');
      var _bm = _all.match(/Basic\s+[A-Za-z0-9+/=]{20,}/);
      if (_bm) auth = _bm[0];
    }
    var activityId = ydHeaderCI(h, 'activityid');
    var ua = ydHeaderCI(h, 'user-agent');
    var body = typeof $request.body === 'string' ? tryJson($request.body) : null;
    var deviceToken = body && typeof body.deviceId === 'string' && body.deviceId.length > 40 ? body.deviceId : '';
    var old = tryJson($persistentStore.read('ydyp_cred') || 'null') || {};
    var changed = false;
    if (auth && auth.indexOf('Basic ') === 0 && old.authorization !== auth) { old.authorization = auth; old.saved_at = Date.now(); changed = true; }
    if (activityId && old.activityId !== activityId) { old.activityId = activityId; changed = true; }
    if (deviceToken && old.deviceToken !== deviceToken) { old.deviceToken = deviceToken; changed = true; }
    if (ua && /MCloud|139|mcloud/i.test(ua)) old.ua = ua;
    if (changed) {
      $persistentStore.write(JSON.stringify(old), 'ydyp_cred');
      ydLog('凭证已更新 auth=' + !!old.authorization + ' activityId=' + !!old.activityId + ' deviceToken=' + !!old.deviceToken);
      var lastN = Number($persistentStore.read('ydyp_notify_at') || 0);
      if (old.authorization && Date.now() - lastN > 86400000) {
        $persistentStore.write(String(Date.now()), 'ydyp_notify_at');
        $notification.post('移动云盘签到', '凭证已保存', '之后每天自动签到领云朵');
      }
    }
  } catch (e) { ydLog('抓取异常 ' + e.message); }
}
// ================= 签到 =================
async function ydCronEntry() {
  var cred = tryJson($persistentStore.read('ydyp_cred') || 'null');
  if (!cred || !cred.authorization) {
    return ['云盘：缺少凭证，打开云盘 App 进云朵中心抓取一次'];
  }
  var phone = '';
  var m = ydB64decode(cred.authorization.replace(/^Basic\s+/i, '')).match(/^(?:pc|mobile):(\d{11}):/);
  if (m) phone = m[1];
  var deviceId = cred.deviceId || ydUuid().replace(/-/g, '').toUpperCase();
  if (!cred.deviceId) { cred.deviceId = deviceId; $persistentStore.write(JSON.stringify(cred), 'ydyp_cred'); }
  var pageUrl = YD_MARKET + '/portal/mobilecloud/index.html?path=newsignin&sourceid=' + YD_SOURCE_ID + '&enableShare=1';
  var jwtToken = '';
  function marketHeaders(dev) {
    var h = {
      'Accept': '*/*', 'Referer': pageUrl,
      'appVersion': YD_CLIENT_VERSION + '.0',
      'activityId': cred.activityId || '',
      'jwtToken': jwtToken,
      'Cookie': 'jwtToken=' + jwtToken + '; sensors_stay_time=' + Date.now()
    };
    if (cred.ua) h['User-Agent'] = cred.ua;
    if (dev && cred.deviceToken) {
      h['isDeviceId'] = 'true';
      h['x-requested-with'] = 'com.chinamobile.mcloud';
    } else {
      h['deviceId'] = deviceId;
      h['x-DeviceInfo'] = JSON.stringify({ terminalType: '8', osVersion: '', country: '', language: '', timezone: '', deviceId: deviceId, deviceName: '', appVersion: YD_CLIENT_VERSION, appName: '', netType: 'wifi' });
    }
    return h;
  }
  async function market(path, opts) {
    opts = opts || {};
    var url = YD_MARKET + path + (opts.params ? '?' + Object.keys(opts.params).map(function (k) { return k + '=' + encodeURIComponent(opts.params[k]); }).join('&') : '');
    var headers = marketHeaders(opts.dev);
    if (opts.body) headers['Content-Type'] = 'application/json';
    var r = await ydHttp({ url: url, method: opts.body ? 'POST' : 'GET', headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    return tryJson(r.data) || {};
  }
  // 1. 换 spec token -> jwt
  var spec = await ydHttp({
    url: 'https://orches.yun.139.com/orchestration/auth-rebuild/token/v1.0/querySpecToken',
    method: 'POST',
    headers: { 'Authorization': cred.authorization, 'Content-Type': 'application/json', 'Accept': '*/*' },
    body: JSON.stringify({ account: phone, toSourceId: '001005' })
  });
  var specJson = tryJson(spec.data) || {};
  var specToken = specJson.data && specJson.data.token;
  if (!specToken) throw new Error('凭证可能已过期，请打开云盘 App 刷新（querySpecToken 无 token）');
  var reqId = ydUuid(), ts = String(Date.now());
  var nonce = ydUuid().replace(/-/g, '');
  var sign = md5(YD_SIGN_SECRET + reqId + ts + nonce + YD_SIGN_SECRET);
  var login = await ydHttp({
    url: YD_MARKET + '/ycloud/auth-service/auth/tyrzLogin', method: 'POST',
    headers: {
      'Content-Type': 'application/json', 'Accept': '*/*', 'Origin': YD_MARKET, 'Referer': pageUrl,
      'x-request-id': reqId, 'x-timestamp': ts, 'x-nonce': nonce, 'x-signature': sign,
      'activityid': cred.activityId || '', 'appversion': YD_CLIENT_VERSION + '.0', 'showloading': 'true'
    },
    body: JSON.stringify({ token: specToken, openAccount: 0, marketName: cred.activityId || '', sourceId: YD_SOURCE_ID })
  });
  var loginJson = tryJson(login.data) || {};
  jwtToken = loginJson.result && loginJson.result.token;
  if (!jwtToken) throw new Error('jwt 登录失败：' + (loginJson.msg || loginJson.code || '无响应'));
  ydLog('登录成功');
  var lines = [];
  // 2. 签到
  var info = await market('/market/signin/page/infoV3', { params: { client: 'app' } });
  if (!info || info.code !== 0) throw new Error('查询签到失败：' + ((info && info.msg) || '无响应'));
  function signedToday(result) {
    if (!result) return false;
    if (typeof result.todaySignIn === 'boolean') return result.todaySignIn;
    var today = new Date().getDate();
    var cal = result.cal || [];
    for (var i = 0; i < cal.length; i++) if (cal[i].currentMonth === 1 && Number(cal[i].d) === today) return !!cal[i].s;
    return Number(result.signCount || 0) > 0;
  }
  if (signedToday(info.result)) {
    lines.push('云盘签到☁️ : 今日已签');
  } else {
    var params = { client: 'app' };
    if (cred.deviceToken) params.deviceId = cred.deviceToken;
    var signin = await market('/market/signin/page/startSignIn', { params: params, dev: !!cred.deviceToken });
    var ok = signin && signin.code === 0;
    lines.push(ok ? '云盘签到☁️ : 成功' : '云盘签到❌ : 失败 ' + ((signin && signin.msg) || ''));
    ydLog(lines[lines.length - 1]);
  }
  // 3. 领云朵气泡
  info = await market('/market/signin/page/infoV3', { params: { client: 'app' } });
  var result = (info && info.result) || {};
  var records = result.receiveList || [];
  var claimed = 0;
  for (var i = 0; i < records.length; i++) {
    var rec = records[i];
    var recv = await market('/ycloud/signin/page/receiveV3', {
      dev: !!cred.deviceToken,
      body: { client: 'app', cloudId: rec.recordId, cloudType: rec.cloudType || 0, deviceId: cred.deviceToken || deviceId }
    });
    if (recv && recv.code === 0) claimed += (recv.result && recv.result.receive) || rec.cloudNum || 0;
    else ydLog('云朵领取失败 ' + (rec.cloudNum || 0) + '朵：' + ((recv && recv.msg) || (recv && recv.code)));
    await sleep(300);
  }
  // 4. 任务中心点击型任务
  var taskResp = await market('/ycloud/signin/task/taskListV3', { body: { marketname: 'sign_in_3', client: 1, clientVersion: YD_CLIENT_VERSION } });
  var tasks = (taskResp && taskResp.code === 0 && Array.isArray(taskResp.result)) ? taskResp.result : [];
  var doneTasks = 0;
  for (var j = 0; j < tasks.length; j++) {
    var t = tasks[j];
    if (t.state === 'FINISH') continue;
    var steps = t.stepTypeSet || [];
    if (steps.indexOf('click') < 0 && [434, 585, 319].indexOf(t.id) < 0) continue;
    var clicks = t.id === 319 ? 3 : 1;
    for (var c = 0; c < clicks; c++) {
      var cr = await market('/ycloud/signin/task/click', { params: { key: 'task', id: t.id } });
      if (cr && cr.code === 0 && c === 0) { doneTasks++; ydLog('任务完成：' + String(t.name || t.id).replace(/<[^>]+>/g, '')); }
      await sleep(200);
    }
  }
  if (doneTasks) {
    await sleep(1000);
    info = await market('/market/signin/page/infoV3', { params: { client: 'app' } });
    result = (info && info.result) || result;
    records = result.receiveList || [];
    for (var k = 0; k < records.length; k++) {
      var rec2 = records[k];
      var recv2 = await market('/ycloud/signin/page/receiveV3', {
        dev: !!cred.deviceToken,
        body: { client: 'app', cloudId: rec2.recordId, cloudType: rec2.cloudType || 0, deviceId: cred.deviceToken || deviceId }
      });
      if (recv2 && recv2.code === 0) claimed += (recv2.result && recv2.result.receive) || rec2.cloudNum || 0;
      await sleep(300);
    }
    info = await market('/market/signin/page/infoV3', { params: { client: 'app' } });
    result = (info && info.result) || result;
  }
  lines.push('云朵余额☁️ : +' + claimed + ' · 当前 ' + (result.total || 0) + (result.toReceive ? ' · 待领 ' + result.toReceive : ''));
  if (doneTasks) lines.push('云盘任务☁️ : 完成 ' + doneTasks + ' 个');
  return lines;
}

// ========================= 12点秒杀 =========================
// 签到有礼 markSeckill：校时、查场次、资格=当日签到，等到开抢提前0.4秒出手，
// 最多6发，库存0/终态停手。由脚本名含「秒杀」的 cron 入口触发（11:59）。
async function seckillEntry() {
  var cred = null;
  try { cred = JSON.parse($persistentStore.read('cmcc_cred') || 'null'); } catch (e) { cred = null; }
  if (!cred || !cred.token) { $notification.post('中国移动秒杀', '缺少凭证', '打开 App 签到页刷新凭证'); return; }
  var session = createSession();
  var actUrl = BASE + '/qwhdhub/qwhdmark/' + ACTIVITY_ID + '?channelId=' + CHANNEL_ID;
  var loginRes = await ssoLogin(session, cred, actUrl);
  var headers = {
    'accept': 'application/json, text/plain, */*',
    'content-type': 'application/json',
    'origin': BASE, 'referer': loginRes.referer,
    'login-check': '1', 'x-requested-with': 'XMLHttpRequest'
  };
  async function api(path, body) {
    var r = await session.post({ url: BASE + '/qwhdhub/api/mark/markSeckill' + path, headers: Object.assign({}, headers), body: JSON.stringify(body || {}) });
    return tryJson(r.data) || {};
  }
  var sys = await api('/sysTime');
  var srvMs = sys.data && sys.data.sysTime;
  if (typeof srvMs !== 'number') srvMs = Date.now();
  var offset = srvMs - Date.now();
  log('秒杀校时：服务器偏移 ' + Math.round(offset) + 'ms');
  async function zones(quiet) {
    var resp = await api('/secConfig');
    var skd = resp.data && resp.data.secKillData;
    var list = (skd && Array.isArray(skd.secKillZones)) ? skd.secKillZones : [];
    if (!list.length && !quiet) log('秒杀 secConfig 原始返回 code=' + resp.code + ' msg=' + (resp.msg || '') + ' dataKeys=' + (resp.data ? Object.keys(resp.data).join(',') : '无'));
    return list;
  }
  var zs = await zones();
  // secConfig 可能 12:00 开抢才下发场次：11:59 查不到不退出，轮询等到 12:01 还没有才判定无活动
  if (!zs.length) {
    var noon = new Date(); noon.setHours(12, 0, 0, 0);
    var deadline = noon.getTime() + 60000 - offset;
    if (deadline - Date.now() > 150000) {
      log('秒杀：距 12 点开抢太远（手动提前触发），本次退出，cron 11:59 会自动跑');
      return;
    }
    if (Date.now() < deadline) {
      log('秒杀：暂无场次，等 12 点下发后重查（轮询到 12:01）');
      var wakeAt = noon.getTime() - 5000 - offset;
      if (wakeAt > Date.now()) await sleep(wakeAt - Date.now());
      while (!zs.length && Date.now() < deadline) {
        zs = await zones(true);
        if (!zs.length) await sleep(1500);
      }
      if (zs.length) log('秒杀：12 点后场次已下发，共 ' + zs.length + ' 场');
    }
  }
  if (!zs.length) { log('秒杀：无场次（活动未配置/已结束）'); return; }
  var nowSrv = Date.now() + offset;
  var zone = null, active = false;
  for (var i = 0; i < zs.length; i++) {
    if (Number(zs[i].startTime) <= nowSrv && nowSrv <= Number(zs[i].endTime)) { zone = zs[i]; active = true; break; }
  }
  if (!zone) {
    var upcoming = zs.filter(function (z) { return Number(z.startTime) > nowSrv; })
      .sort(function (a, b) { return Number(a.startTime) - Number(b.startTime); });
    zone = upcoming[0] || null;
  }
  if (!zone) { log('秒杀：场次全部结束'); return; }
  var prize = zone.prize || {};
  log('秒杀场次：' + prize.name + ' 开抢 ' + new Date(Number(zone.startTime)).toLocaleTimeString() + ' 库存 ' + prize.leaveStock);
  if (String(prize.status) === '1') { $notification.post('中国移动秒杀', '今日已抢到', prize.name); return; }
  if (Number(prize.leaveStock) === 0) { log('秒杀：库存已抢完，不出手'); return; }
  var today = await api('/todayMarkStatus');
  if (!today.data || today.data.markStatus !== 'marked') {
    log('秒杀：今日未签到，先补签');
    var d = new Date();
    var ymd = '' + d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2);
    await session.post({ url: BASE + '/qwhdhub/api/mark/mark31/domark', headers: Object.assign({}, headers), body: JSON.stringify({ date: ymd }) });
    today = await api('/todayMarkStatus');
    if (!today.data || today.data.markStatus !== 'marked') {
      $notification.post('中国移动秒杀', '资格缺失', '当日未签到且补签失败');
      return;
    }
  }
  if (!active) {
    var waitMs = Number(zone.startTime) - offset - 400 - Date.now();
    if (waitMs > 120000) { log('秒杀：距开抢超过2分钟，cron 应在11:59触发，本次退出'); return; }
    if (waitMs > 0) { log('秒杀：等待 ' + Math.round(waitMs / 1000) + ' 秒到开抢'); await sleep(waitMs); }
  }
  var STOP = { PRIZE_NO_STOCK: '券已抢完', ZONE_TODAY_COMPLETE: '今日已中奖', PRIZE_LIMIT_DAY: '当日次数用完', PRIZE_LIMIT_MONTH: '当月次数用完', PRIZE_RESTRIC_LIMIT: '活动次数上限', WORK_ORDER_RESTRIC_LIMIT: '风控限流' };
  var lastStock = Date.now();
  for (var attempt = 1; attempt <= 6; attempt++) {
    if (Date.now() + offset > Number(zone.endTime)) break;
    var resp = await api('/redeem', { secId: String(zone.id), prizeId: String(prize.id) });
    log('秒杀第' + attempt + '发：' + resp.code + ' ' + (resp.status || '') + ' ' + (resp.msg || ''));
    if (resp.code === 'SUCCESS') {
      $notification.post('中国移动秒杀成功', prize.name, '去 App「我的奖品」核销');
      return;
    }
    if (STOP[resp.status]) {
      if (resp.status === 'ZONE_TODAY_COMPLETE') $notification.post('中国移动秒杀', '今日已抢到', prize.name);
      else log('秒杀停手：' + STOP[resp.status]);
      return;
    }
    if (Date.now() - lastStock >= 2000) {
      lastStock = Date.now();
      var zs2 = await zones();
      var z2 = zs2.filter(function (z) { return String(z.id) === String(zone.id); })[0];
      var stock = z2 && z2.prize ? Number(z2.prize.leaveStock) : null;
      log('秒杀库存核对：' + stock);
      if (stock === 0) { log('秒杀：库存抢完停手'); return; }
    }
    await sleep(resp.status === 'NOT_TIME_IN' ? 50 : 350);
  }
  log('秒杀：6发未中');
}

// ========================= 周六抽奖入口 =========================
// 主签到 cron 在 11:01，周六抽奖 12 点才开，单独入口由周六 12:03 cron 触发（脚本名含「抽奖」）。
async function lotteryEntry() {
  var cred = tryJson($persistentStore.read('cmcc_cred') || 'null');
  if (!cred || !cred.token) {
    $notification.post('中国移动周六抽奖', '缺少凭证', '打开 App 签到页刷新凭证');
    return;
  }
  log('周六抽奖开始，随机延迟后执行');
  await sleep(randInt(0, 30) * 1000);
  var lines = await runSaturday(cred);
  lines.forEach(function (l) { log(l); });
  $notification.post('中国移动周六抽奖', '执行完成', lines.join('\n'));
  log('通知已发送');
}

// ========================= 入口分发 =========================
// 优先 argument（手动触发时 $script.name 不带配置名，实测 2027-01-02），脚本名作兜底
var ENTRY_ARG = (typeof $argument === 'string') ? $argument : '';
var ENTRY_NAME = (typeof $script !== 'undefined' && $script) ? String($script.name || '') : '';
if (typeof $request !== 'undefined' && $request) {
  captureEntry();
} else if (ENTRY_ARG === 'lottery' || ENTRY_NAME.indexOf('抽奖') >= 0) {
  lotteryEntry().then(function () { $done(); }, function (e) {
    log('周六抽奖失败：' + (e && e.message));
    $notification.post('中国移动周六抽奖失败', '执行失败', String((e && e.message) || e));
    $done();
  });
} else if (ENTRY_ARG === 'seckill' || ENTRY_NAME.indexOf('秒杀') >= 0) {
  seckillEntry().then(function () { $done(); }, function (e) {
    log('秒杀失败：' + (e && e.message));
    $notification.post('中国移动秒杀失败', '执行失败', String((e && e.message) || e));
    $done();
  });
} else {
  cronEntry().then(function () { $done(); }, function (e) {
    log('失败：' + (e && e.message));
    $notification.post('中国移动签到失败', '执行失败', String((e && e.message) || e));
    $done();
  });
}
