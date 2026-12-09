---
title: "GitHub Copilot 网络设置 2026：VS Code、JetBrains 代理与连接失败排查"
h1: "GitHub Copilot 网络设置：编辑器设置、证书与排查"
description: "2026 最新实战长文：围绕「GitHub Copilot 网络设置 2026：VS Code、JetBrains 代理与连接失败排查」拆解核心原理、实操步骤与避坑细节，并结合光年梯、极连云、快狸、速界、边缘节点、可信云 6 家精选专线给出选型建议。"
updated: "2026-12-09"
---

## 先说结论：代理要设在编辑器这一层，或者直接上 TUN

前前后后帮十来个后端、前端和做独立开发的朋友调过 GitHub Copilot 的网络，我发现大伙栽跟头的原因几乎一模一样：**浏览器明明能秒开 Google 和 GitHub，一回到 VS Code 或 IntelliJ IDEA 里，Copilot 右下角的小图标就开始无限转圈，要么直接甩给你一个 `ETIMEDOUT` 或 `SELF_SIGNED_CERT_IN_CHAIN`。**

很多人第一反应是“是不是梯子节点炸了”，于是挨个切节点、测延迟、重启代理软件，折腾一小时还是不行。其实问题往往不出在节点本身，而是**代理根本没作用到编辑器干活的那个进程上**。

先把最核心的结论摆在最前面，省得你走弯路：

1. **浏览器和编辑器是两套网络栈**：你在 Windows 或 macOS 里点开“系统代理”，Chrome、Edge 会乖乖听话，但 VS Code 底层的 Electron / Node.js 扩展宿主进程、JetBrains 系 IDE 的 JVM 运行时、Copilot 拉起来的独立 `copilot-agent` 语言服务器进程，以及终端里的 `gh copilot`，经常各自为政。要么需要**在编辑器这一层单独指定代理**，要么直接开代理客户端的 **[TUN 虚拟网卡模式](/wiki/tun-mode/)**，从系统底层把所有进程的流量统一兜住。
2. **Remote-SSH 和 WSL2 是高频翻车重灾区**：只要你用了 VS Code 的 Remote-SSH 连远端开发机，或者用 WSL2 跑项目，Copilot 插件实际运行在**远端/子系统**里，此时在远程配置里填 `127.0.0.1:7897` 指向的是远端服务器自己，而不是你桌面上的代理软件。
3. **公司内网报错多半不是连不上，而是证书被拦截**：只要报 `unable to verify the first certificate` 或 `SELF_SIGNED_CERT_IN_CHAIN`，九成九是公司防火墙在做 HTTPS 解密审计，需要把公司根证书喂给 Node.js 或 IDE，而不是乱换节点。

如果你目前还没定好给写代码专用的线路，只是想找一条低延迟、长连接不断流的稳定专线直接开工，可以先瞄一眼全站实测排在前两位的选择：纯写代码、流量需求不大（每月几十 GB 就够），第 1 名[光年梯](/reviews/guangnianti/)的限时年付小包（¥89/年·每月 50GB，叠优惠码 `GNT80` 更便宜）和主力月付（¥18/月·120GB）综合性价比最高；如果你在公司电脑、家里台式机、MacBook、WSL 和手机之间多端切换，第 2 名[极连云](/reviews/jilianyun/)（不限在线设备数，有 ¥96/年·60GB/月小包，还有 当前收录中唯一的 ¥399/600GB 不限时按量包）非常适合当长期写代码专车。后面我会把包括[快狸](/reviews/kuaili/)、[速界](/reviews/sujie/)、[边缘节点](/reviews/edgenova/)、[可信云](/reviews/kexinyun/)在内的 6 家精选梯子优缺点和单价逐一算清楚。

---

## Copilot 到底在连哪些地方？先摸清流量去向

调任何网络问题之前，先搞清楚程序到底往哪里发包。GitHub Copilot 并不是只连一个 `github.com` 就完事了，它在后台同时维持着至少四条链路，任何一条被分流规则误伤成直连或者扔去了慢节点，体感都会变成“登录成功了但补全不出词”，或者“行内补全能出但 Copilot Chat 一直卡死”。

| 流量类型 | 核心域名与匹配特征 | 具体干什么用 | 分流规则建议 |
| :--- | :--- | :--- | :--- |
| **登录与账号鉴权** | `github.com`、`api.github.com` | OAuth 授权登录、检查账号是否有 Copilot Pro / Business / Enterprise 订阅权限 | 必须走稳定代理，且与下面推理域名同节点或同地区 |
| **代码补全与 Chat 推理** | `api.githubcopilot.com`、`copilot-proxy.githubusercontent.com`、`*.githubcopilot.com` | 实时发送光标上下文、拉取行内代码建议、Copilot Chat 流式输出（SSE 长连接） | **核心中的核心**，必须走低丢包专线节点，严禁直连 |
| **模型配置与遥测** | `copilot-telemetry.githubusercontent.com`、`origin-tracker.githubusercontent.com`、`default.exp-tas.com` | 拉取可用模型列表（如 GPT / Claude 切换）、实验特性开关与遥测上报 | 建议同走代理；若 `default.exp-tas.com` 被屏蔽可能导致可选模型列表刷不出来 |
| **插件下载与更新** | `marketplace.visualstudio.com`、`*.vsassets.io`、`plugins.jetbrains.com` | 安装或更新 Copilot / Copilot Chat 扩展及语言服务二进制文件 | 建议走代理，避免版本过旧导致协议握手失败 |

这里面最坑的一个点是**国内很多开源分流规则把 `github.com` 放进了代理，却把部分 `githubusercontent.com` 或微软域名（`default.exp-tas.com`）丢进了直连（DIRECT）**，甚至有些规则把 `*.microsoft.com` 全局直连。我帮一个写 Go 的同事排查过一次：他能正常完成 GitHub 登录，右下角 Copilot 图标也是亮着的，可每次打开 Copilot Chat 面板选模型就报错。打开 Clash 连接日志一看，`api.github.com` 走了日本专线，`default.exp-tas.com` 和部分 `githubcopilot.com` 流量居然走了本地宽带直连，直接超时。

如果你用的是 [Clash Verge Rev](/clients/clash-verge-rev/)、Mihomo 内核或者 [Sing-box](/clients/sing-box/)，建议在自己的覆写规则（Rules）最前面加上一段兜底规则，强制把 Copilot 全家桶收归到同一个手动策略组（假设你的策略组叫 `AI工具` 或 `Proxy`）：

```yaml
# 建议加在 rules 列表靠前位置，优先级高于泛用的 Microsoft / GitHub 规则
rules:
  - DOMAIN-SUFFIX,githubcopilot.com,AI工具
  - DOMAIN-SUFFIX,github.com,AI工具
  - DOMAIN-SUFFIX,githubusercontent.com,AI工具
  - DOMAIN,copilot-proxy.githubusercontent.com,AI工具
  - DOMAIN,default.exp-tas.com,AI工具
  - DOMAIN,origin-tracker.githubusercontent.com,AI工具
```

> [!TIP]
> 注意策略组不要挂 `url-test`（自动测速切节点）。写代码补全不怕延迟高几十毫秒，最怕每过 15 分钟客户端悄悄切一次节点，把长连接和 TLS 会话断掉。选一个延迟在 50ms~150ms 之间、晚高峰稳的日本、新加坡、台湾或低抖动香港 [IEPL 专线](/network/iepl/)手动固定下来即可。

---

## VS Code 里的设置：本地、WSL2 与 Remote-SSH 三种情况分开看

VS Code 是目前用 Copilot 人最多的编辑器，也是代理逻辑最容易让人迷惑的一个。它本身基于 Electron，界面跑在渲染进程，插件跑在独立的 Node.js Extension Host 进程，底层请求又分别用过 Node 原生 `https`、Electron `net` 模块以及 Chromium 网络栈。

### 1. 纯本地环境（Windows / macOS 直接写本地代码）

如果你平时直接在本机打开文件夹写代码，先把代理软件跑起来，记下本地混合端口或 HTTP 端口（以当前主流客户端为例：[Clash Verge Rev](/clients/clash-verge-rev/) 默认通常是 `7897`，老版 Clash 是 `7890`，[v2rayN](/clients/v2rayn/) 默认 HTTP 端口是 `10809`、SOCKS 是 `10808`）。

在 VS Code 里按 `Ctrl + ,`（macOS 为 `Cmd + ,`）打开设置，或者直接点右上角“打开设置 (JSON)”图标，编辑 `settings.json` 加入以下配置：

```json
{
  "http.proxy": "http://127.0.0.1:7897",
  "http.proxySupport": "override",
  "http.proxyStrictSSL": true,
  "http.systemCertificates": true
}
```

逐个解释一下这四个参数为什么这么填，免得你改错：

- **`http.proxy`**：务必写 **`http://` 开头**，哪怕你的代理端口支持混合协议（Mixed Port），也写 `http://127.0.0.1:端口号` 而不要优先写 `socks5://`。Copilot 插件内置的 Node.js fetch 客户端对 HTTP CONNECT 代理兼容性最好，写 `socks5://` 在部分版本和带认证场景下会莫名其妙握手失败。
- **`http.proxySupport`**：这是最关键的开关。VS Code 默认值是 `"override"`，它的含义是“强制用 VS Code 的网络层设置覆盖底层 Node 扩展默认行为”。如果你之前手动改成了 `"off"`，就算你系统开了全局代理、环境里配了 `HTTPS_PROXY`，VS Code 也会直接无视；反过来，如果你开了 **TUN 模式**，把 `http.proxy` 留空并把 `http.proxySupport` 保持 `"override"` 或 `"on"` 即可（千万别在 TUN 下又填一个错的 `http.proxy`，否则流量全撞死在不存在的端口上）。
- **`http.proxyStrictSSL`**：正常个人电脑保持 `true`。只有当你在公司内网怀疑证书校验失败、需要临时定位是不是证书问题时，才可以短暂改成 `false` 验证一下，验证完再通过导证书恢复成 `true`。
- **`http.systemCertificates`**：保持 `true`，让 VS Code 读取操作系统里已经信任的根证书（包括公司 IT 下发的企业根证书）。

改完 `settings.json` 后，**不要只按 `Reload Window`，建议彻底关掉所有 VS Code 窗口再重新打开**，因为部分子进程和环境变量只在冷启动时加载。

### 2. WSL2 环境下怎么让 Copilot 走通

很多在 Windows 上写后端的同学都把代码放在 WSL2（Ubuntu）里，用 VS Code 的 WSL 扩展打开目录。这时候**你的 Copilot 插件实际上运行在 WSL2 的 Linux 子系统内部**！

在旧版 WSL2 默认 NAT 模式下，Linux 子系统里的 `127.0.0.1` 指的是 WSL2 自己，不是你的 Windows 宿主机。所以你在 `settings.json` 里写 `http://127.0.0.1:7897`，WSL2 里的 Extension Host 去连自己的 `7897` 端口，必然报 `ECONNREFUSED`。

2026 年在 Windows 11 上解决 WSL2 代理最舒服的方法有两个：

**做法 A（最推荐）：直接开启 WSL2 镜像网络模式（Mirrored Mode）+ 代理软件开 TUN**
在 Windows 用户目录 `C:\Users\你的用户名\.wslconfig` 里写入：

```ini
[wsl2]
networkingMode=mirrored
dnsTunneling=true
autoProxy=true
```

然后打开 PowerShell 执行 `wsl --shutdown` 重启子系统。开启镜像模式后，WSL2 和 Windows 共享回环地址，子系统里访问 `127.0.0.1:7897` 就能直接打通 Windows 的代理软件；再打开代理客户端的“允许局域网连接（Allow LAN）”或直接开 TUN 模式，Copilot 在 WSL2 里就跟在原生 Linux 上一样丝滑。

**做法 B（如果不便改 `.wslconfig`）：把 Copilot 插件强制拉回本地 UI 端运行，或者查宿主机 IP**
在 VS Code 的 `settings.json` 里加一句，告诉 VS Code 别把 Copilot 塞进远端 Linux 里跑（注意：代码上下文仍由本地通过通道读取，极少数涉及远端终端的 Agent 能力可能受限，但行内补全和普通 Chat 没问题）：

```json
{
  "remote.extensionKind": {
    "GitHub.copilot": ["ui"],
    "GitHub.copilot-chat": ["ui"]
  }
}
```

### 3. Remote-SSH 连远端 Linux 开发机（公司内网跳板机/云服务器）

如果远端机器是一台独立的内网服务器或云主机，情况跟 WSL2 一样：Copilot 跑在远端服务器上，而那台服务器大概率既没有梯子，也不能直接出公网连 `api.githubcopilot.com`。

最干净、不需要在服务器上部署任何代理客户端、也不用开公网端口的做法，是利用 **SSH 反向端口转发（RemoteForward）**。打开你本机的 `~/.ssh/config`，找到那台开发机的配置，加上一行 `RemoteForward`：

```text
Host dev-server
    HostName 192.168.10.50
    User dev
    RemoteForward 7897 127.0.0.1:7897
```

意思是你每次用 VS Code Remote-SSH 连上 `dev-server` 时，SSH 顺便在远端服务器上开一个 `127.0.0.1:7897`，并把所有发往这个端口的流量通过加密的 SSH 隧道倒灌回你本机桌面上的 `127.0.0.1:7897` 代理软件。

接着，在 VS Code 的 **Remote（远端标签页）`settings.json`** 里填上：

```json
{
  "http.proxy": "http://127.0.0.1:7897",
  "http.proxySupport": "override"
}
```

这样既安全（端口只监听远端回环地址，别人连不上你的代理），又不用折腾远端服务器防火墙，公司和家里切网络也能跟着你本机的梯子一起走。

---

## JetBrains 系 IDE 里的设置（IDEA / PyCharm / WebStorm / GoLand）

写 Java、Python、Go 的朋友主力还是 JetBrains 全家桶。相比 VS Code，JetBrains 的代理设置界面直观得多，但底层有个隐藏坑：**IDE 界面走的是 JVM 网络栈，而 Copilot 插件在后台拉起的实际上是一个 Node.js 进程（`copilot-agent` / language server）**。这就解释了为什么很多人“明明在 IDEA 里点了 Check connection 成功，Copilot 插件却还是连不上”。

### 标准配置步骤

1. 打开 IDE 设置：`File -> Settings`（Windows/Linux）或 `PyCharm / IntelliJ IDEA -> Settings`（macOS，快捷键 `Cmd + ,`）。
2. 定位到：`Appearance & Behavior -> System Settings -> HTTP Proxy`。
3. 选中 **`Manual proxy configuration`**（手动配置代理）。
   - **强烈建议不要选 `Auto-detect proxy settings`**：自动检测会去读取系统 PAC 脚本或 WPAD，遇到 Clash 或企业内网复杂规则时经常解析失败或者卡死几十秒才超时。
4. 协议类型选择 **`HTTP`**（优先选 HTTP，不要先选 SOCKS）：
   - `Host name`：`127.0.0.1`
   - `Port number`：填你的代理客户端 HTTP/混合端口（例如 Clash Verge Rev 的 `7897`，v2rayN 的 `10809`）。
   - `No proxy for`：建议填上 `localhost, 127.0.0.1, *.local, 10.0.0.0/8, 192.168.0.0/16`，防止本地调试接口、Maven 私服或公司内网 GitLab 被送进代理。
5. 点下方的 **`Check connection`** 按钮，在弹出框输入 `https://api.githubcopilot.com` 点 OK。如果提示 `Connection successful`（或者返回 400/404 而不是超时/SSL 错误），说明 IDE 到 Copilot 接口的 TCP/TLS 链路通了；如果这里直接超时，先回头检查代理客户端到底开没开、端口对不对。
6. 点 `Apply` -> `OK`，**完整退出 JetBrains IDE 后重新启动**。

### 如果 Check connection 通了，Copilot 依然报错怎么办？

如果 IDE 自带测试通了，插件还是连不上，八成是这三种情况之一：

- **你选了 SOCKS5 且代理带了认证，或者 Copilot 子进程不认 SOCKS**：把 JetBrains 里的代理从 `SOCKS` 改成 `HTTP`，立刻见效的案例非常多。
- **Copilot 插件自身还读取系统环境变量**：在 Windows 系统环境变量或 macOS `launchctl` 里如果残存了旧的 `HTTP_PROXY=http://127.0.0.1:7890`（比如半年前卸载掉的老客户端端口），子进程会优先读那个死端口！把系统环境变量里失效的代理变量删干净再重启 IDE。
- **JVM 没信任公司根证书**：如果是公司内网电脑，除了给系统装证书，还需要在 JetBrains 里进 `Tools -> Server Certificates` 勾选 `Accept non-trusted certificates automatically`（仅限明确在公司受控内网时排查），或者用 Java 的 `keytool` 把公司根证书导入 IDE 自带的 JBR `cacerts` 信任库。

---

## TUN 模式：一次覆盖所有编辑器与终端的省事方案

上面讲了半天 VS Code 的 JSON、WSL2 的 `.wslconfig`、JetBrains 的 HTTP Proxy，如果你觉得“我电脑上装了 VS Code、PyCharm、Cursor、终端还要跑 `gh copilot` 和 `git push`、时不时还要 `npm install`，难道每个工具都要填一遍 `127.0.0.1:7897` 吗？”——答案当然是否定的，这正是 **[TUN 模式](/wiki/tun-mode/)** 存在的意义。

### 系统代理 vs TUN 模式，到底差在哪？

你可以把**系统代理（System Proxy）**理解成“在门口贴一张告示牌，写着出国请走 7897 端口”。Chrome、Edge 这种乖学生每次出门都会抬头看一眼告示牌；但 Node.js 脚本、Java 程序、Go 编译的 CLI、Python `requests` 库、Git、Docker 以及很多 IDE 的语言服务器根本不看这张告示牌，它们直接往外冲，撞在墙上超时。

而 **TUN 模式（虚拟网卡模式）** 是在你的操作系统网络层直接插了一张虚拟网卡，接管整台电脑的默认路由（或者劫持所有非局域网 IP 段）。不管你是浏览器、VS Code Extension Host、JetBrains 的 Node sidecar、PowerShell 里的 `curl`，还是 WSL2 里的编译器，**只要数据包离开本机网卡，就会先经过 TUN 驱动进入代理客户端的内核，由分流规则决定它是直连还是走专线**。你不需要在任何编辑器里填一行代理设置。

### 怎么安全开启 TUN 模式（以 Clash Verge Rev / v2rayN 为例）

在 [Clash Verge Rev](/clients/clash-verge-rev/) 里：
1. 确保安装了系统服务（Service Mode，右侧地球图标或设置里的“服务模式”显示为绿色运行中；Windows 上需要一次管理员权限授权，macOS 上输入一次开机密码）。
2. 在主界面直接打开 **`TUN 模式`（TUN Mode）** 开关。
3. 进入设置检查一下 TUN 堆栈：Windows 推荐 `System` 或 `Mixed`，macOS 推荐 `gvisor` 或 `Mixed`，打开“自动设置系统 DNS”或开启 Fake-IP 模式。
4. **把编辑器里的手动代理删掉！** 把 VS Code 的 `http.proxy` 删掉（或留空），把 JetBrains 的 `HTTP Proxy` 改回 `No proxy`。这一步很多人容易忘——开着 TUN 又手填一个过期的端口，流量照样不通。

在 [v2rayN](/clients/v2rayn/) 里同理，底部状态栏把路由选成“自动配置系统代理”旁边的 **开启 Tun**（v2rayN 会自动提权拉起 sing-box 核心跑虚拟网卡）。

### 什么时候不该开 TUN 模式？

TUN 模式虽然省心，但有两类环境我**不建议开**：

1. **同时连着公司办公 VPN（Cisco AnyConnect、GlobalProtect、WireGuard、深信服 EasyConnect 等）**：两套虚拟网卡会在系统里抢默认路由表和 DNS。常见惨状是一开 TUN，公司内网 GitLab、OA、测试库全断；一关 TUN，Copilot 又断。这种机器老老实实用**“系统代理 + 编辑器手动填 HTTP 代理 + `No proxy` 排除内网网段”**，各走各的道，互不打架。
2. **电脑上跑着本地虚拟机桥接网络或复杂 Docker 宿主机网络调试**：如果你不熟悉路由表和 Fake-IP 冲突，遇到容器互访异常时排查起来很头疼，用应用层 HTTP 代理反而边界清晰。

---

## 公司网络与证书：先搞懂几个容易让人蒙圈的概念

在个人家宽环境下调 Copilot，90% 的问题都是“没走上代理”；但在大中型公司内网、金融/政企研发环境里，**明明代理通了，却死活卡在 TLS 证书校验上**。看到终端或日志里刷出一堆 `UNABLE_TO_VERIFY_LEAF_SIGNATURE`、`SELF_SIGNED_CERT_IN_CHAIN`、`unable to get local issuer certificate`，先别慌着骂代理梯子，你大概率撞上了企业级流量的“中间人解密”。

### 为什么公司电脑会报错而家里电脑没事？

为了防止员工往外传代码或者中木马，很多公司会在网关部署防火墙（比如 Zscaler、Palo Alto、深信服等）做 **SSL/TLS 流量审计（HTTPS Inspection）**。它的原理是：当你访问 `api.githubcopilot.com` 时，公司网关把真实的服务器证书截下来，用**公司自己的根证书**现场签发一张“替身证书”发给你的电脑。

公司 IT 部门通常会提前把这张“公司根证书”静默安装到 Windows 证书管理器或 macOS 钥匙串里，所以 Chrome 浏览器认这张证书，打开网页不会报错。**但 Node.js（VS Code 与 Copilot 语言服务器的核心运行时）和部分独立 CLI 默认自带一套硬编码的 Mozilla CA 根证书列表，压根不看 Windows/macOS 系统证书库！** 结果就是：Chrome 一切正常，Copilot 一握手就发现“对方发的证书不是正规机构签的”，当场掐断连接。

### 正确的解决思路：把公司根证书喂给 Node.js 和 IDE

千万不要养成“遇事不决就把 SSL 校验全关掉”的坏习惯。正确的操作只需要两分钟：

1. **导出公司根证书**：在 Chrome 里随便打开一个 HTTPS 网站（比如 `https://github.com`），点地址栏左侧的设置/锁图标 -> `连接是安全的` -> `证书有效` -> 切换到 `详细信息` / `证书路径`，选中最顶层那个带有公司名字的 Root CA，导出为 Base64 编码的 `.crt` 或 `.pem` 文件（例如保存为 `C:\certs\company-ca.pem` 或 `~/certs/company-ca.pem`）。
2. **配置环境变量 `NODE_EXTRA_CA_CERTS`**：告诉电脑上所有的 Node.js 进程“除了你自带的证书列表，顺便把这份文件里的根证书也认了”。
   - **Windows**：在“系统环境变量”里新建用户变量，变量名 `NODE_EXTRA_CA_CERTS`，变量值 `C:\certs\company-ca.pem`。设置好后彻底重启 VS Code 或 JetBrains IDE。
   - **macOS / Linux**：在 `~/.zshrc` 或 `~/.bash_profile` 里加上 `export NODE_EXTRA_CA_CERTS="$HOME/certs/company-ca.pem"`；注意 macOS GUI 应用（从 Dock 图标启动的 VS Code）有时不读 `.zshrc`，需要用 `launchctl setenv NODE_EXTRA_CA_CERTS "$HOME/certs/company-ca.pem"` 或者从终端输入 `code .` 启动。
3. **JetBrains 额外检查**：打开 `Settings -> Tools -> Server Certificates`，确认勾选了让 IDE 读取系统信任库或手动点 `+` 号导入刚刚导出的 `.pem` 证书。

> [!WARNING]
> **关于 `http.proxyStrictSSL: false` 的真实警告**：网上很多一分钟速成帖教你直接在 VS Code 里写 `"http.proxyStrictSSL": false`。这招**只能用来做 30 秒钟的故障定界**（改完立刻好了，就证明 100% 是证书链问题，然后赶紧去导出证书并把开关改回 `true`）。长期开着 `false` 意味着你的编辑器不再校验任何 HTTPS 证书真伪，连在咖啡馆公共 Wi-Fi 上被人挂了中间人劫持偷走 GitHub Token 都不会报警。

还有一种冷门情况也会报证书错：**本机系统时间不准**（比如刚重装系统时区不对，或者虚拟机休眠唤醒后时间慢了一天）。TLS 证书对生效时间极其敏感，报错前先看一眼电脑右下角日期时间是不是准的。

---

## 个人电脑上照着做：五步配好 GitHub Copilot

如果你用的是自己家里的 Windows 11 笔记本或 macOS（MacBook），没有公司防火墙拦截，按下面这五步走，十分钟以内就能把 Copilot 调顺畅。

### 第一步：摸清本地代理端口，先用命令行测通节点

别猜端口号，直接打开你正在用的代理软件看一眼实际监听端口：
- 用 [Clash Verge Rev](/clients/clash-verge-rev/)：主界面左侧点“设置”，看 `混合端口`（Mixed Port），新版默认通常是 **`7897`**，部分人从老版本迁过来还是 `7890`。
- 用 [v2rayN](/clients/v2rayn/)：看主界面最底栏状态文字，默认本地 SOCKS 端口是 **`10808`**，HTTP 端口是 **`10809`**。
- 用梯子自研客户端：通常点“系统代理”或“全局/TUN”后不用手动记端口；如果界面里没有写端口，直接走下面的“TUN 模式”路线，或者切回 [Clash / v2rayN 通用客户端](/clients/windows/)。

选定一个香港、日本、新加坡或台湾的专线节点后，先别急着开编辑器，打开终端跑两条命令验证链路是不是真的通（把 `7897` 换成你自己的 HTTP 端口）：

```powershell
# Windows PowerShell（测试通过代理握手 api.githubcopilot.com）
curl.exe -I -x http://127.0.0.1:7897 https://api.githubcopilot.com --connect-timeout 8
```

```bash
# macOS / Linux 终端
curl -I -x http://127.0.0.1:7897 https://api.githubcopilot.com --connect-timeout 8
```

只要返回里看到 `HTTP/1.1 200 Connection established` 跟在后面的 `HTTP/2 404` 或 `400`（因为没带登录 Token，服务器拒绝请求很正常），就说明**本地端口 -> 代理内核 -> 海外专线 -> Copilot 服务端**这条物理路已经全通了；如果卡在 `Timed out` 或 `Connection refused`，编辑器里怎么改都白搭，先去修代理客户端或换节点。

### 第二步：核对分流规则，锁定单一手动策略组

打开代理软件的规则模式（Rule Mode），在日志或连接面板里搜索 `github`，确认刚才测试的 `api.githubcopilot.com` 和 `github.com` 走的是**代理节点**，而不是 `DIRECT`。顺手把 Copilot 所在的策略组设成**手动选择（Select）**，固定在一个晚高峰稳当的节点上，别挂“自动选择”。

### 第三步：二选一接管编辑器流量（TUN 或编辑器手填）

- **路线 A（推荐个人电脑）**：在 Clash Verge Rev 或 v2rayN 里直接开启 **TUN 模式**。然后检查 VS Code 的 `settings.json`，确认**没有**残留错误的 `http.proxy`（删掉这行即可），或者 JetBrains 里的 `HTTP Proxy` 处于 `No proxy` 状态，让 TUN 在底层一锅端。
- **路线 B（不想开 TUN 或公司电脑）**：保持“系统代理”开启，同时在 VS Code 的 `settings.json` 写入 `"http.proxy": "http://127.0.0.1:7897"` 与 `"http.proxySupport": "override"`；在 JetBrains IDE 里设为 `Manual proxy configuration -> HTTP -> 127.0.0.1:7897`。

### 第四步：冷重启编辑器并重新走一遍 GitHub OAuth 登录

很多人改完设置直接点一下 VS Code 的重载窗口，或者点开之前报错的面板继续试，结果旧的 Token 和旧网络连接池还挂在内存里。**彻底关掉所有编辑器窗口（macOS 按 `Cmd + Q` 完全退出，Windows 检查任务管理器别留残留进程），重新打开。**

打开后如果右下角提示登录 GitHub，点 `Sign in with GitHub`，浏览器会跳转到 GitHub 授权页并回调本地 `127.0.0.1` 端口。**回调这一步极少出幺蛾子，如果浏览器授权成功了却跳回编辑器失败，确认分流规则里没有把 `localhost` 或 `127.0.0.1` 扔进代理！**

### 第五步：双项实测（行内补全 + Copilot Chat 长输出）

新建一个临时测试文件 `test.py`，写一行注释 `# quick sort implementation` 然后回车等两秒，看看灰色幽灵代码能不能按 `Tab` 补全出来；接着按 `Ctrl + Alt + I`（macOS 为 `Ctrl + Cmd + I`）打开 Copilot Chat，让它“用 Go 写一个带超时控制的 HTTP 客户端并解释每一步”，观察长文本流式输出会不会在半途卡死。这两项都跑通，整个环境才算真正毕业。

---

## 网页、手机和命令行里的 Copilot 怎么配

写代码不只在本地 IDE 里，2026 年大家用得越来越多的是浏览器里的 GitHub Copilot Workspace / 网页对话、手机端随时查 PR，以及终端里的 `gh copilot`。这三块的流量走法各不一样，漏配一个就容易掉链子。

### 1. 网页端（`github.com/copilot`）

网页版完全吃浏览器的系统代理（或者 SwitchyOmega / ZeroOmega 插件规则）。唯一容易翻车的地方在于**规则分裂**：如果你用浏览器扩展按域名分流，把 `github.com` 放进直连或走了香港节点，却把 `api.githubcopilot.com` 和 `copilot-proxy.githubusercontent.com` 分给了美国节点，网页端打开后经常出现左栏能看仓库列表、右侧 Copilot 对话框一直转圈或者报错。最简单的做法就是把 `github.com`、`githubusercontent.com` 和 `githubcopilot.com` 划进同一条策略里。

### 2. 手机端（GitHub Mobile iOS / Android）

手机上用 GitHub App 里的 Copilot 问代码问题或看 PR 摘要，iPhone 用户在 [Shadowrocket（小火箭）](/clients/shadowrocket/) 或 [Stash](/clients/stash/) 里、安卓用户在 [Clash Meta for Android](/clients/clash-meta-android/) 或 [v2rayNG](/clients/v2rayng/) 里，同样只需要确认分流规则覆盖了 `githubcopilot.com` 和 `github.com`。如果开着全局“规则分流”但 GitHub 网页或 App 图片加载慢、Copilot 响应卡顿，多半是默认规则把 GitHub 塞进了高负载公共组，单独新建一个包含上述两个域名的分组指向日本或新加坡专线即可。

### 3. 命令行工具（`gh copilot` 与终端代理环境变量）

装了 GitHub CLI 的朋友很喜欢在终端里敲 `gh copilot suggest "find all files larger than 100MB"` 或者 `gh copilot explain "..."`。**千万记住：无论是 Windows PowerShell、CMD、Git Bash，还是 macOS 的 zsh，在没开 TUN 模式的情况下，终端默认通通不读系统代理！**

不开 TUN 的情况下，要在当前终端会话里让 `gh copilot`、`git`、`curl`、`npm` 走代理，按你用的 Shell 敲下面对应的环境变量（端口按实际修改）：

**Windows PowerShell：**
```powershell
$env:HTTP_PROXY="http://127.0.0.1:7897"
$env:HTTPS_PROXY="http://127.0.0.1:7897"
$env:NO_PROXY="localhost,127.0.0.1,::1,192.168.0.0/16,10.0.0.0/8"
```

**Windows CMD：**
```bat
set HTTP_PROXY=http://127.0.0.1:7897
set HTTPS_PROXY=http://127.0.0.1:7897
set NO_PROXY=localhost,127.0.0.1,::1
```

**macOS / Linux（zsh / bash / Git Bash）：**
```bash
export http_proxy="http://127.0.0.1:7897"
export https_proxy="http://127.0.0.1:7897"
export HTTP_PROXY="http://127.0.0.1:7897"
export HTTPS_PROXY="http://127.0.0.1:7897"
export NO_PROXY="localhost,127.0.0.1,::1"
```

**一定要写上 `NO_PROXY`**，而且注意 Linux/部分 Go 工具严格区分大小写，所以 `http_proxy` 小写和大写最好都写一份。如果平时懒得每次开终端都敲一遍，可以直接在 `~/.zshrc` 里写两个快捷函数 `proxy_on` 和 `proxy_off`，或者干脆开 TUN 模式一劳永逸。

---

## 连接失败怎么排查？按报错直接对号入座

盲目卸载重装插件是最浪费时间的。VS Code 和 JetBrains 都把真实报错藏在日志里，学会看一眼日志再对照下面的表，大部分故障 3 分钟就能定位。

### 先学会把真实错误日志调出来

- **VS Code**：按 `Ctrl + Shift + U`（macOS `Cmd + Shift + U`）打开底部 `Output（输出）` 面板，在右侧下拉菜单里分别切换查看 **`GitHub Copilot`** 和 **`GitHub Copilot Chat`**，以及 **`Log (Extension Host)`**。行内补全连不上看前者，对话框报错看后者。
- **JetBrains IDE**：顶部菜单点 `Help -> Show Log in Explorer`（macOS 为 `Show Log in Finder`），打开 `idea.log`，直接搜索关键词 `copilot`、`Proxy`、`SSL` 或 `Timeout`。

### 常见报错与排查对照表

| 你看到的报错或现象 | 背后大概率发生了什么 | 直接怎么修 |
| :--- | :--- | :--- |
| **`connect ETIMEDOUT`** / **`FetchError: request to https://api.githubcopilot.com/... failed`** | 流量压根没进代理软件，直连撞墙超时；或者当前所选节点已经离线 | 1. 看 Clash/v2rayN 连接日志里有没有 `api.githubcopilot.com` 记录；<br>2. 没有记录说明没走上代理（开 TUN 或写 `http.proxy`）；<br>3. 有记录但超时，换一个真能通的专线节点 |
| **`connect ECONNREFUSED 127.0.0.1:7890`**（或其他端口号） | 编辑器配置或环境变量里填了一个没在监听的死端口 | 检查代理客户端实际端口（如 Clash Verge Rev 是 `7897` 不是老版 `7890`）；把系统环境变量和 `settings.json` 里的旧端口全改成当前实际端口 |
| **`407 Proxy Authentication Required`** | 你连着公司代理网关，但编辑器里没填代理账号密码，或者公司认证票据过期 | 在 `http.proxy` 写成 `http://用户名:密码@127.0.0.1:端口`（密码含特殊符号需 URL 编码），或在 JetBrains 里勾选 `Proxy authentication` |
| **`UNABLE_TO_VERIFY_LEAF_SIGNATURE`** / **`SELF_SIGNED_CERT_IN_CHAIN`** | 公司防火墙做了 HTTPS 解密抓包，Node.js/JVM 不认公司自签名根证书；极少数情况是本机系统时间偏差太大 | 先校对系统日期时间；确认在公司内网后，导出公司根证书配置 `NODE_EXTRA_CA_CERTS` 环境变量（见前文证书一节） |
| **网页授权完跳回编辑器提示登录失败，或一直转圈 `Signing in to github.com...`** | OAuth 回调地址 `127.0.0.1` 被错误路由进代理；或 GitHub 账号与订阅状态未同步 | 1. 确认 `NO_PROXY` 和分流规则放行了 `localhost`、`127.0.0.1`；<br>2. 在浏览器登录 `github.com/settings/copilot` 确认订阅确实有效；<br>3. 在编辑器左下角账号图标退出 GitHub 后重新登录 |
| **行内补全正常，但 Copilot Chat 一直 `Thinking...` 报错或吐字一半断掉** | 节点晚高峰丢包严重、中转掐断了 SSE 长连接，或自动测速切了节点导致会话断开 | 1. 关掉 `url-test` 自动测速，手动锁死一个低丢包日本/新加坡/台湾 IEPL 节点；<br>2. 检查 Chat 接口域名是否跟补全走了不同策略组 |
| **WSL2 / Remote-SSH 下怎么改本地 `http.proxy` 都没用** | 改错了配置文件作用域，远端进程连了自己的 `127.0.0.1` | 切到 VS Code 的 **Remote** 标签页改 `settings.json`，并配置 WSL2 `mirrored` 镜像网络或 SSH `RemoteForward` |

---

## 几件强烈不建议做的事

踩过坑也帮人收拾过无数烂摊子，下面这五件事看着像“偏方”，实际做完后患无穷：

1. **系统代理、TUN 模式、编辑器 `http.proxy`、环境变量四层同时乱开**：我见过最离谱的一台电脑，同时开着 Clash TUN、系统代理指着 `7890`、VS Code 写着 `10809`、PowerShell 里配着已经卸载的某软件 `7891`。端口一旦有变动就全盘连环炸，平时排查都不知道流量进了哪个口。选定一种干净的模式——**个人机器优先纯 TUN（编辑器留空）；受限机器用系统代理 + 编辑器明确指定单一 HTTP 端口**。
2. **给 Copilot 域名开 `url-test`（自动测速）或 `load-balance`（负载均衡）**：自动测速为了抢那 10ms 的延迟差距，后台频繁把你的连接从东京切到香港再切回新加坡。Copilot Chat 本质上是基于 SSE 的长连接流式推理，切一次出口 IP 轻则当前提问直接腰斩，重则频繁触发 GitHub 的异常会话验证。
3. **遇到 SSL 报错就永久把 `http.proxyStrictSSL` 设为 `false`**：前面交代过，这等于亲手拆掉编辑器的防窃听门锁。在公司内网花两分钟配置一次 `NODE_EXTRA_CA_CERTS`，一劳永逸还安全。
4. **在连着公司内网 VPN 的工作电脑上强行开全局 TUN**：很多公司电脑自带 Cisco AnyConnect 或深信服 VPN。一开 TUN 抢路由，公司内网 GitLab 代码库推拉直接超时、Jenkins 打不开，IT 部门排查起路由表来比你还头疼。
5. **用来源不明的免费公共代理或网上几十块的共享代理跑 Copilot**：你按一下 `Tab` 或在 Chat 里贴一段业务代码，整个上下文、私有仓库函数名、注释甚至偶尔带进来的 `.env` 片段，都会明文经过代理节点（如果走了非 TLS 直连代理甚至可能被记录）或者暴露在不受信任的共享出口里。买一条自己独享账户的合规专线月付才十来块钱，真没必要省这个钱拿公司和自己的代码冒险。

---

## 求助时先准备好这 6 样东西

如果你照着前面全排查了一遍还是卡住，去技术群问网友或者找身边运维/架构师同事帮忙时，千万别只发一句“大佬我的 Copilot 连不上了咋办”——这样十个人有九个懒得回你，因为根本无从下手。把下面这 6 样信息一次性打包发出来，高手扫一眼就能直接告诉你改哪一行：

1. **操作系统与编辑器完整版本**：比如 `Windows 11 24H2 + VS Code 1.96（连着 WSL2 Ubuntu 24.04）`，或者 `macOS Sequoia + IntelliJ IDEA 2025.3`。
2. **代理软件名称与当前工作模式**：明确说出是 `Clash Verge Rev 开 TUN` 还是 `v2rayN 开系统代理（端口 10809）`，不要只说“我开了梯子”。
3. **是否处于公司内网 / 是否挂着公司 VPN**：有没有公司网络审计。
4. **编辑器代理配置片段或截图**：VS Code 的 `settings.json` 里所有 `http.` 和 `remote.` 开头字段（密码打码），或者 JetBrains 的 `HTTP Proxy` 界面截图。
5. **`Output -> GitHub Copilot` / `GitHub Copilot Chat` 最近 30 行原始日志**：重点保留带有 `ERROR`、`ETIMEDOUT`、`CERT`、`403`、`407` 的那几行，注意把可能出现的账号名或 Token 涂抹掉。
6. **命令行实测输出**：跑一次 `curl -I -x http://127.0.0.1:你的端口 https://api.githubcopilot.com`（若开了 TUN 则去掉 `-x ...` 参数直接 curl）返回的完整提示。

---

## 跑 Copilot 选梯子看什么？6 家精选专线实测与算账

最后聊聊给写代码挑线路这件事。很多同学选梯子习惯盯着“YouTube 8K 测速跑了多少 Mbps”，但对每天挂在 IDE 里的 Copilot 来说，**带宽跑 50Mbps 和跑 500Mbps 体感几乎零差别，真正决定心情的是这四件事**：

1. **线路底子要硬（优先 IEPL / IPLC 专线）**：写代码是高频小包 + Chat 长连接流式输出，最怕晚高峰公网中转丢包。丢一个 TCP 包重传一下，原本 400ms 出来的灰色提示就要卡成 3 秒转圈。走内网跨境的 [IEPL 专线](/network/iepl/) 和 [IPLC 专线](/network/iplc/) 晚高峰延迟波动极小，体感差别立竿见影。
2. **协议与客户端兼容性**：写代码的主力机器几乎都是 Windows 和 macOS（外加 Linux/WSL），能不能直接把订阅导进 [Clash Verge Rev](/clients/clash-verge-rev/)、[v2rayN](/clients/v2rayn/)、[Sing-box](/clients/sing-box/) 写自定义分流规则非常关键。如果只能用封闭的官方客户端，遇到公司内网或复杂 WSL 路由时很难精细微调。
3. **节点地区怎么挑**：Copilot 本身不像 [Claude](/ai/claude/) 那样把香港节点一刀切封杀，正常香港专线也能连；但如果你同一台电脑还要同时跑 [ChatGPT](/ai/chatgpt/)、[Claude](/ai/claude/)、[Gemini](/ai/gemini/) 或者 Cursor，**强烈建议把主力策略组直接固定在日本、新加坡、台湾或美国节点**，全套 AI 工具共用一条稳定线路，免得在几个 AI 之间切来切去触发风控。
4. **真实流量消耗别买虚高**：我拿自己日均写 6 小时代码（高频 Copilot 行内补全 + 每天四五十轮 Chat 对话）算过流量账，**纯编程辅助一个月也就吃掉 5GB ~ 15GB 流量**。除非你开着 TUN 模式顺手拉 Docker 镜像、下载大体积模型权重或者天天看 4K 视频，否则完全没必要一上来买几百 GB 的大套餐，百元内年付小包或 ¥15~18 的月付档才是性价比甜点。

下面结合全站长期实测，把目前最稳妥的 **精选专线梯子**按排名从第 1 到第 6 拆解给你看，每一家的协议、原价套餐、优惠码和短板我都摊开直说，方便你按自己的设备数和预算直接对号下单。

### 6 家精选专线核心参数速览

| 排名 | 梯子名称 | 线路与协议 | 客户端支持 | 入门 / 甜点原价 | 优惠码 | 最适合哪类开发者 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **光年梯** | IEPL 专线 · VLESS | 自研客户端 + Clash / 小火箭 / v2rayN / Sing-box | **¥89/年**（50GB/月）<br>¥18/月（120GB/月） | `GNT80`（8折） | **绝大多数写代码人群首选**，兼顾低门槛年付与主力大流量 |
| **2** | **极连云** | IPLC 专线 · 不限设备 | Clash / 小火箭 / v2rayN 等主流通用客户端 | **¥96/年**（60GB/月）<br>**¥399/600GB 不限时** | `JLY888` | **多设备码农**（家+公司+Mac+WSL+手机）、纯写代码买不限时包用好几年 |
| **3** | **快狸** | IEPL 专线 · VLESS | 自研客户端 + Clash / 小火箭通用订阅 | ¥15/月（50GB/月）<br>灵狸 ¥35/月（250GB） | `kl888` | 想花 15 元低成本试水月付，或下班重度刷 4K 流媒体兼顾写代码 |
| **4** | **速界** | IEPL 专线 · VLESS | 自研客户端 + Clash / 小火箭通用订阅 | ¥15/月（50GB/月）<br>极速版 ¥25/月（130GB） | `sujie888` | 纯文字对话与多款 AI 编程工具重度依赖者，不怎么看视频 |
| **5** | **边缘节点** | 全线 1 倍率 IEPL · VLESS | **仅官方客户端**（不支持 Clash/小火箭） | ¥25/月（100GB/月） | `xk808` | 不愿折腾分流配置文件、只需官方客户端多端零配置上车 |
| **6** | **可信云** | IEPL 专线 · VLESS | **仅第三方客户端**（Clash/小火箭等） | ¥15/月（60GB/月）<br>基础版 ¥25/月（150GB） | `kxy80`（8折） | 会自己手搓分流规则的老手，拿来当低成本备用线路 |

---

### 第 1 名：光年梯（GuangNianTi）—— 性价比与客户端兼容的双料第一

- 官网直达：[前往光年梯官网](/go/guangnianti/) | 深度评测：[光年梯详细测评](/reviews/guangnianti/)
- 专属优惠码：`GNT80`（8 折档优惠码）
- 线路与协议：IEPL 专线 · VLESS · 自研客户端 + Clash / Shadowrocket / v2rayN / Sing-box 通用订阅
- 套餐原价（打折前）：
  - **限时年付小包（首推）**：¥89/年，每月 50GB 流量（折合 ¥7.4/月）
  - **基础套餐**：¥18/月，120GB/月（约 ¥0.15/GB）
  - **晋级版**：¥34/月，220GB/月
  - **专业版**：¥68/月，450GB/月
  - **至尊版**：¥130/月（超大流量档，具体流量以官网结算页实时标注为准）

**为什么写代码首选光年梯**：很多开发者其实不需要每月几百 GB 流量，只要线路稳、延迟低、平时能顺畅开 Clash Verge Rev 的 TUN 模式跑 Copilot 和 Claude。光年梯的**限时年付小包原价只要 ¥89/年（每月 50GB，折合 ¥7.4/月）**，如果能叠加 `GNT80` 优惠码折下来成本更低，跑纯代码补全和日常查文档绰绰有余。要是你平时顺带还要看技术视频或流媒体，¥18/月给到 120GB，比同价位第 2 名多了整整 20GB；而且它同时提供新手开箱即用的自研一键客户端和老手最爱的 Clash / v2rayN / Sing-box / Shadowrocket 全套通用订阅，不管你是怕麻烦直接开官方端，还是要在电脑端写精细规则分流 Copilot，都能无缝配合。

**实话实说的短板**：目前没有“不限时按量计费”的永久流量包，如果你的代码机器几个月才摸一次、不想按月或按年扣费，可以看看第 2 名极连云。

---

### 第 2 名：极连云（Hyper Link）—— 不限设备 + 唯一不限时流量包

- 官网直达：[前往极连云官网](/go/jilianyun/) | 深度评测：[极连云详细测评](/reviews/jilianyun/)
- 专属优惠码：`JLY888`
- 线路与协议：IPLC 专线 · **不限在线设备数** · 支持 Clash / Shadowrocket / v2rayN 等主流通用客户端
- 套餐原价（打折前）：
  - **限时年付套餐（首推）**：¥96/年，每月 60GB 流量（折合 ¥8/月）
  - **基础套餐**：¥18/月，100GB/月
  - **进阶套餐**：¥32/月，200GB/月
  - **旗舰套餐**：¥60/月，500GB/月（¥0.12/GB）
  - **尊享套餐**：¥122/月，1TB/月（¥0.12/GB）
  - **不限时套餐**：**¥399 一次性，600GB 用完为止**（当前收录中唯一不限时按量包）

**极连云在开发者圈子里为什么特别吃香**：第一是**不限在线设备数**。程序员手头设备往往特别多——家里一台 Windows 台式机、通勤一台 MacBook、公司内网配一台测试机、手边一台 iPhone 加 iPad，普通限制 3 台设备的梯子经常互相踢下线，极连云完全不卡在线台数，全端导入 Clash / v2rayN / 小火箭就能同时挂着；第二是它有全站 当前收录中唯一的 **¥399/600GB 不限时套餐**，假设你平时专门把这条线分流给 Copilot、Git、终端工具和文档站（不拿来刷剧），一个月耗 10GB~15GB，这 600GB 够你踏踏实实写两三年代码不过期，彻底告别每月到期续费的焦虑；如果预算卡在百元内，¥96/年（60GB/月）叠加 `JLY888` 也很扎实，大流量旗舰/尊享档单价下探到 ¥0.12/GB。

**实话实说的短板**：18 元入门月付给 100GB，比光年梯少了 20GB；而且极连云没有自研的一键客户端，完全依赖你自己装 Clash Verge Rev / v2rayN / Shadowrocket 导入订阅（对习惯调编辑器代理的程序员来说其实不算门槛，纯小白稍微需要配两分钟）。

---

### 第 3 名：快狸（KuaiLi）—— 15 元低门槛月付试水 & 中档 250GB 甜点

- 官网直达：[前往快狸官网](/go/kuaili/) | 深度评测：[快狸详细测评](/reviews/kuaili/)
- 专属优惠码：`kl888`
- 线路与协议：IEPL 专线 · VLESS · 自研客户端 + Clash / Shadowrocket 通用订阅 · 2024 年开业
- 套餐原价（打折前）：
  - **基础套餐**：¥15/月，50GB/月
  - **小狸**：¥22/月，100GB/月
  - **灵狸（甜点档）**：**¥35/月，250GB/月（¥0.14/GB）**
  - **夜狸**：¥95/月，500GB/月
  - **天狸**：¥180/月，1TB/月

**快狸适合什么情况**：如果你只是想先花最少的钱月付试水两周看看 Copilot 在本地网络表现如何，快狸 ¥15/月（50GB）的入门月付叠上 `kl888` 压力最小；如果白天写代码、晚上又要刷大量 4K YouTube 和 Netflix，**灵狸 ¥35/250GB** 这档单价做到 ¥0.14/GB，既带自研客户端又支持 Clash/Shadowrocket 通用订阅，流媒体和编程日常表现都很均衡。

**实话实说的短板**：缺少百元以内的年付小包，也没有不限时流量包；到了 500GB（¥95）和 1TB（¥180）高流量档，单价明显贵过前两名的极连云（60 元 500GB、122 元 1TB）。

---

### 第 4 名：速界（SpeedWorld）—— 专为 AI 生产力路线调优

- 官网直达：[前往速界官网](/go/sujie/) | 深度评测：[速界详细测评](/reviews/sujie/)
- 专属优惠码：`sujie888`
- 线路与协议：IEPL 专线 · VLESS · 自研客户端 + Clash / Shadowrocket 通用订阅 · 2024 年开业 · 侧重 ChatGPT / Claude / Gemini / Cursor 等 AI 生产力场景
- 套餐原价（打折前）：
  - **基础套餐**：¥15/月，50GB/月
  - **极速版**：¥25/月，130GB/月
  - **超速版**：¥50/月，260GB/月
  - **光速版**：¥99/月，550GB/月
  - **跃迁版**：¥200/月，1TB/月

**速界的定位很明确**：它把调优重心直接放在 ChatGPT、Claude、Gemini、Cursor 和 Copilot 这类 AI 生产力工具的连接稳定性与出口质量上，对只写代码、平时几乎不看国外视频的人来说，**¥15/50GB** 起步够轻巧，叠 `sujie888` 当纯工作月付车很顺手，自研端与 Clash / 小火箭订阅也都齐全。

**实话实说的短板**：中大流量档单价偏贵——同样 250~260GB，速界超速版要 ¥50，快狸灵狸只要 ¥35；1TB 档速界要 ¥200，极连云只要 ¥122；而且流媒体解锁不是速界的主打重点，买高流量档性价比不如前三家。

---

### 第 5 名：边缘节点（EdgeNova）—— 全线 1 倍率 IEPL 但客户端封闭

- 官网直达：[前往边缘节点官网](/go/edgenova/) | 深度评测：[边缘节点详细测评](/reviews/edgenova/)
- 专属优惠码：`xk808`
- 线路与协议：全线 IEPL 专线（1 倍率）· VLESS · 60+ 节点覆盖港/台/新/日/美/马来西亚 · 不限设备 · **仅支持官方客户端（不支持 Clash/小火箭导入）**
- 套餐原价（打折前）：
  - **基础套餐**：¥25/月，100GB/月（约 ¥0.25/GB）

**边缘节点值不值得开发者买**：它的线路底子其实很扎实，全线 1 倍率 IEPL 不搞虚标倍率、节点数量超过 60 个（还带较少见的马来西亚节点，适合避开热门大车阵），同样不限设备数，官端装上点一下就能直接用。

**实话实说的短板（买前必看）**：两大硬伤对折腾 IDE 的开发者比较致命——第一是**入门单价 ¥25/100GB（¥0.25/GB）在当前收录品牌中最高**；第二是**仅限官方客户端，完全不支持导进 Clash Verge Rev、v2rayN、Shadowrocket 或软路由**。如果你习惯在 Clash 里精细控制 `githubcopilot.com` 和公司内网分流，或者要配到无图形界面的 Linux/软路由上，边缘节点用不了；只适合彻底不想看 YAML 规则、只想靠官方端开全局/智能模式的多设备用户。

---

### 第 6 名：可信云（KeXinYun）—— 克制务实的纯第三方订阅备胎

- 官网直达：[前往可信云官网](/go/kexinyun/) | 深度评测：[可信云详细测评](/reviews/kexinyun/)
- 专属优惠码：`kxy80`（8 折档优惠码）
- 线路与协议：IEPL 专线 · VLESS · **仅第三方客户端订阅导入（Clash/Shadowrocket 等）** · 2024 年开业
- 套餐原价（打折前）：
  - **月付小包**：¥15/月，60GB/月
  - **基础版**：¥25/月，150GB/月
  - **标准版**：¥50/月，300GB/月
  - **专业版**：¥100/月，600GB/月
  - **旗舰版**：¥200/月，1.2TB/月

**可信云怎么用最合理**：套餐梯度切得非常工整，从 ¥15/60GB 一路排到 ¥200/1.2TB，叠加 8 折码 `kxy80` 之后实际单价很有吸引力，底层同样是 IEPL 专线 + VLESS。

**实话实说的短板**：官方风格极其保守克制——**既没有自研客户端，也没有对 AI 解锁或流媒体解锁写任何统一保证，同时官方没写明最大设备上限**。新手买回去没有傻瓜一键端可用，也不保证所有节点都能无脑过强风控服务；但对本来就会用 Clash、手头已经有主线梯子、想花十几块买一条高性价比 IEPL 备线兜底的老手来说，可信云叠 `kxy80` 相当务实。

### 算笔明白账：不同开发者该怎么拍板？

- **个人纯写代码 + 偶尔查文档 / 用 ChatGPT，预算压到最低**：直接选**第 1 名[光年梯](/go/guangnianti/)**的限时年付小包（原价 ¥89/年·50GB/月，结算输入 `GNT80` 看 8 折实付），一年几十块钱搞定 600GB 专线额度，用 Clash Verge Rev 走 TUN 或分流，稳妥省心。
- **公司 + 家里 + 手机 + WSL 多台设备来回切换，甚至想买一次管几年**：选**第 2 名[极连云](/go/jilianyun/)**（优惠码 `JLY888`），要便宜年付看 ¥96/年（60GB/月），要彻底不用记续费直接冲 **¥399/600GB 不限时套餐**，不限设备数随便挂。
- **只想先买一个月试试手、或者兼顾重度 4K 视频娱乐**：月付试水看**第 3 名[快狸](/go/kuaili/)**（¥15/50GB 或 ¥35/250GB，优惠码 `kl888`）；重度只跑 AI 编程工具且不怎么刷剧看**第 4 名[速界](/go/sujie/)**（¥15/50GB，优惠码 `sujie888`）。
- **已经有主线，想多备一条防止单家维护断网**：老手配**第 6 名[可信云](/go/kexinyun/)** ¥15/60GB 叠 `kxy80` 当备用最合适。

---

## 实战高频 Q&A（10 个真实排查问题）

### Q1：GitHub Copilot 必须用美国节点吗？香港节点能不能用？

**可以用，Copilot 不像 Claude 那样把香港列进黑名单。** 实测香港低延迟 IEPL 专线连 `api.githubcopilot.com` 响应极快，行内补全几乎无感。不过如果你的电脑里同时开了 Claude、ChatGPT、Gemini 或者 Cursor，为了避免反复切策略组或者不小心串了出口，直接统一锁死在**日本、新加坡、台湾或美国**节点会更省心。

### Q2：明明开了 Clash Verge Rev 的“系统代理”，为什么 VS Code 还是报连接超时？

因为 VS Code 的插件宿主进程和底层 Copilot 语言服务器**并不总是遵从系统代理**，尤其是当你之前动过 `http.proxySupport` 或者连着 WSL2 时。解决方法二选一：要么在 Clash Verge Rev 里直接打开 **TUN 模式**（并确认服务模式绿色运行），要么在 VS Code `settings.json` 里显式加上 `"http.proxy": "http://127.0.0.1:7897"` 和 `"http.proxySupport": "override"`，然后彻底退出 VS Code 重开。

### Q3：为什么公司电脑打开 GitHub 网页没问题，Copilot 一补全就报 `UNABLE_TO_VERIFY_LEAF_SIGNATURE`？

这是典型**公司防火墙 HTTPS 解密审计**导致的证书链报错。公司把它的自签名根证书装进了 Windows/macOS 系统证书库，所以浏览器认，但 Copilot 底层的 Node.js 运行时不认。把公司根证书导出成 `.pem`/`.crt` 文件，然后配置系统环境变量 `NODE_EXTRA_CA_CERTS` 指向该证书路径并重启 IDE 即可。

### Q4：在 Windows 11 的 WSL2（Ubuntu）里写代码，VS Code 怎么配置才能连上 Copilot？

在默认 NAT 模式下，WSL2 里的 `127.0.0.1` 指的是子系统自己而非 Windows 主机。最彻底的做法是在 `C:\Users\你的用户名\.wslconfig` 里加上 `networkingMode=mirrored`、`dnsTunneling=true`、`autoProxy=true`，执行 `wsl --shutdown` 重启后，WSL2 就能共享宿主机的回环端口，再配合代理软件的 TUN 模式或“允许局域网连接”即可直接打通。

### Q5：用 Remote-SSH 连上公司的 Linux 开发机，远端没有梯子，难道要在服务器上装 Clash 吗？

**不用。** 在你本地电脑的 `~/.ssh/config` 里对应的服务器条目下加上 `RemoteForward 7897 127.0.0.1:7897`，利用 SSH 隧道把远端的 `7897` 端口安全映射回你本机的代理端口，然后在 VS Code 的 Remote 端 `settings.json` 写入 `"http.proxy": "http://127.0.0.1:7897"` 就行，服务器端零侵入。

### Q6：JetBrains IDEA 里选了 SOCKS5，`Check connection` 都成功了，为什么 Copilot Chat 还是卡死？

JetBrains 界面层的测试走的是 JVM 网络栈，而 Copilot 插件在后台跑的语言服务是独立的 Node.js 进程，对 SOCKS5（尤其是部分客户端的混合或认证模式）兼容性不如 HTTP 代理稳。把 JetBrains 的 `HTTP Proxy` 从 `SOCKS` 改成 **`HTTP`**（端口填对应客户端的 HTTP/混合端口，如 Clash 的 `7897` 或 v2rayN 的 `10809`），重启 IDE 后通常立刻恢复。

### Q7：同一台电脑上同时用 Copilot、Claude Code 和终端 `gh copilot`，怎么配最不折腾？

只要不是公司内网 VPN 冲突机器，**直接用 Clash Verge Rev / v2rayN 的 TUN 模式**是最干净的方案——一个开关接管编辑器、浏览器、PowerShell/zsh 和后台 CLI，不用挨个工具配环境变量；再写一条手动规则组把 `githubcopilot.com`、`github.com`、`anthropic.com`、`claude.ai`、`openai.com` 全指到同一个日本或美国专线节点。

### Q8：写代码跑 Copilot 一个月到底费多少流量？买 50GB/月的小套餐够用吗？

**绰绰有余。** 行内补全每次发过去的上下文和返回代码只有几 KB 到几十 KB，Copilot Chat 长对话一天问几十轮也就几十 MB。正常高强度编码一个月下来，Copilot 自身消耗通常不超过 5GB~15GB。像[光年梯](/go/guangnianti/)的 ¥89/年（50GB/月）或[极连云](/go/jilianyun/)的 ¥96/年（60GB/月）拿来纯写代码，月底流量大概率连三分之一都用不完。

### Q9：为什么一打开 TUN 模式，Copilot 通了，但公司内网 GitLab 和测试环境全打不开了？

因为开启 TUN 并打开 DNS 劫持后，部分代理规则默认把内网域名或者私有 IP 段也拉进了虚拟网卡，甚至 DNS 解析走了海外公共 DNS，当然解析不出公司内网域名。解决方式有两种：一是在 Clash 分流规则顶部给公司内网域名（如 `*.company.internal`）和私有 IP 段（`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`）加上 `DIRECT` 并配合内网 DNS；二是如果在用公司 VPN（AnyConnect/GlobalProtect），干脆**关掉 TUN**，改用“系统代理 + 编辑器手填 HTTP 代理 + `No proxy for` 排除内网网段”。

### Q10：为什么 Copilot 偶尔响应很快，晚上八九点却频繁提示网络错误或吐代码卡半天？

这九成是**线路晚高峰丢包**或者**客户端开了 `url-test` 频繁切节点**。晚高峰普通公网中转梯子跨境拥堵，SSE 长连接一丢包就会断；把策略组改成**手动固定选择**，优先选走 [IEPL](/network/iepl/) 或 [IPLC](/network/iplc/) 专线的节点（比如日本、新加坡或台湾专线），避开延迟虽低但晚高峰拥挤的廉价节点，问题基本就能根治。
