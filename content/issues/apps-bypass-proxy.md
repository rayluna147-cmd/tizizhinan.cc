---
title: "浏览器能上、软件不走代理怎么办？终端、游戏、git 走代理的设置方法（2026）"
h1: "浏览器能上、软件不走代理怎么办：终端、游戏、桌面软件逐个处理"
description: "2026 最新实战长文：围绕「浏览器能上、软件不走代理怎么办？终端、游戏、git 走代理的设置方法（2026）」拆解核心原理、实操步骤与避坑细节，并结合光年梯、极连云、快狸、速界、边缘节点、可信云 6 家精选专线给出选型建议。"
updated: "2026-12-09"
---

前几天帮刚入职的后端新人排查开发环境问题，他的表现特别典型：Chrome 打开 Google 搜资料秒开、YouTube 4K 拖动不卡，甚至网页版 ChatGPT 聊得飞起；可一回到 Windows PowerShell 敲 `git clone` 直接 `Connection was reset`，`pip install` 转半天超时，连刚装好的 Cursor 登录弹窗都一直转圈。他盯着桌面右下角绿得发亮的 Clash Verge Rev 图标百思不得其解：“我全局模式都开了，为什么浏览器行，别的软件全像断了网一样？”

折腾代理工具七八年，这个问题大概是日常被问得最多的一类故障。**一句话点破核心原因：你打开的“系统代理”，在操作系统层面根本不是强制通道，它只是一张贴在系统设置里的“告示牌”。**

浏览器会老老实实去看这张告示牌，把流量转发给本地代理端口；而终端命令行、`git`、`docker`、绝大多数游戏客户端以及不少自带网络栈的桌面软件，压根不看这张告示牌，依然按默认路由直接往外冲——结果当然是一头撞在防火墙或超时报错上。

这篇文章不讲虚的，按老手的排查习惯，先拆透底层机制与排查先后顺序，再把 **TUN 模式、终端环境变量、Git/Docker/包管理器、Windows 商店 UWP 回环、游戏 UDP 与节点、IDE/浏览器例外、手机端分应用代理、常见报错** 逐个给到能直接复制粘贴的解法。最后结合「梯子指南」实测精选的 **光年梯、极连云、快狸、速界、边缘节点、可信云** 6 家专线梯子，聊清楚不同开发/游戏/多设备场景该怎么挑才不会买错客户端或白花冤枉钱。

---

## 先搞清楚：系统代理只是一个“建议”

很多人第一次接触代理软件，容易把界面上的“系统代理（System Proxy）”开关理解成电脑的“网络总闸”——以为一拨上去，整台机器的所有软件就都自动从节点出去了。

实际上完全不是这么回事。

当你在 Windows 或 macOS 上打开客户端的“系统代理”开关时，代理软件干的唯一一件事，只是往操作系统的配置表里写一行地址（比如在 Windows 注册表 `Internet Settings` 里写入 `ProxyEnable = 1`、`ProxyServer = 127.0.0.1:7897`，或者在 macOS 的网络高级设置里填上 HTTP/HTTPS/SOCKS 代理地址）。

这行配置对应用程序没有任何强制力。它就像在小区门口挂了个牌子：“去往外网的车辆请走 `127.0.0.1:7897` 门岗”。

- **乖乖看牌子的软件**：Chrome、Edge、微信内置浏览器、部分遵循系统 API 的桌面客户端（如部分 Electron 应用），启动或发请求时会主动查询系统的代理配置表，然后把请求包封好送给本地的 `7897` 或 `10808` 端口。
- **压根不看牌子的软件**：
  1. **命令行与开发工具**：Bash、Zsh、PowerShell 里的 `curl`、`wget`、`git`、`pip`、`uv`、`npm`、`go`、`cargo`，它们绝大多数只认进程自己的环境变量或独立配置文件，完全无视 Windows/macOS 图形界面的系统代理。
  2. **游戏与游戏平台**：绝大多数网络游戏客户端走的是直连 Socket 和 UDP 协议（HTTP 系统代理本身就不支持通用 UDP 转发），游戏进程根本不会去读 HTTP 代理表。
  3. **独立网络栈或沙盒应用**：Docker Daemon 运行在后台服务或独立虚拟机里，WSL2 默认跑在独立虚拟子网里，Firefox 默认网络设置经常停留在独立选项上，Windows 微软商店（UWP）应用干脆被系统禁止访问本地回环地址 `127.0.0.1`。

弄懂这一层，后面所有的“软件不走代理”就不再玄学——无非就三条路：**要么让软件主动去读代理端口（写环境变量/改软件自身设置），要么在更底层的网卡位置把所有流量硬拦下来（开 TUN 模式），要么解决操作系统给特定进程套上的隔离锁（UWP 回环、WSL2 网络模式、手机分应用白名单）。**

---

## 排查顺序一览：三分钟锁定你的软件卡在哪一步

遇到“浏览器正常、某个软件不动”，不要一上来就把所有设置全改一遍。按下面这张由浅入深的顺序查，能用最轻的动作解决问题，避免把原本正常的局域网、公司内网和本地开发端口也一起搞乱。

| 排查阶段 | 核心动作 | 解决哪类软件 | 常见踩坑点 |
| :--- | :--- | :--- | :--- |
| **第 1 步：核对真实端口与模式** | 看清客户端“混合/HTTP/SOCKS”实际端口号，顺手切一次“规则/全局”排除分流误杀 | 浏览器部分网页不通、支持系统代理但走错出口的桌面端 | 照搬网上的 `7890`，结果自己用的是新版 Clash Verge Rev（默认 `7897`）或 v2rayN（默认 `10808/10809`） |
| **第 2 步：查软件自身代理选项** | 打开软件 Settings -> Network / Proxy，手动填入 `127.0.0.1` 和对应端口 | Telegram、Steam、JetBrains IDE、VS Code、Firefox、下载器 | 把 `127.0.0.1` 填成 `localhost` 撞上 IPv6 解析坑，或协议错把 SOCKS5 当 HTTP |
| **第 3 步：配环境变量或工具配置** | 终端注入 `http_proxy` / `https_proxy`，Git/npm/Docker 写独立代理配置 | `curl`、`git`、`pip`、`uv`、`npm`、`go`、`cargo`、Docker | 把 `https://` 写进代理地址导致 TLS 握手报错；忘了配 `NO_PROXY` 搞挂本地开发服务 |
| **第 4 步：开 TUN 虚拟网卡模式** | 在客户端安装服务模式并打开 TUN，从三层网络直接接管系统流量 | 没地方填代理的软件、游戏底层 UDP、顽固不读环境变量的客户端 | 没给管理员/root 权限导致 TUN 启动失败；开着 TUN 打国服游戏或连公司 VPN 冲突 |
| **第 5 步：处理系统级隔离特例** | 解除 UWP 回环限制、切 WSL2 镜像网络、检查手机端分应用白名单与 QUIC | 微软商店应用、WSL2 Ubuntu、Android/iOS 个别死活不走流量的 App | 以为开了 TUN 就万事大吉，结果 WSL2 或浏览器 QUIC UDP 443 绕开了规则 |

如果你平时懒得折腾命令行、只想“点一个开关让电脑上 90% 的软件全走代理”，直接看下面**办法一（TUN 模式）**；如果你是写代码的，不想开全局虚拟网卡影响公司内网或游戏延迟，重点看**办法二和办法三**。

---

## 办法一：开 TUN 模式，一次解决大部分疑难杂症

如果把“系统代理”比作门岗的指路牌，那 **TUN 模式（虚拟网卡模式）** 就是直接在小区唯一出口修了一道自动抬杆的安检门——无论软件自己想不想走代理、支不支持读环境变量，只要它想发 IP 数据包出去，系统内核路由表都会把包直接丢进客户端虚拟出来的那块网卡（比如 `Meta` 或 `sing-tun`）。

代理内核（mihomo 或 sing-box）拿到数据包后，再根据你的规则表（Rule）判断：访问国内 IP/域名就放行直连，访问 GitHub、Discord、OpenAI 或游戏海外服务器就封装进节点转发。关于虚拟网卡更细的转发原理，也可以看站内的 [TUN 模式原理解析](/wiki/tun-mode/)。

### 主流客户端开启 TUN 的实操要点

不同客户端的界面长得不一样，但核心前提永远只有两个：**提权（管理员/Service Mode）** 和 **DNS 接管**。

1. **[Clash Verge Rev](/clients/clash-verge-rev/)（Windows / macOS / Linux）**
   - 第一步别急着拨 TUN 开关，先去「设置 -> Clash 设置 -> 服务模式（Service Mode）」点安装并启动服务。Windows 下如果不装服务模式直接开 TUN，要么权限不够直接报错红字，要么退出软件后残留虚拟网卡路由导致彻底断网。
   - 安装完服务模式（旁边出现绿色运行标记或提示已激活），回到主开关打开 **TUN 模式**。
   - 点开 TUN 模式旁边的设置齿轮：
     - **堆栈（Stack）**：Windows 10/11 推荐先用 `Mixed`（混合栈，TCP 走 system、UDP 走 gvisor，兼容性和性能平衡得最好）；如果和 Docker Desktop、VMware 或部分游戏反作弊驱动冲突，改成 `gVisor`。macOS 通常用 `System` 或 `Mixed`。
     - **DNS 劫持（DNS Hijack）**：保持默认 `any:53`，确保系统及各类软件发出的 DNS 查询（包括 UDP 53）被虚拟网卡拦住，否则域名前端解析出污染 IP，流量进了 TUN 照样连不上。
     - **严格路由（Strict Route）**：普通场景可打开防泄漏，但如果你发现开启后局域网共享、打印机或虚拟机断联，关掉它即可。

2. **[v2rayN](/clients/v2rayn/)（Windows）**
   - 必须右键图标**以管理员身份运行**（或者在设置里配置好提权模式），否则底部“启用 Tun”开关切过去会直接提示失败。
   - 内核方面，新版 v2rayN 的 TUN 功能底层调用的是 `sing-box` 内核，开启前确认客户端目录下已经更新好了最新的 `sing-box` 核心文件。
   - 勾选底部的 **启用 Tun** 后，原本的“清除系统代理”可以选上——**开 TUN 的时候不需要再叠加打开系统代理**，两个同时开虽然多数时候能共存，但部分软件会出现二次转发或端口回环异常，只开 TUN 最干净。

3. **macOS 与 [Sing-box](/clients/sing-box/) 原生客户端**
   - macOS 对虚拟网卡权限管得很严，无论用 Clash Verge Rev、Stash 还是 Sing-box GUI，首次开启 TUN 都会弹出系统密码框或“系统扩展已阻挡”提示，必须去「系统设置 -> 隐私与安全性」点允许加载。macOS 具体的客户端搭配与权限排查可参考 [macOS 客户端指南](/clients/macos/)。

### 为什么不建议所有人 24 小时无脑开着 TUN？

TUN 模式确实爽，一开就治好绝大多数软件不走代理的毛病，但用久了你一定会撞上这四个副作用：

- **公司 VPN / 零信任客户端打架**：像 EasyConnect、AnyConnect、WireGuard、Tailscale 这类同样靠虚拟网卡和改路由表工作的工具，和 TUN 同时开极易抢夺默认路由表（`0.0.0.0/0`），后果是两边一起掉线。
- **P2P / 网盘下载烧光流量**：如果规则库里漏掉了某个冷门下载器或 BT Tracker 域名，走普通系统代理时下载器根本不看代理，没事；一旦开了 TUN，几百 GB 流量一晚上就能把月付套餐吸干。
- **国产联机游戏延迟暴涨或防作弊拦截**：部分反作弊系统（比如某些 FPS 游戏的内核级反作弊）看到可疑虚拟网卡或异常路由会直接拒绝启动或踢出房间。
- **局域网和宿主机容器互访异常**：不配置 `route-exclude-address` 的话，Docker 容器、WSL2 或虚拟机网段容易被一起吸进 TUN 隧道里打转。

所以日常最稳的策略是：**平时只开“系统代理 + 规则模式”应付浏览器和日常桌面应用；终端写代码走环境变量；只有遇到真正油盐不进的顽固客户端或需要全局接管时，再把 TUN 拨开。**

---

## 办法二：给终端设置代理环境变量

程序员和运维遇到“浏览器能上、`curl` / `git` / `pip` / `uv` 不走代理”，九成不需要动 TUN，往当前终端会话注入代理环境变量就够了，干净、可随时撤回、不干扰其他软件。

### 第一步：先别抄 `7890`，确认你本机真实端口号

网上教程清一色让你写 `127.0.0.1:7890`，但 2026 年大家手里的客户端早换了一轮：
- **Clash Verge Rev / Mihomo Party** 新版默认混合端口通常是 **`7897`**（HTTP 和 SOCKS5 共用这一个端口）；
- 传统 Clash / ClashX 默认端口是 **`7890`**；
- **v2rayN** 默认 HTTP 端口是 **`10809`**，SOCKS5 端口是 **`10808`**；
- 部分梯子自研客户端（比如光年梯、快狸、速界、边缘节点各自的官方端）端口各有设定，有的用 `7890`，有的用 `1080` 或随机高端口。

**最准的办法**：不要猜，直接在终端验证哪个端口处于 `LISTENING` 状态：

```powershell
# Windows PowerShell 查看常见代理端口是否在监听
netstat -ano | Select-String -Pattern "7890|7897|10808|10809|2080"
```

```bash
# macOS / Linux 查看本地监听端口
lsof -iTCP -sTCP:LISTEN -P -n | grep -E "7890|7897|10808|10809|2080"
```

确认端口（以下示例统一用 `7897`，你实操时替换成自己查到的端口）后再往下设置。

### 第二步：各系统终端临时生效命令

**1. Windows PowerShell（最常用）**

```powershell
$env:HTTP_PROXY="http://127.0.0.1:7897"
$env:HTTPS_PROXY="http://127.0.0.1:7897"
$env:ALL_PROXY="socks5://127.0.0.1:7897"
$env:NO_PROXY="localhost,127.0.0.1,::1,192.168.0.0/16,10.0.0.0/8"
```

注意一个极容易写错的细节：**`$env:HTTPS_PROXY` 等号右边的协议头依然是 `http://`，千万不要写成 `https://127.0.0.1:7897`！** 这里的 `http://` 指的是“你本机代理客户端提供的代理协议类型是 HTTP 代理”，而不是说它不能转发 HTTPS 网站。你写成了 `https://`，`curl` 和 `pip` 就会尝试用 TLS 去握手你本地那个明文监听的 `7897` 端口，瞬间报 `WRONG_VERSION_NUMBER` 或 `SSLEOFError`。

**2. Windows CMD（传统命令提示符）**

CMD 里不能用 `$env:`，也没有引号包裹赋值（加了引号反而会把引号本身当成 URL 的一部分！）：

```cmd
set http_proxy=http://127.0.0.1:7897
set https_proxy=http://127.0.0.1:7897
set all_proxy=socks5://127.0.0.1:7897
set no_proxy=localhost,127.0.0.1,::1
```

**3. macOS / Linux（Zsh / Bash）**

Linux 和 macOS 下的程序对环境变量大小写非常挑剔：`curl`、`git` 认小写 `http_proxy`，部分 Python 库、Go 工具和 Node 脚本只认大写 `HTTP_PROXY`。稳妥做法是大小写一起导出一份，同时加上 `NO_PROXY`：

```bash
export http_proxy="http://127.0.0.1:7897"
export https_proxy="http://127.0.0.1:7897"
export all_proxy="socks5://127.0.0.1:7897"
export HTTP_PROXY="$http_proxy"
export HTTPS_PROXY="$https_proxy"
export ALL_PROXY="$all_proxy"
export no_proxy="localhost,127.0.0.1,::1,.local,192.168.0.0/16,10.0.0.0/8"
export NO_PROXY="$no_proxy"
```

### 第三步：怎么验证终端真的走通了代理？

别用 `ping google.com` 来测试！**记住一条铁律：`ping` 走的是 ICMP 协议，HTTP/SOCKS 代理环境变量完全不管 ICMP**。哪怕你终端代理配得完美无缺，`ping google.com` 在国内依然是 100% 丢包或超时。

真正有效的测试命令是 `curl`：

```bash
curl -I -v https://www.google.com
```

看到第一行返回 `Connected to 127.0.0.1 (127.0.0.1) port 7897` 紧接着吐出 `HTTP/1.1 200 OK` 或 `HTTP/2 200`，才说明终端代理链路彻底打通了。想看当前终端出口 IP 是不是已经变成了梯子落地机 IP，可以再跑一句：

```bash
curl -s https://api.ipify.org
```

*(Windows PowerShell 里要注意：`curl` 默认是 `Invoke-WebRequest` 的别名，实测建议直接敲 `curl.exe -I https://www.google.com`，调用真正的原生 curl 可执行文件，输出信息和 Linux/macOS 完全一致。)*

### 让终端代理设置一直生效（别用错“永久写入”姿势）

很多人为了省事，直接把上面那四行 `export` 写死进 `~/.zshrc` 或者 Windows 系统高级环境变量里。我非常不建议这么干——只要你某天忘了开代理客户端，或者正在本地跑前后端联调、请求内网接口，所有没配 `NO_PROXY` 的脚本都会被强制送往 `127.0.0.1:7897` 然后全部 `Connection refused`。

更老练的做法是在配置文件里定义三个快捷函数：**平时终端干净无代理，需要拉代码或跑脚本时敲一下 `proxy_on`，用完敲 `proxy_off`，随时 `proxy_status` 看状态。** 如果你确实需要一开终端就默认挂着，也能在不需要时一行关掉。

**macOS / Linux（写入 `~/.zshrc` 或 `~/.bashrc`）：**

```bash
# 终端代理快捷开关（端口按需改为自己的 7897 / 7890 / 10809）
PROXY_PORT="7897"

proxy_on() {
  export http_proxy="http://127.0.0.1:${PROXY_PORT}"
  export https_proxy="http://127.0.0.1:${PROXY_PORT}"
  export all_proxy="socks5://127.0.0.1:${PROXY_PORT}"
  export HTTP_PROXY="$http_proxy"
  export HTTPS_PROXY="$https_proxy"
  export ALL_PROXY="$all_proxy"
  export no_proxy="localhost,127.0.0.1,::1,.local,192.168.0.0/16,10.0.0.0/8"
  export NO_PROXY="$no_proxy"
  echo "终端代理已开启 -> 127.0.0.1:${PROXY_PORT}"
}

proxy_off() {
  unset http_proxy https_proxy all_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY no_proxy NO_PROXY
  echo "终端代理已关闭"
}

proxy_status() {
  if [ -n "$https_proxy" ] || [ -n "$HTTPS_PROXY" ]; then
    echo "当前代理: ${https_proxy:-$HTTPS_PROXY}"
  else
    echo "当前终端未启用代理"
  fi
}
```

保存后执行 `source ~/.zshrc` 立即生效。如果某台专用于跑海外自动化任务的机器确实希望每次新开终端自动带上代理，只需在上面函数体后面顺手加一行 `proxy_on >/dev/null` 即可，保留随时 `proxy_off` 的退路。

**Windows PowerShell（写入 `$PROFILE`）：**

先在 PowerShell 里检查配置文件路径是否存在，没有就新建一个：

```powershell
if (!(Test-Path -Path $PROFILE)) { New-Item -ItemType File -Path $PROFILE -Force }
notepad $PROFILE
```

把下面几段函数粘进去保存（重启 PowerShell 后直接敲 `proxy_on` / `proxy_off`）：

```powershell
$Script:ProxyPort = 7897

function proxy_on {
    $env:HTTP_PROXY  = "http://127.0.0.1:$Script:ProxyPort"
    $env:HTTPS_PROXY = "http://127.0.0.1:$Script:ProxyPort"
    $env:ALL_PROXY   = "socks5://127.0.0.1:$Script:ProxyPort"
    $env:NO_PROXY    = "localhost,127.0.0.1,::1,192.168.0.0/16,10.0.0.0/8"
    Write-Host "PowerShell 代理已开启 -> 127.0.0.1:$Script:ProxyPort" -ForegroundColor Green
}

function proxy_off {
    Remove-Item Env:HTTP_PROXY, Env:HTTPS_PROXY, Env:ALL_PROXY, Env:NO_PROXY -ErrorAction SilentlyContinue
    Write-Host "PowerShell 代理已关闭" -ForegroundColor Yellow
}

function proxy_status {
    if ($env:HTTPS_PROXY) {
        Write-Host "当前代理: $env:HTTPS_PROXY" -ForegroundColor Cyan
    } else {
        Write-Host "当前终端未启用代理" -ForegroundColor Gray
    }
}
```

---

## 办法三：给开发工具单独配置代理（Git、包管理器、Docker）

有时候你并不想每次开终端都敲 `proxy_on`，或者像 Docker Daemon 这种运行在系统后台的守护进程根本不理会你当前终端窗口里的环境变量。这时候就得给具体工具做持久化专项配置。

### 1. Git 走代理：把 HTTPS 和 SSH 分开治

Git 拉代码卡住，99% 的人只会去网上搜全局 `git config --global http.proxy`，结果一配完 GitHub 是快了，公司的内部 GitLab、Gitee 反而全挂了。**最优雅的写法是按域名精准配置代理。**

**情况 A：使用 `https://github.com/...` 克隆（HTTPS 协议）**

只让 `github.com` 走代理，其他内网仓库和国内托管平台全直连：

```bash
git config --global http.https://github.com.proxy http://127.0.0.1:7897
```

如果想让所有 HTTPS 仓库都走代理，再这样写：

```bash
git config --global http.proxy http://127.0.0.1:7897
git config --global https.proxy http://127.0.0.1:7897
```

*清理回退命令：`git config --global --unset http.https://github.com.proxy` 或 `--unset http.proxy`。*

**情况 B：使用 `git@github.com:...` 克隆（SSH 协议）——最常见踩坑点**

很多人明明配了上面的 `http.proxy`，或者开了系统代理，可一跑 `git clone git@github.com:xxx/yyy.git` 照样卡到超时报错 `Connection closed by remote host`。原因很简单：**`git@` 走的是 SSH 协议（默认 22 端口），根本不读 Git 的 `http.proxy` 设置！**

解决 SSH 走代理有两种写法，都配在用户目录下的 `~/.ssh/config`（Windows 在 `C:\Users\你的用户名\.ssh\config`，没有就新建无后缀文件）：

- **方法 1（走本地代理端口转发，推荐）**：
  - **Windows**（装了 Git for Windows 就自带 `connect.exe`）：
    ```sshconfig
    Host github.com
        User git
        Hostname github.com
        ProxyCommand "C:/Program Files/Git/mingw64/bin/connect.exe" -S 127.0.0.1:7897 %h %p
    ```
    *(注：如果客户端只开了纯 HTTP 端口如 v2rayN 的 `10809`，把 `-S` 改成 `-H` 即可；如果走 SOCKS5 端口 `10808`，就写 `-S 127.0.0.1:10808`。)*
  - **macOS / Linux**（用系统自带 `nc`）：
    ```sshconfig
    Host github.com
        User git
        Hostname github.com
        ProxyCommand nc -X 5 -x 127.0.0.1:7897 %h %p
    ```
    *(若用 HTTP 代理端口，把 `-X 5` 改成 `-X connect`)*

- **方法 2（不走代理，走 GitHub 官方 443 备用通道）**：如果 22 端口仅仅是被校园网/公司网关封了、而你的梯子又不方便配合 `connect`，可以把 GitHub 的 SSH 端口切到 `443`：
  ```sshconfig
  Host github.com
      Hostname ssh.github.com
      Port 443
      User git
  ```

配好之后跑一句 `ssh -T git@github.com`，看到 `Hi xxx! You've successfully authenticated` 就一次搞定了。

### 2. Python（pip / uv / conda）

- **pip**：只要当前终端运行了前面的 `proxy_on`，`pip` 会直接吃环境变量。临时单次也可以直接带参数：
  ```bash
  pip install openai -i https://pypi.org/simple --proxy http://127.0.0.1:7897
  ```
  *避坑提醒*：如果你以前往 `pip.ini` / `pip.conf` 写过国内清华/阿里镜像源，开着代理去拉国内镜像反而可能因为梯子中转绕远变慢或 SSL 证书异常。走代理时切回官方源 `pypi.org`，用国内源时就别挂代理，别混着来。
- **uv**：这两年极火的 Rust 写的高速 Python 包管理工具 `uv`，原生直接识别标准环境变量 `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY`，运行 `proxy_on` 后执行 `uv sync` 或 `uv pip install` 极其丝滑。部分企业自签证书环境下如果报证书校验错，可配合 `uv --native-tls` 参数使用系统证书库。
- **conda**：除了认环境变量，也可以写入 `~/.condarc` 里的 `proxy_servers` 字段：
  ```yaml
  proxy_servers:
    http: http://127.0.0.1:7897
    https: http://127.0.0.1:7897
  ```

### 3. Node.js（npm / pnpm / yarn）与 Go / Cargo

- **npm / pnpm**：
  ```bash
  npm config set proxy http://127.0.0.1:7897
  npm config set https-proxy http://127.0.0.1:7897
  ```
  `pnpm` 与 `npm` 共享或沿用环境变量即可。同样注意：一旦设置了 `proxy`，如果原本切了 `npmmirror` 国内源，建议删掉国内源或加到 `noproxy`；还原命令是 `npm config delete proxy` 和 `npm config delete https-proxy`。
- **Go**：拉官方模块代理 `proxy.golang.org` 或直接走 GitHub 私有库时，除了终端环境变量，常见搭配是：
  ```bash
  go env -w GOPROXY=https://proxy.golang.org,direct
  ```
  配好终端 `proxy_on` 后拉海外冷门库非常稳；如果是国内日常开发不想耗流量，平时把 `GOPROXY` 设为 `https://goproxy.cn,direct` 更省事。
- **Rust（Cargo）**：除了识别终端环境变量，在 `~/.cargo/config.toml` 里可以持久化写死：
  ```toml
  [http]
  proxy = "127.0.0.1:7897"
  ```

### 4. Docker 拉取镜像与 Build 构建（最容易迷糊的地方）

很多后端工程师纳闷：“我终端里都 `proxy_on` 了，为什么 `docker pull` 还是卡死不动？”

原因在于：**你敲的 `docker` 只是个客户端命令行工具，`docker pull` 真正建立网络连接去拉取镜像层的是后台运行的 `dockerd`（Docker Daemon）守护进程！** 后台服务根本不会继承你当前 Shell 窗口里的 `export http_proxy`。

**Linux 服务器 / 本地 Docker Engine 正确改法（systemd drop-in）：**

1. 创建配置目录与文件：
   ```bash
   sudo mkdir -p /etc/systemd/system/docker.service.d
   sudo nano /etc/systemd/system/docker.service.d/http-proxy.conf
   ```
2. 填入你的代理（注意若 Docker 内部或国内源需要直连，务必配好 `NO_PROXY`）：
   ```ini
   [Service]
   Environment="HTTP_PROXY=http://127.0.0.1:7897"
   Environment="HTTPS_PROXY=http://127.0.0.1:7897"
   Environment="NO_PROXY=localhost,127.0.0.1,docker.mirrors.ustc.edu.cn"
   ```
3. 重载配置并重启 Docker：
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl restart docker
   docker info | grep -i proxy   # 验证是否已生效
   ```

**Windows / macOS Docker Desktop 用户：**
更简单——直接在图形界面右上角齿轮进入 `Settings -> Resources -> Proxies`，打开 `Manual proxy configuration`，在 Web Server (HTTP) 和 Secure Web Server (HTTPS) 里填入 `http://127.0.0.1:7897`（Windows/macOS 宿主机的 Docker Desktop 会自动把它桥接给内部的 VM），点 `Apply & restart` 即可。

至于 `docker build` 过程中容器内部执行 `apt-get`、`pip` 也要走代理怎么办？上面写的是拉镜像（pull）用的 Daemon 代理；构建阶段如果想让容器里也走宿主机代理，可以在命令行传参，注意容器里的 `127.0.0.1` 是容器自己，必须写 `host.docker.internal`（且客户端要打开“允许局域网连接”）：

```bash
docker build --build-arg HTTP_PROXY=http://host.docker.internal:7897 --build-arg HTTPS_PROXY=http://host.docker.internal:7897 -t myapp .
```

---

## 桌面软件自带的代理设置怎么填？

对于自身菜单里本来就留了“代理设置（Proxy Settings）”的软件，**直接填它自己的代理开关，往往比开全局 TUN 更稳、也不影响其他程序**。

这里有三个通用填法原则，照着填基本不会错：
1. **地址永远优先写 `127.0.0.1`，尽量别写 `localhost`**：Windows 和 macOS 开启 IPv6 后，`localhost` 有时会被优先解析成 `::1`。如果你的代理客户端只监听了 IPv4 的 `127.0.0.1`，填 `localhost` 就会随机抽风连不上。
2. **协议和端口必须一一对应**：Clash Verge Rev 的混合端口（如 `7897`）同时支持 HTTP 和 SOCKS5；而 v2rayN 把协议拆开了——`10809` 是 HTTP，`10808` 是 SOCKS5，填反了一定握手失败。
3. **用户名和密码留空**：本地回环默认不需要账号密码认证，除非你自己去客户端设置了局域网认证。

| 常见软件 | 是否自带代理设置 | 推荐填写方法与注意点 |
| :--- | :--- | :--- |
| **Telegram Desktop** | 自带（极好用） | 「设置 -> 高级 -> 连接类型」选 **使用自定义代理**；选 **SOCKS5** 或 **HTTP**，主机填 `127.0.0.1`，端口填 `7897`（v2rayN 走 SOCKS5 填 `10808`）。建议关闭客户端内的“IPv6”，否则部分只支持 v4 的节点会卡“正在连接中” |
| **Discord** | 不自带（极倔） | 桌面版 Discord 虽是 Electron 套壳，但更新模块和语音通道（走 UDP）经常无视系统代理。如果只是文字频道打不开、语音断联，直接开 **TUN 模式** 是一步到位的解法 |
| **Steam** | 半支持 | 商店和社区浏览器页面读系统代理，但下载测速和部分联机大厅走直连 Socket。**千万别强行把 Steam 游戏下载流量全塞进代理节点**，不仅瞬间烧光月付流量，速度也未必比国内直连 CDN 快；只需要社区/商店流畅时，配合规则模式即可 |
| **Spotify** | 自带 | 登录界面右上角（或设置最底部展开高级设置）有 Proxy Type，选 **HTTP** 或 **SOCKS5**，填 `127.0.0.1` 和对应端口。注意 Spotify 免费版每 14 天校验一次账号归属地 IP，需配合对应地区节点登录 |
| **qBittorrent / BT 工具** | 自带（慎填） | 除非你在下海外极其冷门的开源镜像且 Tracker 被屏蔽，否则**强烈建议让 BT 下载器保持无代理直连**。梯子普遍禁 BT/PT，哪怕不封号，P2P 并发连接数也能把代理内核拖死、顺便把几百 GB 流量一夜清零 |

---

## Windows 商店应用：为什么会撞上“回环限制”？

如果你用的是 Windows 10/11，一定遇到过这种邪门情况：系统代理开着、TUN 没开，Chrome 上网飞快，但 **Microsoft Store、Xbox 应用、Edge 侧边栏部分功能、甚至装在商店里的某些客户端或 WSL 辅助工具**，提示“请检查你的网络连接”，压根没法联网。

这不是你的梯子挂了，也不是端口错了，而是微软给 **UWP（Universal Windows Platform）商店应用** 写死的安全机制——**AppContainer 网络隔离（Loopback 限制）**。

微软为了防止沙盒里的商店应用扫描本机后台服务，默认**禁止 UWP 进程向 `127.0.0.1` 或 `localhost` 发起网络连接**。而你的代理客户端刚好就监听在 `127.0.0.1:7897`。结果就是：UWP 应用老实读了系统代理“去 `127.0.0.1:7897` 找代理”，转头一发请求就被 Windows 防火墙内核一脚踹回来。

**解决 UWP 回环限制有三种办法：**

1. **用客户端内置工具一键放行（最省事）**
   在 **Clash Verge Rev** 的「设置 -> Clash 设置 -> UWP 工具」里，直接点击打开回环豁免工具，勾选你需要联网的商店应用（或点击“Exempt All”全选），点 **Save Changes** 即可。v2rayN 菜单里也内置了 **EnableLoopback** 工具，操作完全一样。
2. **管理员 PowerShell 手动放行单个应用**
   如果你只希望给某个具体应用（例如 Xbox 或微软商店）解绑，先查它的包名，再用 `CheckNetIsolation` 放行：
   ```powershell
   # 查包名（比如搜 Store 或 Xbox）
   Get-AppxPackage | Where-Object {$_.Name -like "*WindowsStore*"} | Select-Object PackageFamilyName

   # 放入回环豁免名单（需要管理员身份运行 PowerShell）
   CheckNetIsolation LoopbackExempt -a -n="Microsoft.WindowsStore_8wekyb3d8bbwe"
   ```
3. **直接开 TUN 模式**
   因为 TUN 虚拟网卡走的是虚拟局域网路由而不是 `127.0.0.1` 本地回环，开启 TUN 模式后，所有 UWP 应用会自动绕过这个限制正常走代理。

---

## 编辑器、IDE、WSL2 和个别浏览器的例外

写代码的人踩得最深的坑，往往不在浏览器，而在编辑器、IDE 和本地子系统里。

### 1. VS Code 与 Cursor

VS Code 和 Cursor 虽然看起来像浏览器，但**插件市场拉取、内置 AI 对话补全、终端集成进程、以及 Remote-SSH 远端初始化**，在网络策略上经常各自为政。

- **编辑器本体设置**：按 `Ctrl + ,`（macOS 为 `Cmd + ,`）打开 Settings，搜索 `proxy`：
  - `Http: Proxy`：填入 `http://127.0.0.1:7897`（如果不填，留空时它会尝试读取系统代理或环境变量，但经常抽风）。
  - `Http: Proxy Support`：默认值可能是 `override`，建议在网络抽风时改成 `on` 或 `fallback` 来回切一次试试；若用公司/自研小众梯子偶发证书校验警告，临时排查时可查看 `Http: Proxy Strict SSL`。
- **Cursor 专属提醒**：Cursor 的代码补全和 Agent 调用对长连接稳定性、节点地区极其敏感，光本地配好 `http.proxy` 还不够，如果你选的节点本身被 Anthropic / OpenAI 风控（比如部分香港 IP），表现出来一样是“一直转圈、Connection failed”。关于开发 AI 工具的端口与节点选择，可以配合看 [Cursor 代理配置与节点避坑](/ai/cursor/) 和 [Claude Code 实战配置](/ai/claude-code/)。
- **Remote-SSH 连不上远端或卡在 `Downloading VS Code Server`**：这个卡住一般分两头——如果是**本地连不上远端服务器**，在 `~/.ssh/config` 配 `ProxyCommand`；如果是**远端海外/国内云服务器自己下载 `vscode-server` 慢到超时**，可以在本地开启 `remote.SSH.allowLocalServerDownload`（在 VS Code 设置里搜 `Local Server Download`，改为 `always`），让你的本地电脑先把服务端安装包通过梯子下好，再通过 SSH 传给远端服务器，极其好用！

### 2. JetBrains 全家桶（IDEA / PyCharm / GoLand / WebStorm）

JetBrains 的 JVM 网络栈经常不理会 Windows 的系统代理热切换，尤其是你在写代码途中才把客户端开关拨开，IDE 往往完全无感。

正确改法：打开 `Settings -> Appearance & Behavior -> System Settings -> HTTP Proxy`：
- 选 **Auto-detect proxy settings** 有时能认，但最稳妥的是直接点选 **Manual proxy configuration**；
- 协议选 **HTTP**（或 SOCKS），Host name 填 `127.0.0.1`，Port number 填 `7897`；
- 下面点一下 **Check connection**，输 `https://www.google.com` 测通了再点 OK。

### 3. 个别浏览器的例外：Firefox 与 Chrome/Edge 的暗坑

- **Firefox（火狐）**：不少老用户习惯装两个浏览器分工干活，结果发现 Chrome 飞快、Firefox 死活上不去网。去 Firefox 右上角 `Settings -> General -> 最底部的 Network Settings`，你会发现它默认有时候停留在 **No proxy**，或者用了自己的内置 **DNS over HTTPS（DoH）**。把代理改为 **Use system proxy settings**（或者手动填本地端口），并检查 DoH 是否导致规则分流失效。
- **Chrome / Edge 为什么有时候开了“规则模式”某网站依然直连或连不上？**
  两个高频原因：
  1. **QUIC（HTTP/3）绕过**：新版 Chrome/Edge 默认开启 Experimental QUIC protocol，走的是 **UDP 443** 端口。如果你只开了系统代理（HTTP 系统代理不代理浏览器 QUIC UDP 流量），或者代理规则没正确接管 UDP 443，某些海外网站会直接发 UDP 出去被墙拦截。解决要么开 TUN 模式，要么在 `chrome://flags`（Edge 为 `edge://flags`）里搜 `QUIC` 并设为 **Disabled**。
  2. **浏览器自带安全 DNS（DoH）**：在浏览器「隐私与安全 -> 安全」里关掉“使用安全 DNS”，否则浏览器自己向外部 DoH 服务器查出了真实或污染 IP，跳过代理客户端的 Fake-IP 解析，分流规则当场失灵。
  3. **多开隔离专用代理**：测试需要挂独立代理的页面时，可以用命令行参数启动一个独立实例：`chrome.exe --proxy-server="socks5://127.0.0.1:7897" --user-data-dir="C:\temp\chrome-proxy"`，甚至加上 `--proxy-bypass-list="*.internal;localhost"`。

### 4. Windows WSL2（Ubuntu / Debian 子系统）

Windows 程序员几乎人手一个 WSL2，但它堪称“最会假装没网”的环境：**宿主机 Windows 上开着系统代理甚至开了普通配置的 TUN，WSL2 里敲 `curl https://google.com` 照样无限卡死。**

因为传统模式下 WSL2 运行在一个独立的 Hyper-V NAT 虚拟子网里，WSL2 里的 `127.0.0.1` 是 Linux 虚拟机自己，不是 Windows 宿主机！

**彻底根治的两种方案（2026 年首推第一种）：**

- **方案 A（Windows 11 22H2 及以上，一步到位镜像模式）**：
  在 Windows 用户目录 `C:\Users\你的用户名\.wslconfig` 里写入：
  ```ini
  [wsl2]
  networkingMode=mirrored
  autoProxy=true
  dnsTunneling=true
  ```
  保存后在 PowerShell 执行 `wsl --shutdown` 重启子系统。镜像模式下 WSL2 和宿主机共享回环网络，Windows 上的 `127.0.0.1:7897` 和系统代理会自动映射到 WSL2 里，再也不用改宿主机 IP 脚本。
- **方案 B（老版本 Windows 10 / 传统 NAT 模式）**：
  1. 在你的代理客户端打开 **允许局域网连接（Allow LAN）**；
  2. 确保 Windows 防火墙放行了 `vEthernet (WSL)` 虚拟网卡访问代理端口；
  3. 在 WSL2 里通过默认网关拿到宿主机 IP 并设为代理：
     ```bash
     export HOST_IP=$(ip route show | grep -i default | awk '{ print $3}')
     export http_proxy="http://${HOST_IP}:7897"
     export https_proxy="http://${HOST_IP}:7897"
     ```

---

## 游戏：UDP 转发、节点位置与联机延迟

“为什么打开梯子浏览器秒开，一进外服游戏还是掉线、语音连不上、或者大厅显示 NAT 类型严格（Strict）？”

游戏和网页请求完全是两套逻辑：网页主要走 TCP 短连接，偶发丢包重传几十毫秒人眼根本看不出来；而实时联机游戏、语音开黑、P2P 匹配几乎全部依赖 **UDP 协议** 对低抖动和低丢包的苛刻要求。

1. **系统代理对游戏几乎零作用**：因为 HTTP 系统代理本质上只管 TCP 流量，游戏进程既不看系统代理设置，也没法靠 HTTP 代理去发游戏 UDP 状态包。想让电脑上的游戏走代理，**必须开客户端的 TUN 模式**，并在节点/客户端里确认已经勾选了 **开启 UDP 转发（UDP Relay）**。
2. **别只盯着带宽测速看，要看节点物理位置和 NAT 类型**：
   - 日服/韩服游戏（如部分日系联机、Apex 日服）：优先选日本或台湾节点，物理距离近，延迟正常在 45~75ms 区间；
   - 港服/东南亚服：香港、新加坡或马来西亚节点（其中边缘节点甚至带了少见的马来西亚节点）；
   - **一定要看重线路底层是不是真专线（IEPL/IPLC）**。普通公网中转梯子一到晚高峰国际出口一拥堵，TCP 网页还能缓冲加载，UDP 游戏包直接 15% 丢包让你瞬移回城；而走过境专线（参考 [IEPL 专线原理](/network/iepl/) 和 [IPLC 专线解析](/network/iplc/)）晚高峰抖动极小，才有联机打游戏的底气。
3. **规则分流比开“全局”更重要**：千万别为了打某个外服游戏开纯全局。正确姿势是开 **TUN + 规则（Rule）模式**，保证国服游戏、国内游戏平台 CDN 下载依然直连不耗流量，只让海外游戏登录服务器和战局 IP 走低延迟专线。当然，如果遇到极其冷门的独立联机游戏，专用游戏加速盒在路由表调优和极速多线补包上仍有特定优势，梯子的核心强项依然是全场景网络访问与开发/流媒体/轻中度海外联机兼顾。

---

## 手机上某个 App 不走代理：检查分应用代理与协议漏流

桌面端说完，再看手机端最常见的一幕：手机挂着代理，Safari / Chrome 上 Google 飞快，偏偏某个海外工具 App 一直加载转圈，或者某个本地软件被错划进去了。

### Android 端：重点查“分应用代理（Per-App Proxy）”

安卓系统原生允许 VPNService 精细控制每一个 App 是否进入代理隧道。如果你用的是 [v2rayNG](/clients/v2rayng/) 或 [Clash Meta for Android](/clients/clash-meta-android/)（更多安卓客户端选择见 [Android 客户端指南](/clients/android/)），九成异常出在“白名单/黑名单模式选反了”：

- **白名单模式（仅勾选的应用走代理）**：你装了个新 App，忘了进分应用列表把它勾上，它就会永远直连，外面怎么切节点都没用。
- **黑名单模式（勾选的应用绕过代理）**：平时为了防止国内银行、网约车、外卖 App 卡顿会把它们勾选绕过，如果不小心手滑勾到了某个海外 App 或系统组件（比如 Google Play 服务框架、Android System WebView），这个 App 也会直接哑火。
- **额外暗坑**：安卓上个别国内大厂 App 或自带 HTTPDNS 缓存的客户端，哪怕走了 VPN 隧道，因为请求直接向内置硬编码 IP 发包而不走标准系统 DNS，规则模式匹配不到域名就可能误放行直连。

### iOS 端（iPhone / iPad）：没有按 App 图标分流，得查规则与连接日志

很多从安卓换到 iPhone 的用户，打开 [Shadowrocket](/clients/shadowrocket/) 或 [Stash](/clients/stash/) 找了半天找不到“分应用代理”开关。

原因在于苹果 iOS 系统的沙盒机制（NEPacketTunnelProvider）：**苹果不开放“按具体某个 App 图标决定是否走 VPN”的接口给第三方代理软件**（详细对比可看 [iPhone 代理客户端指南](/clients/iphone/)）。所有 App 的流量要么一起过虚拟网卡，要么靠**域名（DOMAIN）、IP 段（IP-CIDR）、或者有限的 `PROCESS-NAME` 进程规则**来分流。

iPhone 上遇到某个特定 App 不走代理，按这三步抓真凶：
1. 打开 Shadowrocket 的 **日志/连接（Connections）** 或 Stash 的实时请求面板；
2. 切回那个连不上的 App 刷新一次，立刻切回代理客户端看刚刚新增的请求记录；
3. 看这三条信息：
   - 如果记录显示是 **`DIRECT`（直连）**：说明你用的分流规则把它的域名错放进了直连列表，手动添加一条该域名的 `DOMAIN-SUFFIX` 走节点即可；
   - 如果压根连域名都没有、直接发往某个纯 IP 地址：把该 IP（或前两段归属网段）手动加入代理规则；
   - 如果大量请求显示 **`UDP 443` 被直接丢弃或卡死**：在规则里增加对 `AND,((PROTOCOL,UDP),(DST-PORT,443))` 的 `REJECT`（屏蔽 QUIC，逼迫 App 降级走更稳定的 HTTPS TCP 协议，很多海外视频和社交 App 靠这一招瞬间丝滑）。

---

## 常见报错翻译官：看到这几行英文直接对号入座

终端和工具一报错，满屏英文看着吓人，其实来来回回就那么几种固定病根。对照下面这张表，省下翻半天 Stack Overflow 的时间：

| 终端/软件原版报错信息 | 翻译成人话是什么意思 | 90% 的直接原因与改法 |
| :--- | :--- | :--- |
| `Failed to connect to 127.0.0.1 port 7897: Connection refused` / `ECONNREFUSED` | 敲了 `7897` 的门，但屋里没人应答 | 代理客户端压根没开，或者客户端实际监听的不是 `7897`（比如你用的是 `10809` 或 `7890`），用 `netstat`/`lsof` 查真实端口 |
| `ProxyError` + `SSLError(SSLEOFError)` / `wrong version number` | 对着明文 HTTP 代理端口强行发起了 TLS 加密握手 | 把 `https_proxy` 等号右边错写成了 `https://127.0.0.1:7897`！立刻把前面的 `https://` 改成 `http://` |
| `fatal: unable to access '...': Recv failure: Connection was reset` | 门推开了，但对面专线节点把连接掐断了 | 最常见于没配通代理直接裸连 GitHub 被重置；若确认已进代理仍报此错，是当前选中节点挂了或规则错走了直连，切节点重试 |
| `kex_exchange_identification: Connection closed by remote host` | SSH 握手阶段直接被断开 | `git clone git@github.com:...` 走了 22 端口而没有配 `~/.ssh/config` 的 `ProxyCommand`，按上文配好 `connect`/`nc` 或换 443 端口 |
| `407 Proxy Authentication Required` | 代理服务器找你要账号密码 | 少见于本地个人代理；多半是你在公司内网，环境变量被公司强制写成了企业网关代理，检查或覆盖 `HTTP_PROXY` |
| `TLS handshake timeout` / `Client.Timeout exceeded` | 连上了节点，但节点到目标服务器握手超时 | 本地到客户端这一段通了，问题出在**梯子节点本身太慢、被目标站拉黑或跨海丢包**，换个低延迟地区节点 |
| `TUN interface create failed` / `Access is denied` | 权限不足，系统不让创建虚拟网卡 | Windows 没装 Service Mode 或未以管理员运行客户端；macOS 隐私与安全里没点允许系统扩展 |
| `no such host` / `DNS resolution failed` | 域名解析不出 IP | 开启 TUN 后 Fake-IP 缓存残留，或本地网络 DNS 劫持失效；先关 TUN 重连一次，或者在网络设置里刷新本机 DNS 缓存 |

---

## 排查到底，如果还是慢或断流？结合 6 家精选专线做选型算账

写到这一步，你本地客户端、终端环境变量、Git SSH、Docker 和 TUN 开关如果都按上面调顺了，软件层面就已经没有任何障碍。

但实战里经常碰到另一种情况：本地配置全对，可终端拉依赖跑一半 `TLS handshake timeout`，Cursor 聊着聊着断线重连，或者开着 TUN 打个游戏晚高峰延迟抖成心电图。**问题往往不在你本机配错了什么，而是底层梯子本身的线路质量、客户端兼容性或者流量/设备机制没选对。**

比如最容易被忽视的一点：**有的梯子干脆不支持 Clash / v2rayN / Sing-box 通用订阅，你连导入配置写自己终端分流规则的机会都没有。**

下面结合「梯子指南」长期实测精选的 **6 家专线梯子（严格按综合表现 1 → 6 排序）**，专门从“软件走代理、终端开发、TUN 自由度、多设备同时在线、游戏与 AI 场景”的真实需求出发，把每家的底牌、价格单价、优惠码和短板摊开算清楚。

### 精选专线梯子核心参数与客户端适配对比

| 排名 | 梯子名称 | 线路与协议 | 客户端生态（对 TUN/终端开发友好度） | 主力套餐原价 | 优惠码 | 核心短板（直说） |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **光年梯** | IEPL 专线 · VLESS | **全兼容**：自研客户端 + Clash / Shadowrocket / v2rayN / Sing-box 通用订阅 | 年付小包 **¥89/年**（50GB/月）<br>月付 **¥18/月**（120GB）起 | `GNT80`（8 折） | 无不限时按量包 |
| **2** | **极连云** | IPLC 专线 · 不限设备 | **高自由度**：支持 Clash / Shadowrocket / v2rayN 等通用客户端 | 年付 **¥96/年**（60GB/月）<br>月付 **¥18/月**（100GB）起<br>不限时 **¥399/600GB** | `JLY888` | 18 元档比第 1 名少 20GB；无自研傻瓜端 |
| **3** | **快狸** | IEPL 专线 · VLESS | **全兼容**：自研客户端 + Clash / Shadowrocket 通用订阅 | 基础 **¥15/月**（50GB）<br>灵狸 **¥35/月**（250GB）起 | `kl888` | 缺百元内年付小包和不限时包；高流量单价偏贵 |
| **4** | **速界** | IEPL 专线 · VLESS | **全兼容**：自研客户端 + Clash / Shadowrocket 通用订阅（侧重 AI） | 基础 **¥15/月**（50GB）<br>极速版 **¥25/月**（130GB）起 | `sujie888` | 同流量段单价偏贵；流媒体非重点 |
| **5** | **边缘节点** | 全线 IEPL 专线（1 倍率）· VLESS · 含马来西亚 | **仅官方客户端**（不支持 Clash / 小火箭等第三方订阅导入） | 基础 **¥25/月**（100GB） | `xk808` | **不支持第三方客户端**；¥0.25/GB 入门单价最高 |
| **6** | **可信云** | IEPL 专线 · VLESS | **仅第三方通用订阅**（Clash / Shadowrocket 等） | 月付小包 **¥15/月**（60GB）<br>基础 **¥25/月**（150GB）起 | `kxy80`（8 折） | 无自研端；对 AI 与流媒体均无统一解锁保证；设备上限未写明 |

### 逐家拆解：不同用网习惯该怎么选、一年真花多少钱？

#### 第 1 名：光年梯（GuangNianTi）—— 折腾终端和新手上手的闭眼首选

- **官网跳转**：[前往光年梯官网](/go/guangnianti/) | **深度测评**：[光年梯深度测评](/reviews/guangnianti/)
- **线路与客户端**：IEPL 专线 + VLESS 协议，既提供新手一键使用的自研客户端，也完整开放 Clash / Shadowrocket / v2rayN / Sing-box 通用订阅。不管你想在 Clash Verge Rev 里精细调 TUN 堆栈和 `route-exclude-address`，还是给家里非技术背景的设备装个官端直接用，两边都吃得开。
- **套餐原价与真实算账**（叠加 8 折优惠码 `GNT80`）：
  - **限时年付小包（首推）**：原价 **¥89/年**（每月 50GB，折合 ¥7.4/月）；叠 `GNT80` 八折后一年仅 **¥71.2**，每月不到 **¥6**！如果平时只让 `git`、终端脚本、ChatGPT 和查资料走代理，不拿代理下载大电影，每月 50GB 绰绰有余。
  - **基础套餐**：原价 **¥18/月**（120GB/月，约 ¥0.15/GB）；叠 `GNT80` 后实付 **¥14.4/月**。同为 18 元档比极连云多出 20GB。
  - **大流量梯队**：晋级版 **¥34/月**（220GB/月）、专业版 **¥68/月**（450GB/月）、至尊版 **¥130/月**（超大流量档，以官网结算页实时标注为准）。
- **直说短板**：光年梯没有不限时按量包。如果你几个月才偶尔用一次外网、不希望月底清零，往下看第 2 名；但只要每月固定要开软件写代码或看剧，叠加 `GNT80` 后的光年梯几乎挑不出硬伤。

#### 第 2 名：极连云（Hyper Link）—— 多设备同时开 TUN、Docker 党与低频备用救星

- **官网跳转**：[前往极连云官网](/go/jilianyun/) | **深度测评**：[极连云深度测评](/reviews/jilianyun/)
- **线路与客户端**：IPLC 专线，**不限在线设备数**，支持 Clash / Shadowrocket / v2rayN 等主流通用客户端。
- **为什么开发/多端党特别适合它**：很多程序员台式机开着 TUN、公司笔记本终端挂着 `proxy_on`、软路由或 Docker 测试机挂着订阅、手里还有 iPhone 和 iPad——普通限 3 台设备的梯子动不动踢下线，极连云不限设备直接省掉这层烦恼。
- **套餐原价与优惠码 `JLY888`**：
  - **限时年付套餐（首推）**：**¥96/年**，每月 60GB 流量（折合 ¥8/月）；
  - **常规月付梯队**：基础 **¥18/月**（100GB/月）、进阶 **¥32/月**（200GB/月）、旗舰 **¥60/月**（500GB/月，低至 **¥0.12/GB**）、尊享 **¥122/月**（1TB/月，同样 **¥0.12/GB**），高流量单价非常有杀伤力；
  - **不限时套餐（6 家唯一）**：**¥399 一次性，600GB 用完为止**。如果你平时全靠国内镜像源干活，只有拉海外私有 Docker 镜像或偶尔查资料需要走代理，买一个不限时流量包当备胎能用一年以上，完全不焦虑月底过期。
- **直说短板**：18 元入门月付（100GB）比光年梯少了 20GB，且没有自研傻瓜客户端，需要自己装 Clash Verge Rev 或 v2rayN 导订阅（当然，会看这篇排查教程的人通常本来就在用通用客户端）。

#### 第 3 名：快狸（KuaiLi）—— 15 元低门槛试水与 250GB 甜点均衡档

- **官网跳转**：[前往快狸官网](/go/kuaili/) | **深度测评**：[快狸深度测评](/reviews/kuaili/)
- **线路与客户端**：2024 年开业，IEPL 专线 + VLESS，自研客户端与 Clash / Shadowrocket 通用订阅双支持，优惠码 `kl888`。
- **套餐原价与定位**：
  - **基础套餐**：**¥15/月**，50GB/月；
  - **小狸**：**¥22/月**，100GB/月；
  - **灵狸（甜点档）**：**¥35/月**，250GB/月（折合 **¥0.14/GB**）；
  - **夜狸**：**¥95/月**，500GB/月；**天狸**：**¥180/月**，1TB/月。
- **怎么买更划算**：如果你只想花 15 块钱先月付试水一个月，或者每月正好要 200~250GB 且同时看流媒体和跑常用桌面软件，灵狸 ¥35/250GB 的价位比极连云 ¥32/200GB 和光年梯 ¥34/220GB 都略占点量上的甜头。
- **直说短板**：缺少百元以内的年付小包，也没有不限时按量包；另外一旦冲到 500GB（¥95）和 1TB（¥180），单价明显贵过光年梯与极连云。

#### 第 4 名：速界（SpeedWorld）—— 专为 ChatGPT / Claude / Cursor 等 AI 生产力打磨

- **官网跳转**：[前往速界官网](/go/sujie/) | **深度测评**：[速界深度测评](/reviews/sujie/)
- **线路与客户端**：2024 年开业，IEPL 专线 + VLESS，自研客户端 + Clash / Shadowrocket 通用订阅双支持，优惠码 `sujie888`。
- **为什么专门提它**：很多人费尽心思折腾终端代理和 IDE 配置，核心诉求就一件事——让 Cursor、Claude Code、ChatGPT、Gemini 的 API 请求和对话长连接别天天报错。速界在节点侧明显把 AI 生产力工具的连通性放在了第一优先级，对于重度依赖 AI 写代码的开发者非常省心。
- **套餐原价**：
  - **基础套餐**：**¥15/月**（50GB/月，纯文字对话和终端跑代码基本够用）；
  - **高阶档位**：极速版 **¥25/月**（130GB）、超速版 **¥50/月**（260GB）、光速版 **¥99/月**（550GB）、跃迁版 **¥200/月**（1TB）。
- **直说短板**：价格明显不如前三名香——同样是 250GB 上下，速界超速版要 ¥50（260GB），快狸灵狸只要 ¥35（250GB）；1TB 更是要 ¥200，极连云尊享 1TB 只要 ¥122。而且它不把流媒体解锁当卖点，只建议高强度依赖 AI 办公的用户当作针对性选择。

#### 第 5 名：边缘节点（EdgeNova）—— 全线 1 倍率 IEPL 但注意客户端限制

- **官网跳转**：[前往边缘节点官网](/go/edgenova/) | **深度测评**：[边缘节点深度测评](/reviews/edgenova/)
- **线路与特色**：全线 IEPL 专线（坚持 **1 倍率**不搞暗倍率扣流量）· VLESS · 60+ 节点覆盖港/台/新/日/美，还少见地覆盖了**马来西亚**节点（对跑东南亚业务或玩东南亚服游戏的人很实用），同时**不限设备数**，优惠码 `xk808`。
- **套餐原价**：基础套餐 **¥25/月**，100GB/月（约 ¥0.25/GB）。
- **必须提前交代的两大硬伤**：
  1. **仅支持官方客户端，不支持导入 Clash / Shadowrocket 等第三方客户端**。意味着你没法自己拿订阅去写高度定制的 Clash YAML 分流规则、也没法直接塞进软路由或纯命令行服务器脚本里；买之前一定要确认你自己的核心需求是不是“装个官方客户端开启代理就能搞定”。
  2. 起步 100GB 要 ¥25（¥0.25/GB），是 6 家中入门单价最高的，只适合看重全线 1 倍率实打实流量、不折腾第三方配置、又刚好需要不限设备或马来西亚节点的用户。

#### 第 6 名：可信云（KeXinYun）—— 克制透明的纯订阅制老手备选

- **官网跳转**：[前往可信云官网](/go/kexinyun/) | **深度测评**：[可信云深度测评](/reviews/kexinyun/)
- **线路与客户端**：2024 年开业，IEPL 专线 + VLESS，**仅支持第三方客户端订阅导入（Clash / Shadowrocket 等）**，没有官方自研客户端，优惠码 `kxy80`（8 折码）。
- **套餐原价与 8 折实付**：
  - 月付小包：**¥15/月**（60GB/月，叠 `kxy80` 八折后仅 **¥12/月**）；
  - 基础版：**¥25/月**（150GB/月，8 折后 **¥20/月**）；
  - 标准版：**¥50/月**（300GB/月，8 折后 **¥40/月**）；
  - 专业版：**¥100/月**（600GB/月，8 折后 **¥80/月**）；
  - 旗舰版：**¥200/月**（1.2TB/月，8 折后 **¥160/月**）。
- **直说短板**：官方极其保守克制——既不做自研客户端，也不对 AI 和流媒体做统一解锁保证，同时设备上限未在官网显式写死。因为只供订阅导入，完全不会用 Clash/v2rayN/Shadowrocket 的纯小白不要选；反倒是已经把本地 TUN 和分流规则玩得滚瓜烂熟的老手，拿它叠 `kxy80` 当个便宜大碗的备用订阅池很踏实。

---

## 实战高频 Q&A

### 1. 开了 TUN 模式，为什么还有软件不走代理？

最常见三类情况：第一，软件访问的是局域网或内网 IP，被规则里的 `GEOIP,private` 或 `route-exclude-address` 放行了；第二，开 TUN 前浏览器/软件已把污染 IP 缓存在本机，重启软件并跑一次 `ipconfig /flushdns`（Windows）即可；第三，处于传统 NAT 模式的 WSL2 或部分带内核驱动的本地工具直接绕过了虚拟网卡。

### 2. 客户端端口到底是 7890、7897 还是 10809？

别凭记忆猜。进客户端设置页看 **混合端口 / HTTP / SOCKS** 实际数字，或用命令行查监听端口：Windows 跑 `netstat -ano | findstr LISTENING`，macOS/Linux 跑 `lsof -iTCP -sTCP:LISTEN -P -n`，以真实监听数字为准。

### 3. 把 `http_proxy` 写死后，`localhost:3000` 和公司内网挂了怎么办？

补齐 `NO_PROXY="localhost,127.0.0.1,::1,.internal,.local,192.168.0.0/16,10.0.0.0/8,172.16.0.0/12"`，日常尽量用前文的 `proxy_on` / `proxy_off` 按需开关。

### 4. 关掉 Clash / v2rayN 后，为什么连微信、国内网页也断网了？

客户端异常崩溃或强杀进程时没把系统代理写回关闭。重开客户端再正常退出一次，或进系统设置手动关闭“使用代理服务器”；若开过 TUN 残留断网，去网络连接里禁用并删除虚拟网卡即可。

### 5. Git 配了 `http.proxy`，为何 `git clone git@github.com:...` 仍超时？

`http.proxy` 只管 HTTPS 地址；`git@` 走 SSH 22 端口，必须在 `~/.ssh/config` 配 `ProxyCommand` 走本地代理，或改连 `ssh.github.com:443`。

### 6. 宿主机开了 TUN，为什么 Docker `build` 里的 `pip install` 还是超时？

`docker pull` 由后台 `dockerd` 发起，需在 Docker Desktop 或 systemd `http-proxy.conf` 单独配代理；`docker build` 容器内 `127.0.0.1` 是容器自身，需开启客户端“允许局域网连接”并传 `--build-arg HTTP_PROXY=http://host.docker.internal:7897`。

### 7. 开代理玩 Steam 联机，用全局还是 TUN 规则，选哪区节点？

选 **TUN + 规则模式**，切勿开全局（避免更新包烧光流量）。日韩服选日本/台湾，东南亚服选新加坡/马来西亚，港服选香港，同时确认开启 UDP 转发，优先光年梯、极连云这类 IEPL/IPLC 专线以减少晚高峰丢包。

### 8. iPhone 上的 Shadowrocket 怎么做到只让某一个 App 走代理？

受 iOS 沙盒限制，Shadowrocket、Stash 均无法按 App 图标勾选分流。折中做法是打开客户端“连接日志”，触发一次目标 App 请求，把抓到的域名加入 `DOMAIN-SUFFIX` 规则走节点，其余保留规则直连。

### 9. 终端设置 `https_proxy` 时，等号右边写 `http://` 还是 `https://`？

写 **`http://127.0.0.1:端口`**（或 `socks5h://`）。这里的协议指本地代理软件提供的接入协议，写 `https://` 会导致客户端对明文端口强行发起 TLS 握手报错。

### 10. 只为写代码跑终端、用 GitHub 和 Cursor，6 家怎么选最划算？

- **通用客户端全能主力**：选第 1 名 **[光年梯](/reviews/guangnianti/)**（[官网](/go/guangnianti/)），年付小包 ¥89/年（50GB/月）叠 `GNT80` 仅 **¥71.2**，或基础 ¥18/月（120GB，折后 ¥14.4）；
- **多机器同时在线或低频备用**：选第 2 名 **[极连云](/reviews/jilianyun/)**（[官网](/go/jilianyun/)），不限设备数，年付 ¥96/年（60GB/月），或者直接买 ¥399/600GB 不限时流量包叠 `JLY888`；
- **重度 Cursor / Claude / ChatGPT 场景**：选第 4 名 **[速界](/reviews/sujie/)**（[官网](/go/sujie/)）¥15/月（50GB，优惠码 `sujie888`）。
