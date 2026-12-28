# Loon 插件

自用 Loon 插件合集，导入时自选策略组。

## 插件列表

### Telegram访问增强_媒体加速Pro版

Telegram 域名、Web DC 入口、MTProto IP 段与 ASN 分流，图片视频走所选策略。

导入链接（在 Loon「配置 → 插件 → +」里粘贴）：

```
https://raw.githubusercontent.com/zgdxcm/loon-plugins/main/Telegram_Media_Pro.lpx
```

导入时选择要走的策略组（建议选延迟最低、带宽好的节点组），之后可在插件设置里随时改选。

### 特来电签到与CK自动刷新

特来电小程序每日签到，自动捕获并刷新登录态（原作者 TG@ZenMoFiShi，QX 版改 Loon 版）。导入后先在小程序「我的 → 签到」选好奖品并开始打卡，再进入签到页一次完成 CK 捕获，之后每天 08:25 自动签到。需要 MitM 开启且证书已信任。

导入链接：

```
https://raw.githubusercontent.com/zgdxcm/loon-plugins/main/Teld_CheckIn.lpx
```

### 茉莉奶白

茉莉奶白小程序每日自动签到，天数阶梯奖励自动发放并核对进度，活动 ID 按月自动获取，登录态自动捕获与刷新（原作者 TG@ZenMoFiShi，QX 版改 Loon 版）。导入后打开小程序一次完成 CK 捕获，之后每天 08:25、12:25、20:25 自动签到并校验 CK。需要 MitM 开启且证书已信任。

导入链接：

```
https://raw.githubusercontent.com/zgdxcm/loon-plugins/main/Mlnb_CheckIn.lpx
```

### 中国移动签到

中国移动「签到有礼」每日自动签到并领取可领奖励，自动捕获活动 CK、App 登录凭证与自动登录模板，CK 失效时自动刷新（原作者 TG@ZenMoFiShi，QX 版改 Loon 版）。导入后打开中国移动 App → 我的 → 签到有礼，进入签到页一次完成 CK 捕获，之后每天 08:05 自动签到。需要 MitM 开启且证书已信任。

导入链接：

```
https://raw.githubusercontent.com/zgdxcm/loon-plugins/main/Cmcc_Sign.lpx
```

### WeTalk 每日签到与视频奖励

WeTalk 每日自动签到 + 5 次视频奖励，支持多账号，自动捕获 CK 与邀请码，被风控的账号自动切直连（原作者 TG@ZenMoFiShi，QX 版改 Loon 版）。导入后打开 WeTalk「我的」页等待余额加载完成 CK 捕获，之后每天 08:55 自动执行；插件参数可填出口策略组名或 DIRECT，留空走默认路由。需要 MitM 开启且证书已信任。

导入链接：

```
https://raw.githubusercontent.com/zgdxcm/loon-plugins/main/WeTalk_CheckIn.lpx
```

### PingMe 每日签到与视频奖励

PingMe 每日自动签到 + 5 次视频奖励，支持多账号，自动捕获 CK 与邀请码，被风控的账号自动切直连（原作者 TG@ZenMoFiShi，QX 版改 Loon 版）。导入后打开 PingMe「我的」页等待余额加载完成 CK 捕获，之后每天 08:25 自动执行；插件参数可填出口策略组名或 DIRECT，留空走默认路由。需要 MitM 开启且证书已信任。

导入链接：

```
https://raw.githubusercontent.com/zgdxcm/loon-plugins/main/PingMe_CheckIn.lpx
```

### PingMe&WeTalk（整合版）

PingMe 与 WeTalk 签到整合为一个插件：两个任务开关、两个 token 捕获开关（默认关，抓 CK 时打开）、各自的定时（默认 PM 每天 08:00/20:00、WT 每天 08:30/20:30，可在插件设置里改），出口走插件 PROXY 策略导入时自选。脚本与单独版共用，已用单独版抓过 CK 的不用重新抓；不要与单独版同时启用，避免重复定时。需要 MitM 开启且证书已信任。

导入链接：

```
https://raw.githubusercontent.com/zgdxcm/loon-plugins/main/PingMe_WeTalk.lpx
```

### NS论坛签到

NodeSeek 论坛每日自动签到领鸡腿，默认固定 5 个、插件设置里可切换随机（原作者 Sliverkiss，本地脚本整合为插件）。导入时 PROXY 策略选能通论坛的策略组，登录论坛点击个人名称查看名片信息完成 token 捕获，支持多账号，之后每天 08:00 自动签到并查询鸡腿总数，定时可在插件设置里改；存储 key 与原脚本相同，已抓的 token 不用重抓；不要与本地脚本同时启用。需要 MitM 开启且证书已信任。

导入链接：

```
https://raw.githubusercontent.com/zgdxcm/loon-plugins/main/NodeSeek_CheckIn.lpx
```

### 黑料不打烊净化

黑料不打烊（heiliao / hlwxx / hlcx / hlwj / 97baoliao）去广告（原作者 TG@ZenMoFiShi，QX 重写改 Loon 插件）：关闭 SSP 广告层与广告 SDK，清空信息流/详情页/悬浮轮播广告与弹窗，清空播放器前后贴与暂停广告，屏蔽统计与广告埋点。需要 MitM 开启且证书已信任。

导入链接：

```
https://raw.githubusercontent.com/zgdxcm/loon-plugins/main/Hlwxx_Remove_Ads.lpx
```

### Loon资源解析器

mc2u 资源解析器修改版（parser 类型，需 Loon 3.5.1(998)+）：在原有前后缀、去除 Emoji、正则命名、正则排序、正则过滤、TLS 指纹等功能基础上，新增「添加旗帜」开关（默认开），按节点名称关键词在开头添加国家/地区旗帜，台湾使用 🇨🇳，已有旗帜会替换为匹配结果；导入后到订阅管理界面为订阅配置解析器。

导入链接：

```
https://raw.githubusercontent.com/zgdxcm/loon-plugins/main/Loon_Resource_Parser.lpx
```

### GitHub429错误

给 github.com 与 *.githubusercontent.com 的请求设置 `Accept-Language: en-us`，避免 GitHub 返回 429 错误（原作者 chaoscard）。需要 MitM 开启且证书已信任。

导入链接：

```
https://raw.githubusercontent.com/zgdxcm/loon-plugins/main/GitHub_429.lpx
```
