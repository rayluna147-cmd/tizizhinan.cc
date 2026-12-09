---
title: "Codex CLI 终端代理设置 2026：HTTPS_PROXY、ALL_PROXY 与 TUN 的用法"
h1: "Codex CLI 终端代理设置：在终端里怎么走代理"
description: "2026 最新实战长文：围绕「Codex CLI 终端代理设置 2026：HTTPS_PROXY、ALL_PROXY 与 TUN 的用法」拆解核心原理、实操步骤与避坑细节，并结合光年梯、极连云、快狸、速界、边缘节点、可信云 6 家精选专线给出选型建议。"
updated: "2026-12-09"
---

## 先说结论：Codex CLI 和所有命令行工具一样，系统代理管不住它

前阵子帮团队里几个新来的后端配 OpenAI Codex CLI（`npm install -g @openai/codex`），几乎每个人一上来都会踩同一个坑：浏览器里 `chatgpt.com` 秒开，GPT-5 / o3 对话丝滑得很，可一回到终端敲 `codex`，屏幕上立刻甩出一行红字 `Connection error`、`stream disconnected before completion`，或者干脆卡在 OAuth 登录回调上一直转圈。

你问他挂梯子没，他肯定把客户端截图甩给你：“开了啊，规则模式，系统代理开关是绿的！”

问题恰恰出在这里。**浏览器乖乖听操作系统“系统代理（System Proxy）”的招呼，但绝大多数命令行工具天生不理这一套。**不管你用 macOS 的 Terminal / iTerm2，还是 Windows 上的 PowerShell / CMD / Git Bash，抑或是 Linux 和 WSL2，Codex CLI 本质上是一个跑在终端进程里的 HTTP/WebSocket 客户端——官方新版早已从早期 Node.js 逐步转向 Rust 原生二进制发行，它底层发请求时只认两样东西：

1. **当前终端会话里的环境变量**：也就是 `HTTPS_PROXY`、`HTTP_PROXY`、`ALL_PROXY` 和 `NO_PROXY`；
2. **操作系统内核级的虚拟网卡流量接管**：也就是代理客户端里的 **[TUN 虚拟网卡模式](/wiki/tun-mode/)**（以前叫 Enhanced Mode / 增强模式）。

先把一句话结论拍在这儿，省得你看到一半迷糊：

- **临时测试、轻度跑一两个仓库、平时需要精细区分国内/国外终端流量**：在当前终端里 export 一次 `HTTPS_PROXY` 和 `ALL_PROXY`（或者在 Shell 配置文件里写好 `proxy_on` / `proxy_off` 开关函数），用完就关，干净利落。
- **重度使用 Codex CLI 连续改代码、还要连带跑 `npm`/`pip`/`cargo`/`git` 拉依赖、或者人在 WSL2 / Docker / 编辑器集成终端里**：**直接开 Clash Verge Rev、Sing-box 或 v2rayN 的 TUN 模式**，比到处贴环境变量省心十倍，也少踩八成玄学报错。
- **无论你用环境变量还是 TUN，出口地区必须避开中国香港和澳门**：OpenAI 对 API 与 ChatGPT OAuth 地区的风控卡得很死，香港节点延迟再低也会吃 `403 unsupported_country_territory`。美西、日本、新加坡、台湾才是正道。

如果你手头还没有一条专门应付海外 AI 终端的工具线路，可以先记住几个经过长期实测、不乱跳 IP 的备选：预算极低只想给终端挂个长驻专车，[光年梯](/reviews/guangnianti/)（年付小包 ¥89/年·50GB/月，叠优惠码 `GNT80`）和[极连云](/reviews/jilianyun/)（¥96/年·60GB/月，或 ¥399 一次性 600GB 不限时按量包）性价比最顶；想花 15 块钱按月试试，[快狸](/reviews/kuaili/) 和主打 AI 场景的[速界](/reviews/sujie/) 都可以直接开月付 50GB。后面第六部分我会把本期精选品牌专线和终端工具的适配细节掰开揉碎了讲。

---

## 四个代理环境变量各管什么：别再闭眼复制导出命令

上网搜终端代理教程，十篇里有九篇直接给你甩四行代码让你复制粘贴，却不告诉你为什么有时候写了反而报错，或者写了 `ALL_PROXY` 后本地数据库连不上。先把这四个变量的分工拆明白，以后遇到任何 CLI 工具都能自己排错。

### 1. `HTTP_PROXY` 与 `HTTPS_PROXY`：90% 场景的主力

- **`HTTP_PROXY`**：只管明文 `http://` 协议的请求。说实话，2026 年绝大多数正经 API 和 Git 仓库早就全站 HTTPS 了，这个变量主要是兜底一些内网旧服务或本地测试接口。
- **`HTTPS_PROXY`**：**Codex CLI 最核心的代理变量。** 无论是连接 `api.openai.com`、ChatGPT 账号登录鉴权域名 `auth.openai.com`，还是底层流式输出（SSE / WebSocket over TLS），全部走这个变量。

这里有个很多人写错的细节：**变量值里的协议前缀 `http://`，指的是“你的本地代理客户端提供的是 HTTP 代理服务”，而不是“它只代理 HTTP 流量”。**

举个例子，[Clash Verge Rev](/clients/clash-verge-rev/) 默认混合端口是 `7897`（既支持 HTTP 也支持 SOCKS5），[v2rayN](/clients/v2rayn/) 默认 HTTP 端口是 `10809`、SOCKS5 端口是 `10808`。所以你写：

```bash
export HTTPS_PROXY="http://127.0.0.1:7897"
```

含义是：终端遇到所有 `https://` 目标请求时，先通过本地 `7897` 端口发起 `HTTP CONNECT` 隧道握手，再由代理内核转发到远程节点。**哪怕目标网站是 HTTPS，本地客户端端口用的是 HTTP 代理协议时，这里照样写 `http://127.0.0.1:端口`，绝对不要手滑写成 `https://127.0.0.1:7897`！** 一旦写成 `https://`，客户端尝试跟本地 `7897` 端口做 TLS 握手，当场就会报 SSL 错误。

### 2. `ALL_PROXY`：兜底 SOCKS5 和非标准 HTTP 流量

`ALL_PROXY` 像一个大漏斗：当某个命令行程序没有读到 `HTTPS_PROXY`，或者需要走非纯 HTTP/HTTPS 的传输协议（例如部分 SSH over proxy、特定 gRPC、某些工具偏爱的 SOCKS5 通道）时，就会回头抓 `ALL_PROXY`。

平时习惯给 `ALL_PROXY` 配上 `socks5://` 或 `socks5h://`：

```bash
export ALL_PROXY="socks5h://127.0.0.1:7897"
```

**重点看那个字母 `h`：`socks5://` 和 `socks5h://` 差一个字母，区别非常大。**
- 写 `socks5://127.0.0.1:7897`：你的本机先做 DNS 解析，把 `api.openai.com` 解析出一个 IP，再丢给代理。国内运营商 DNS 经常污染或抢答海外 AI 域名，结果就是本机解析出一个假 IP 或者超时 IP，代理软件拿到错的 IP 也无力回天。
- 写 `socks5h://127.0.0.1:7897`（`h` 代表 Hostname）：终端直接把域名字符串原封不动丢给本地代理内核，由远端海外节点去做干净的 DNS 解析（详情可配合阅读 [DNS 泄露与污染原理](/wiki/dns-leak/)）。

不过踩过 Rust（`reqwest` 库）和 Go 编译程序的坑的人都知道：**并不是所有 CLI 工具都认 `socks5h://`**，有些老版本库看到 `socks5h` 会直接报错 `invalid proxy scheme`，甚至部分 Rust 编译的二进制对带认证或特定格式的 `ALL_PROXY` 解析不如 `HTTPS_PROXY=http://...` 稳定。所以实战中最稳妥的组合反而是：

- **`HTTPS_PROXY` 和 `HTTP_PROXY` 指到本地 HTTP/混合端口（`http://127.0.0.1:7897`）**——让 `reqwest` / Node `undici` / `curl` 优先走这条兼容性最高的通路；
- **`ALL_PROXY` 视客户端支持情况写 `socks5://127.0.0.1:7897` 或同样写 `http://127.0.0.1:7897`**；遇到不支持的提示立刻去掉 `h` 或统一用 `http://`。

### 3. `NO_PROXY`：最容易被忽略、也最容易把 Codex 弄卡的变量

配了前三个变量却忘写 `NO_PROXY`，是我在同事电脑上见过最搞笑也最折磨人的故障。

你想想 Codex CLI 平时在本地干什么？
- **OAuth 登录回调**：你选 `Sign in with ChatGPT` 时，Codex 会在本机起一个临时 HTTP 服务器（常见是 `http://localhost:1455/auth/callback`），浏览器登录完跳回 `localhost` 交接 Token；
- **本地 MCP Server / 本地 Ollama 模型 / 内网 GitLab / 公司私有 npm 仓库**：这些请求的目标全都在 `127.0.0.1`、`localhost` 或者 `192.168.x.x`、`10.x.x.x` 网段。

如果你没设 `NO_PROXY`，一些严格遵守环境变量的 HTTP 库**连访问 `http://127.0.0.1:1455` 都会先绕一圈发给代理端口**，代理再转回本机或直接按规则拦截，轻则卡住几十秒超时，重则 OAuth 回调失败、连公司的私有代码库都打不开。

所以只要设代理，**下面这行 `NO_PROXY` 必须捆绑带着走**：

```bash
export NO_PROXY="localhost,127.0.0.1,::1,.local,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"
```

再补充一个冷知识：**大小写问题**。Linux/macOS 世界里，`curl`、`git`、Python `requests`、`pip`、Rust `reqwest` 对大小写的脾气各不相同——绝大多数优先读小写 `https_proxy`，但也有些只认大写 `HTTPS_PROXY`，而 `ALL_PROXY` 很多老工具习惯读大写，`NO_PROXY` 也有工具只认小写 `no_proxy`。为了杜绝玄学，脚本里最稳的做法是**大小写成对导出**（在 Windows CMD/PowerShell 里环境变量本身不区分大小写，只需写一遍）。

### 4. 常见代理客户端默认端口速查表

别照抄别人的 `7890` 端口！2026 年各家主流客户端的默认端口早就变过几轮了，先看一眼你电脑上软件的实际监听端口：

| 客户端 / 内核 | 默认 HTTP / 混合端口 | 默认 SOCKS5 端口 | 说明与注意事项 |
| :--- | :--- | :--- | :--- |
| **[Clash Verge Rev](/clients/clash-verge-rev/)**（Mihomo） | `7897`（混合 Mixed） | `7897`（混合 Mixed） | 新版普遍用 `7897`，老版本 Clash for Windows 才是 `7890` |
| **[v2rayN](/clients/v2rayn/)**（Windows/macOS/Linux） | `10809`（早期为 `10809`，新版混合多为 `10808`） | `10808` | 看软件左下角状态栏显示的 `HTTP` 和 `SOCKS` 实际数字为准 |
| **[Sing-box](/clients/sing-box/)** 桌面/命令行端 | 视 `inbounds` 配置（常见 `2080` / `7890`） | 视 `inbounds` 配置 | 无固定默认值，打开自己的 `config.json` 核对 `listen_port` |
| **自研客户端（光年梯 / 快狸 / 速界 / 边缘节点）** | 常见 `7890`、`10809` 或随机端口 | 部分不直接暴露 | 在软件“设置 -> 本地端口/代理端口”查看；若只提供 TUN 则无需填环境变量 |

---

## 三种 Shell 与 WSL2 的正确写法（别把协议头写反）

不同系统、不同终端的语法完全不一样。最常见的新手事故，就是把 Linux 的 `export` 敲进 Windows PowerShell，或者在 Windows CMD 里加了双引号结果把引号本身也当成了代理地址的一部分。

下面按日常主力环境分成四块，确认好你的客户端端口（下面统一以 Clash Verge Rev 默认的 `7897` 为例，用 v2rayN 的请自行替换成 `10809` / `10808`）。

### 1. macOS / Linux（zsh / bash）

macOS 从 Catalina 之后默认就是 `zsh`，Ubuntu / Debian 等主流 Linux 发行版默认多为 `bash`，这两种 Shell 的代理导出语法完全一样：

```bash
export http_proxy="http://127.0.0.1:7897"
export https_proxy="http://127.0.0.1:7897"
export all_proxy="socks5://127.0.0.1:7897"
export no_proxy="localhost,127.0.0.1,::1,.local,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"

export HTTP_PROXY="$http_proxy"
export HTTPS_PROXY="$https_proxy"
export ALL_PROXY="$all_proxy"
export NO_PROXY="$no_proxy"
```

如果你用的是比较小众的 `fish` shell，语法不是 `export`，得用 `set -gx`：

```fish
set -gx HTTP_PROXY "http://127.0.0.1:7897"
set -gx HTTPS_PROXY "http://127.0.0.1:7897"
set -gx ALL_PROXY "socks5://127.0.0.1:7897"
set -gx NO_PROXY "localhost,127.0.0.1,::1,.local"
```

### 2. Windows PowerShell（Win10 / Win11 默认蓝框或 Windows Terminal）

PowerShell 里设置临时环境变量用的是 `$env:`，注意**只对当前这个标签页生效**，关闭窗口自动失效：

```powershell
$env:HTTP_PROXY="http://127.0.0.1:7897"
$env:HTTPS_PROXY="http://127.0.0.1:7897"
$env:ALL_PROXY="socks5://127.0.0.1:7897"
$env:NO_PROXY="localhost,127.0.0.1,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"
```

如果你临时不想走了，想在当前窗口清空它们，别写 `=""`，在 PowerShell 里最干净的删法是移除环境变量项：

```powershell
Remove-Item Env:HTTP_PROXY, Env:HTTPS_PROXY, Env:ALL_PROXY, Env:NO_PROXY -ErrorAction SilentlyContinue
```

### 3. Windows CMD（传统命令提示符黑框）

CMD 里用的是 `set`，这里有一个**巨坑**：**`set` 命令等号两边不能有空格，而且千万不要给 URL 加双引号！** 在 CMD 里如果你写了 `set HTTPS_PROXY="http://127.0.0.1:7897"`，很多程序读到的地址首尾会真的多出两个 `"` 字符，然后直接报错退回。

正确写法是裸写：

```bat
set HTTP_PROXY=http://127.0.0.1:7897
set HTTPS_PROXY=http://127.0.0.1:7897
set ALL_PROXY=socks5://127.0.0.1:7897
set NO_PROXY=localhost,127.0.0.1,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16
```

在 CMD 里取消当前会话的代理也很简单，等号右边留空就行：

```bat
set HTTP_PROXY=
set HTTPS_PROXY=
set ALL_PROXY=
set NO_PROXY=
```

### 4. Windows WSL2（Ubuntu 子系统跑 Codex CLI 的重灾区）

很多 Windows 开发者更习惯在 WSL2（Ubuntu）里跑 Codex CLI，毕竟 Linux 下的工具链、沙盒权限（Landlock/Seatbelt 机制替代）和文件监控更顺手。但只要你一在 WSL2 里照抄 `127.0.0.1:7897`，十有八九立刻报错 `Connection refused`。

原因很简单：**WSL2 默认是 NAT 网络模式**，它有自己独立的一块虚拟网卡。WSL2 里的 `127.0.0.1` 指的是 Linux 子系统自己，而你的 Clash Verge Rev 或 v2rayN 跑在 Windows 宿主机上！

解决 WSL2 代理有两条路，挑一条走通就行：

- **路子 A（NAT 模式下动态抓取 Windows 宿主机 IP）**：
  1. 先去 Windows 代理客户端里把 **“允许局域网连接（Allow LAN）”** 打开；
  2. 去 Windows 防火墙放行代理客户端的入站流量（很多人的 Allow LAN 开了还是连不上，十有八九被 Windows Defender 防火墙拦截了公用网络入站）；
  3. 在 WSL2 终端里通过网关读取 Windows 宿主机的 IP 并导出：

```bash
# 获取宿主机默认网关 IP（比读 /etc/resolv.conf 在部分版本上更稳定，也可两者对照）
HOST_IP=$(ip route show | grep -i default | awk '{ print $3}')
export HTTP_PROXY="http://${HOST_IP}:7897"
export HTTPS_PROXY="http://${HOST_IP}:7897"
export ALL_PROXY="socks5://${HOST_IP}:7897"
export NO_PROXY="localhost,127.0.0.1,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"
```

- **路子 B（Win11 22H2+ 用户最爽的解法：开 WSL2 镜像网络 `mirrored`）**：
  直接打开 Windows 用户目录 `C:\Users\<你的用户名>\.wslconfig`，写入下面这几行，然后 PowerShell 运行 `wsl --shutdown` 重启子系统：

```ini
[wsl2]
networkingMode=mirrored
dnsTunneling=true
autoProxy=true
```

开了 `mirrored` 之后，WSL2 和 Windows 共享回环地址。此时你不仅在 WSL2 里可以直接用 `127.0.0.1:7897`，甚至开启 Windows 客户端的 **TUN 模式** 后，WSL2 流量也能跟着一并被系统底层虚拟网卡直接接管，彻底告别每次重启电脑 IP 变来变去的烦恼。

---

## 写进 Shell 配置，做到随时开关不污染全局

每次开新终端都要敲一遍七八行 `export`，正常人三天就会烦。但反过来，如果直接把 `export HTTPS_PROXY=...` 裸写死在 `~/.zshrc` 或 `~/.bashrc` 最末尾，又会带来新麻烦：哪天你忘了开代理客户端，打开终端连 `git pull` 公司内网或者 `pip install` 清华源全都会卡死报错 `Failed to connect to 127.0.0.1 port 7897`。

老手通常用两种更优雅的姿势解决：**快速开关函数**，或者 **单命令前缀封装**。

### 姿势一：写进 `~/.zshrc` / `~/.bashrc` 的 `proxy_on` 与 `proxy_off`

把下面这段代码塞到你的 `~/.zshrc`（macOS）或 `~/.bashrc`（Linux/WSL2）末尾。端口按你实际用的改好，保存后执行 `source ~/.zshrc` 生效：

```bash
# === 终端代理快捷开关（默认端口 7897，按需修改） ===
PROXY_PORT=7897
# 如果是 WSL2 NAT 模式，可把 127.0.0.1 换成动态获取的 HOST_IP
PROXY_HOST="127.0.0.1"

proxy_on() {
    export http_proxy="http://${PROXY_HOST}:${PROXY_PORT}"
    export https_proxy="http://${PROXY_HOST}:${PROXY_PORT}"
    export all_proxy="socks5://${PROXY_HOST}:${PROXY_PORT}"
    export no_proxy="localhost,127.0.0.1,::1,.local,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"
    export HTTP_PROXY="$http_proxy"
    export HTTPS_PROXY="$https_proxy"
    export ALL_PROXY="$all_proxy"
    export NO_PROXY="$no_proxy"
    echo "✅ 终端代理已开启 -> ${PROXY_HOST}:${PROXY_PORT}"
}

proxy_off() {
    unset http_proxy https_proxy all_proxy no_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY NO_PROXY
    echo "⭕ 终端代理已关闭"
}

proxy_status() {
    echo "HTTP_PROXY  = ${HTTP_PROXY:-未设置}"
    echo "HTTPS_PROXY = ${HTTPS_PROXY:-未设置}"
    echo "ALL_PROXY   = ${ALL_PROXY:-未设置}"
    echo "NO_PROXY    = ${NO_PROXY:-未设置}"
}
```

这套配好之后，平时进终端什么都不动，国内源飞快；准备用 Codex 干活时顺手敲一句 `proxy_on`，想看出口状态敲 `proxy_status`，干完活或者准备切回纯直连环境敲 `proxy_off`。

### 姿势二：PowerShell 用户把它放进 `$PROFILE`

Windows 上每天用 PowerShell 的朋友一样可以这么玩。先检查并创建配置脚本：

```powershell
if (!(Test-Path -Path $PROFILE)) { New-Item -ItemType File -Path $PROFILE -Force }
notepad $PROFILE
```

在弹出的记事本里贴入这段：

```powershell
function proxy_on {
    param([int]$Port = 7897)
    $env:HTTP_PROXY="http://127.0.0.1:$Port"
    $env:HTTPS_PROXY="http://127.0.0.1:$Port"
    $env:ALL_PROXY="socks5://127.0.0.1:$Port"
    $env:NO_PROXY="localhost,127.0.0.1,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"
    Write-Host "终端代理已开启 -> 127.0.0.1:$Port" -ForegroundColor Green
}

function proxy_off {
    Remove-Item Env:HTTP_PROXY, Env:HTTPS_PROXY, Env:ALL_PROXY, Env:NO_PROXY -ErrorAction SilentlyContinue
    Write-Host "终端代理已关闭" -ForegroundColor Yellow
}
```

保存后重启一下 PowerShell（如果提示禁止运行脚本，用管理员权限跑一次 `Set-ExecutionPolicy RemoteSigned -Scope CurrentUser`）。以后甚至可以敲 `proxy_on 10809` 临时切别的端口。

### 姿势三：我只想让 `codex` 自己走代理，不想影响当前终端

如果你嫌每次手动开关还是多余，干脆只给 `codex` 建一个局部包装函数（alias / function）。原理很简单：在启动 `codex` 的那一瞬把环境变量塞进它自己的子进程里，当前终端里的 `npm`、`git` 除非被 `codex` 作为子进程唤醒，否则完全保持原状：

```bash
# 放到 ~/.zshrc 或 ~/.bashrc 里
codex-p() {
    HTTPS_PROXY="http://127.0.0.1:7897" \
    HTTP_PROXY="http://127.0.0.1:7897" \
    ALL_PROXY="socks5://127.0.0.1:7897" \
    NO_PROXY="localhost,127.0.0.1,::1,.local" \
    command codex "$@"
}
```

敲 `codex-p` 就自动带代理跑，敲 `codex` 就按默认环境跑，互相不打架。

---

## 怎么验证终端已经真的走了代理（4 步验明正身）

千万别拿 `ping api.openai.com` 来测试代理通不通！这是初学者最常犯的错误。

`ping` 走的是 **ICMP 协议**，根本不走你的 `HTTP_PROXY` 和 `HTTPS_PROXY` 环境变量，哪怕你浏览器能上、终端变量也配对了，国内直接 `ping` 照样显示超时或者返回被污染的虚假 IP；而就算你开了 TUN 模式，很多代理内核也只是伪造了一个本地虚假应答来敷衍 `ping`。

想真正确认终端流量已经钻进代理隧道并且出口地区合规，按下面 4 步测，两分钟搞定：

### 第一步：先看本地监听端口活没活着

在终端确认你的代理软件真的在对应端口监听：

- **macOS / Linux**：
  ```bash
  lsof -i :7897
  # 或者用 ss / netstat
  ss -tunlp | grep 7897
  ```
- **Windows PowerShell**：
  ```powershell
  Test-NetConnection 127.0.0.1 -Port 7897
  # 看到 TcpTestSucceeded : True 才算通；如果报错 False，说明端口填错了或客户端根本没开
  ```

### 第二步：查终端当前的真实出口 IP 和国家代码（`loc`）

直接用 `curl` 访问带 Cloudflare 诊断头的接口或者专门查出口的接口。我最推荐测试 `https://chatgpt.com/cdn-cgi/trace` 或 `https://api.openai.com` 的 TLS 握手，因为这最接近 Codex CLI 真实的链路：

```bash
curl -s https://chatgpt.com/cdn-cgi/trace
```

盯紧返回里的这几行：

```text
ip=203.0.113.45     # 你当前出口 IP（先对比是不是国内宽带 IP）
loc=US              # 极其关键！必须是 US / JP / SG / TW 等 OpenAI 支持地区
colo=LAX            # Cloudflare 接入机房，和节点地区基本一致
```

如果返回的是空白、卡死不动、或者 `loc=CN` / `loc=HK`，**立刻停手**！
- 返回空白或 `Connection refused`：你的终端根本没吃到代理环境变量，或者端口写错了；
- 返回 `loc=CN`：说明代理客户端在“规则模式”下把流量漏进 `DIRECT`（直连）了，或者干脆没生效；
- 返回 `loc=HK`：说明你连着香港节点！赶紧去代理软件里把节点切去美国、日本、新加坡或台湾，不然下一步跑 Codex 必吃地区封锁报错。

### 第三步：测试直连 `api.openai.com` 的 HTTP 状态码

接着测试 API 网关的真实连通性与 TLS 握手速度：

```bash
curl -I -m 10 https://api.openai.com/v1/models
```

注意看输出的结果：**只要返回 `HTTP/2 401`（因为没带 API Key，OpenAI 网关礼貌地告诉你未授权）或者 `403/404` JSON 错误，就已经 100% 证明网络通道、DNS 解析、TLS 加密和节点连通性全部打通！** 反过来，如果卡在 `Trying ...`、`SSL_ERROR_SYSCALL` 或者 `Recv failure: Connection reset by peer`，才需要回头查节点或代理配置。

### 第四步：打开代理软件“连接（Connections）”面板抓现行

最后做个闭环确认：打开 Clash Verge Rev 或 v2rayN 的实时连接日志/监控面板，输入关键词 `openai` 或 `chatgpt` 过滤，然后在终端里敲一次 `codex`（哪怕只是登录或发个简单的 `hello`）。

如果在连接面板里能亲眼看到发向 `api.openai.com:443` 或 `chatgpt.com:443` 的实时连接记录，且右侧“策略/节点”列显示的是你选定的美国或日本专线节点（而不是 `DIRECT`），那这套通道才算彻底验明正身。

---

## 什么时候别折腾环境变量，直接改用 TUN 模式

环境变量很轻量，但它不是万能的。折腾过几个月 Codex CLI 你就会发现，有些场景下无论你怎么认真敲 `export HTTPS_PROXY`，请求还是像没长眼睛一样往外直冲或者报错。

当你遇到下面这 **5 种典型情况** 时，别再跟环境变量死磕了，直接去代理客户端里打开 **[TUN 虚拟网卡模式](/wiki/tun-mode/)**（macOS 上可能需要授一次系统管理员密码装虚拟网卡服务，Windows 上需要勾选“服务模式 / Service Mode”或用管理员权限跑客户端）：

1. **客户端根本不暴露本地 HTTP/SOCKS 端口，或者你嫌多端环境来回配太麻烦**：例如部分精简版自研客户端（比如[边缘节点](/reviews/edgenova/)的官方客户端）就主打一键开全局/TUN 零配置，不开 TUN 终端就是吃不到流量。
2. **Codex CLI 启动的某些底层子进程故意剥离或忽略代理环境变量**：写过脚本的人都知道，有些安全沙盒或编译工具链（比如部分版本的 `cargo`、Go 程序、Docker 构建环境、或者某些自带隔离沙盒的 Python 脚本）在拉起子进程时会清空环境上下文（`env_clear`），只靠 `HTTPS_PROXY` 很容易半路掉链子。TUN 模式直接在系统网络栈（L3/L4 层）拦截 IP 数据包，**不管上层进程认不认环境变量，只要发向公网 IP 就会被强行捞进代理内核**。
3. **OAuth 登录跳转和浏览器/终端接力老是断**：用 ChatGPT Plus/Pro 账号登录 Codex 时，终端拉起默认浏览器去 `auth.openai.com` 登录，然后浏览器回传到本机端口，终端再去换 Token。如果浏览器走系统代理节点 A、终端走环境变量节点 B（或者一个有代理一个直连），经常出现状态校验失败。开 TUN 并固定同一个节点，浏览器与终端天生同出口。
4. **你在 Docker 容器或复杂网络命名空间里运行 Codex**：容器内部根本访问不到宿主机的 `127.0.0.1`，每次启动容器都得手动改 `host.docker.internal` 还要开宿主局域网权限。宿主机开了 TUN（加上合理的 DNS 劫持与路由设置）后，大多数桥接容器的外网请求顺着宿主机路由表就自然走出去。
5. **需要配合域名嗅探（Sniffer）实现精准分流**：有时候终端里跑的任务同时要下 `npm` 国内镜像包、又要请求 `api.openai.com`。如果开 TUN 再配合 Clash Verge Rev（Mihomo 内核）或 Sing-box 的 `sniffer` 嗅探，配合下面这种分流规则，就能实现**“OpenAI 和 GitHub 走专线，国内源和内网 IP 自动直连”**，既不需要天天 `proxy_on`/`proxy_off`，也不会误伤内网：

```yaml
# Clash Verge Rev (Mihomo) 进阶规则片段示例（可加进 Merge 配置）
tun:
  enable: true
  stack: mixed # Windows/macOS 兼顾性能与兼容性的首选模式
  auto-route: true
  auto-detect-interface: true
  dns-hijack:
    - "any:53"

sniffer:
  enable: true
  parse-pure-ip: true # 把终端工具发出的纯 IP 请求还原成域名再匹配规则

rules:
  # 1. 优先放行所有内网和本地回环，保证 Codex OAuth 回调与公司 OA 不死
  - IP-CIDR,127.0.0.0/8,DIRECT,no-resolve
  - IP-CIDR,10.0.0.0/8,DIRECT,no-resolve
  - IP-CIDR,172.16.0.0/12,DIRECT,no-resolve
  - IP-CIDR,192.168.0.0/16,DIRECT,no-resolve
  # 2. 把 Codex / OpenAI 相关域名锁死在专线手动选择组（切记该组只放美/日/新/台节点）
  - DOMAIN-SUFFIX,openai.com,OpenAI专线
  - DOMAIN-SUFFIX,chatgpt.com,OpenAI专线
  - DOMAIN-SUFFIX,oaistatic.com,OpenAI专线
  - DOMAIN-SUFFIX,oaiusercontent.com,OpenAI专线
  - DOMAIN-SUFFIX,auth0.com,OpenAI专线
```

把这套规则垫在 Clash 的规则列表最顶部，再把 `OpenAI专线` 策略组手动点死在一条稳当的美国或日本节点上（关于如何避免自动测速乱跳导致封号，可以对照看 [代理模式与分流原理](/wiki/proxy-modes/)），以后打开电脑就能直接敲 `codex`，再也不用操心哪个窗口忘了 export。

---

## Codex 调用的子命令怎么办：npm、git、pip 与沙盒网络隔离

用过 Codex CLI 几天后，你很快会发现第二个坑：明明 `codex` 自己能跟 OpenAI 聊得火热，可只要让它顺手在项目里跑一句 `git fetch`、`npm install` 或者 `pip install`，命令立马卡死或报超时；或者反过来，你用国内镜像拉依赖，挂了终端代理后下载速度反而掉到几十 KB/s。

这里面有两层机制得拆开看。

### 先搞清 Codex 的沙盒模式：很多“连不上网”根本不是代理的锅

Codex CLI 默认对执行本地 Shell 命令是有沙盒保护的（常见分 `read-only`、`workspace-write` 和 `danger-full-access` 几档）。在标准沙盒策略下，**为了防止模型误删文件或把本地敏感信息偷偷发到外网，Codex 拉起的子命令默认会被限制出网权限**。

也就是说，哪怕你外层的 `codex` 进程吃满了 `HTTPS_PROXY`，只要你在沙盒里让它直接执行 `curl` 或 `pip install`，系统内核级沙盒可能会直接拦截子进程的 Socket，报错通常长这样：`Operation not permitted` 或 `Temporary failure in name resolution`。遇到这种报错，先确认是不是 Codex 当前处于禁止网络的沙盒权限下，而不是盲目怀疑梯子坏了——正经做法是先在本地自己的终端里跑完装包命令，或者在确认仓库安全的前提下切到允许网络的审批模式，别拿外网权限全放开去硬扛不可信仓库。

### `git`、`npm`、`pip` / `uv` 的代理遗传与镜像冲突

如果子命令获得了出网许可，它会如何继承你的终端代理？

1. **`git` 的两副面孔（HTTPS vs SSH）**：
   - 当仓库远程地址是 `https://github.com/...` 时，`git` 会乖乖读取环境变量里的 `HTTPS_PROXY`。你也可以给它单独固化一份（比如只想让 GitHub 走代理而不折腾全局 Shell）：
     ```bash
     git config --global http.https://github.com.proxy http://127.0.0.1:7897
     # 随时撤销：git config --global --unset http.https://github.com.proxy
     ```
   - **真正的坑在 `git@github.com:user/repo.git`（SSH 协议）！** SSH 协议完全无视 `HTTP_PROXY` 和 `HTTPS_PROXY`。如果你公司屏蔽了 22 端口，或者本地梯子规则没接管 22 端口，直接开环境变量照样超时。最稳的解法是把 SSH 改走 443 端口并挂上代理隧道，打开 `~/.ssh/config` 加入：
     ```text
     Host github.com
       Hostname ssh.github.com
       Port 443
       User git
       # macOS / Linux 用 nc 走 HTTP 代理隧道（Clash 混合端口 7897）
       ProxyCommand nc -X connect -x 127.0.0.1:7897 %h %p
     ```
     （Windows Git Bash 里没有 `nc`，可以把最后一行换成 Git 自带的 `connect.exe`：`ProxyCommand connect -H 127.0.0.1:7897 %h %p`。）

2. **`npm` / `pnpm` / `yarn` 与国内镜像打架**：
   现代版本的 `npm` 都能直接识别环境变量 `HTTP_PROXY` / `HTTPS_PROXY`。麻烦在于很多国内开发者的 `~/.npmrc` 里早就配了阿里源（`registry=https://registry.npmmirror.com/`）。
   当你为了跑 Codex 敲了 `proxy_on` 后，如果在同一个终端让 Codex 顺带跑 `npm install`，**`npm` 会把请求先送去美国代理节点，再从美国绕回国内的 npmmirror 服务器下载几百 MB 的 `node_modules`**！不仅慢得像蜗牛，还白白消耗你宝贵的专线流量。
   解决思路很简单：**把 `registry.npmmirror.com`、`mirrors.tuna.tsinghua.edu.cn`、`pypi.tuna.tsinghua.edu.cn` 这类常用国内镜像域名也塞进 `NO_PROXY` 里**，或者日常就开 TUN + 分流规则（国内域名直连，OpenAI 与 GitHub 走代理）。

3. **`pip` 与 `uv`（Python 生态）**：
   `pip` 会直接读 `HTTPS_PROXY` 和 `HTTP_PROXY`，但如果你用上了近两年普及度极高的 Rust 包管理器 `uv`，要留神两点：一是 `uv` 对环境变量格式比较挑剔，优先喂给它标准的 `http://127.0.0.1:7897`；二是部分老梯子节点或公司内网抓包工具如果做过自签名证书替换，Rustls 会直接拒绝握手，此时需要加 `--native-tls` 或让 `uv` 读取系统证书库。

---

## 在编辑器和远程 SSH 里跑 Codex 时怎么配置

现在很少有人单独开一个黑框孤零零跑 Codex，更多人是把它嵌在 VS Code、Cursor、JetBrains IDE 的内置终端里，或者通过 Remote-SSH 连到公司测试机、云主机上运行。这几种嵌套环境最容易出现“系统代理开了、普通终端通了，一进编辑器就失灵”的灵异现象。

### 1. VS Code / Cursor 集成终端

VS Code 和 Cursor 都是 Electron 套壳应用，它们自身设置里有一个 `http.proxy`（在 Settings 搜索 `proxy` 就能看到），但**很多人不知道：设置里的 `http.proxy` 默认只管编辑器自己装插件和自动更新，并不一定会顺滑同步给底下的集成终端**——尤其是当你以前手贱点过“继承环境变量”或装了某些终端管理插件时，内置终端经常保留着你半天前打开编辑器那一瞬间的旧环境变量。

实用经验：
- 打开代理软件并确认 `proxy_on` 写进 `~/.zshrc` / `$PROFILE` 后，**如果改了全局环境变量，务必彻底重启整个 VS Code / Cursor 进程（Cmd+Q 或任务管理器杀干净）**，不能只点右上角新建终端标签页。
- 如果你想让编辑器内的终端默认就带代理（不影响外面的系统终端），可以在 `settings.json` 里按平台单独注入：
  ```json
  "terminal.integrated.env.osx": {
    "HTTPS_PROXY": "http://127.0.0.1:7897",
    "HTTP_PROXY": "http://127.0.0.1:7897",
    "NO_PROXY": "localhost,127.0.0.1,::1,.local"
  }
  ```
  （Windows 下把 `osx` 改成 `windows`，Linux 改成 `linux`。）
- 顺带一提，如果你装的是 OpenAI 官方的 Codex IDE 扩展插件而不是纯 CLI，那么它还会吃 VS Code 自身的 `http.proxy` 和 Electron 网络栈——**此时开 TUN 模式是最省力的做法**，扩展和集成终端一起被虚拟网卡接管，不用两头对齐。

### 2. JetBrains 系列（IntelliJ IDEA / PyCharm / GoLand）

JetBrains 的设置 `Appearance & Behavior -> System Settings -> HTTP Proxy` **完全不管内嵌 Terminal**。它内嵌的 Terminal 就是把你系统的 PowerShell 或 zsh 套了个壳搬进 IDE 下半截。所以用 IDEA 时别去翻 IDE 菜单里的代理设置，老老实实要么在终端敲 `proxy_on`，要么开客户端 TUN 模式。

### 3. Remote-SSH 连远程 Linux 服务器跑 Codex

这是后台工程师高频翻车点：**你在本地 MacBook 或 Windows 上开了 Clash，然后 `ssh root@你的云服务器` 登上去敲 `codex`，当然连不上！** 因为远端服务器在国内机房（比如阿里云/腾讯云杭州节点），你本地的 `127.0.0.1:7897` 对远程服务器来说根本不存在。

如果只是一台临时干活的测试机，不想在服务器上折腾部署代理客户端，**用 SSH 反向端口转发（Reverse Tunnel）是全网最优雅的零侵入方案**：

```bash
# 在你本地电脑的终端运行（把远端服务器的 7897 端口，通过加密 SSH 隧道映射回你本地电脑的 7897）
ssh -R 7897:127.0.0.1:7897 user@your-server-ip
```

连上服务器之后，你在远端服务器上只需要像在本机一样执行：

```bash
export HTTP_PROXY="http://127.0.0.1:7897"
export HTTPS_PROXY="http://127.0.0.1:7897"
export ALL_PROXY="socks5://127.0.0.1:7897"
export NO_PROXY="localhost,127.0.0.1,::1"
codex
```

服务器上的 `codex` 发出的所有 OpenAI API 请求，都会顺着已经建立好的 SSH 加密隧道倒流回你本地电脑的 Clash，再通过你的 IEPL/IPLC 专线出国。干完活断开 SSH，服务器上不留任何代理软件或配置文件。如果你用 VS Code Remote-SSH，也可以在本地 `~/.ssh/config` 对应的 Host 块里加上一行 `RemoteForward 7897 127.0.0.1:7897`，每次点开远程工程自动打通。

---

## 常见报错按这个顺序查（从本地端口到账号风控）

终端里出现网络报错时，最忌讳病急乱投医，一会儿删配置文件一会儿换 API Key。按下面这 **5 步排错漏斗** 从近到远逐层往下查，95% 的问题三分钟内都能定位到根因：

| 排查顺位 | 典型报错特征 | 真实病根 | 一句话解决动作 |
| :--- | :--- | :--- | :--- |
| **第 1 步：查本地代理入口** | `Connection refused (os error 61 / 10061)`、`Failed to connect to 127.0.0.1 port 7897` | 客户端没开、端口填成旧的 `7890`、或者 WSL2 没连上宿主机 IP | 跑 `Test-NetConnection` / `lsof -i :端口号` 核对真实端口；WSL2 开 `Allow LAN` 并用宿主机网关 IP 或切 `mirrored` |
| **第 2 步：查协议头与语法** | `Proxy tunneling failed`、`invalid proxy scheme`、`wrong version number` | 把 HTTP 端口前缀错写成 `https://`、在 CMD 里加了双引号、或者某些库不认 `socks5h://` | 全部统一先试 `HTTPS_PROXY=http://127.0.0.1:端口`，去掉 CMD 引号，去掉 `socks5h` 的 `h` |
| **第 3 步：查真实出口地区** | `403 unsupported_country_territory`、卡在 Cloudflare 验证、`Access denied` | 节点选了香港/澳门/俄罗斯，或者开了 `url-test` 自动切换把你送去了香港 | 跑 `curl -s https://chatgpt.com/cdn-cgi/trace` 看 `loc=`，切到 **US / JP / SG / TW** 并在策略组手动锁死 |
| **第 4 步：查 TLS 与系统时间** | `certificate verify failed`、`SSL_ERROR_SYSCALL`、`handshake failure` | 系统时间偏差超过几分钟、本地装了抓包软件（Charles/Fiddler）未清、或梯子老节点证书异常 | 校准系统时间；关闭其他抓包或安全卫士网络防护；确认没有误配 `NODE_EXTRA_CA_CERTS` |
| **第 5 步：查长连接与账号状态** | `stream disconnected before completion`、`429 Too Many Requests`、`OAuth callback failed` | 节点晚高峰丢包断流、`NO_PROXY` 漏写 `localhost` 导致 OAuth 回调失败、或者共享 IP 被刷爆触发 OpenAI 限流 | 换一条低丢包的 IEPL/IPLC 冷门节点；补齐 `NO_PROXY=localhost,127.0.0.1`；若持续 `429` 核对账号额度或换干净 IP 节点 |

特别拎出来说一句 `stream disconnected before completion`：用 Codex 写大段重构代码时，OpenAI 后端可能要推理思考几十秒才开始吐补丁，一旦你的梯子线路晚高峰丢包或者底层做了激进的空闲断连，流式连接就会半路掐断。这种报错往往**本地端口和环境变量都没错，纯粹是节点质量扛不住长连接，或者客户端开了自动切换把 IP 切了**——老老实实换一条人少稳定的专线并关掉自动测速，立马药到病除。

---

## 几个强烈不建议做的危险操作

帮人修过这么多次终端环境，比“不知道怎么配”更可怕的，是在网上看了野路子教程后做的一些后患无穷的操作：

1. **不要把 `HTTP_PROXY` / `HTTPS_PROXY` 永久写死进 Windows“系统环境变量”界面**：很多新手去“我的电脑 -> 属性 -> 高级系统设置 -> 环境变量”里直接新建全局 `HTTPS_PROXY`。这么干的后果是：**只要你哪天忘了先开梯子，或者梯子崩溃了，电脑上所有 Python 脚本、Git、Node、甚至某些读取系统环境变量的桌面开发工具全都会当场瘫痪**。乖乖写进 Shell 的按需函数，或者用客户端 TUN 模式才是正解。
2. **不要一边开着 TUN 模式，一边又在终端留着过期的代理环境变量**：见过有人半年前在 `.zshrc` 里写了 `export HTTPS_PROXY="http://127.0.0.1:7890"`，后来换成了 Clash Verge Rev（端口改 `7897`）并且已经开了 TUN 模式，结果一敲 `codex` 还是报错。原因就是进程优先读了写错端口的环境变量，死磕根本没在监听的 `7890` 端口，流量根本走不到 TUN 层！**切到 TUN 模式后，请务必 `unset` 或删掉旧的代理环境变量。**
3. **不要在终端环境变量里填来路不明的免费公共代理或野生 API 中转站**：Codex CLI 跑起来时，会把你的业务代码片段、报错日志甚至环境上下文往外传。普通正规梯子哪怕跑在公共专线节点上，你和 OpenAI 官方服务器之间走的也是端到端 HTTPS/TLS 加密，梯子节点只能看到你连了 `api.openai.com`，看不到明文代码；但如果你为了省事去填了来历不明的明文 HTTP 代理或第三方“免翻墙镜像中转 URL”，你的源码和 API Key 在中转服务器上就是彻底裸奔。
4. **不要图省事去设 `NODE_TLS_REJECT_UNAUTHORIZED=0` 或 `git config http.sslVerify false`**：遇到证书报错就关校验，等于拆掉防盗门锁，任何中间人都能篡改你拉下来的依赖包。
5. **不要拿香港节点当日常主力顺手跑 Codex**：即便个别香港家宽或广播 IP 偶尔能打开网页版 ChatGPT，OpenAI 对 API 和 OAuth 鉴权的地区清洗一直在收紧，香港节点随时可能从“勉强能连”变成“账号连带被风控标灰”，没必要省这几十毫秒的延迟去赌账号安全。

---

## 跑 Codex CLI 选梯子看什么：2026 年 6 家精选专线横评与算账

工具配置配得再漂亮，如果底下那根管子本身晚高峰丢包、节点三天两头换 IP，或者客户端根本不支持导入分流，跑 Codex 照样血压拉满。

站在天天泡在终端里的开发者视角，挑一条给 Codex CLI 和其他海外 CLI 工具铺路的梯子，其实就看三条硬指标：

1. **客户端自由度（能不能接 Clash Verge Rev / Sing-box / v2rayN）**：能导出通用订阅给开源第三方客户端，你才做得到开 TUN + `sniffer` 嗅探、写 `NO_PROXY` 和 `Merge YAML` 分流规则、把 OpenAI 锁死在单独手动策略组里。**只允许装官方定制端且不支持通用订阅的梯子，极客可控性会打折扣。**
2. **专线质量与地区纯度（IEPL/IPLC + 稳定的美/日/新/台节点）**：便宜公网直连或普通中转节点到了晚上九十点钟容易丢包，直接引发 Codex 长输出时的 `stream disconnected`；选过境稳定、有美西/日本/新加坡/台湾多节点的 [IEPL 专线](/network/iepl/) 或 [IPLC 专线](/network/iplc/) 是基本盘。
3. **真实流量消耗与价格算账**：很多人高估了写代码本身的流量，又低估了连带拉包的流量——**纯跑 Codex CLI 跟模型来回对话改代码，哪怕全天高强度干活，一个月也就吃 2GB ~ 8GB 流量**（纯文本和 JSON 压缩率极高，详参 [梯子流量用量对照表](/guides/data-usage/)）；**真正吃流量的，是你挂着终端代理顺手跑 `npm install`、`docker pull`、`pip install` 或拉几十 GB 的 HuggingFace 权重。** 所以算清自己要不要把包管理流量也放进代理里，直接决定了你是买几十块的百元小年付，还是上大流量月付。

下面把全站实测精选的 **6 家专线梯子**（严格按综合表现 1→6 排序）放在终端与 Codex CLI 场景下做一次硬核横评，价格全部按打折前官网原价列出并附上对应优惠码：

### 2026 年 Codex CLI 适用专线梯子对比总览

| 排名 | 梯子名称 | 核心线路与协议 | 入门 / 招牌套餐原价 | 优惠码 | 客户端支持（终端适配度） | 适合哪种开发者 |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **[光年梯](/reviews/guangnianti/)** | IEPL 专线 · VLESS | ¥89/年(50GB/月) · ¥18/月(120GB) | `GNT80`（8折） | 自研端 + Clash/小火箭/v2rayN/Sing-box（**满分适配**） | 绝大多数人闭眼首推，兼顾极低成本专车与主力日常 |
| **2** | **[极连云](/reviews/jilianyun/)** | IPLC 专线 · 不限设备 | ¥96/年(60GB/月) · ¥399不限时(600GB) | `JLY888` | 仅通用客户端 Clash/小火箭/v2rayN（**老手极友好**） | 多台电脑/服务器并发、或想囤个永不过期流量池专门跑 CLI |
| **3** | **[快狸](/reviews/kuaili/)** | IEPL 专线 · VLESS | ¥15/月(50GB) · 灵狸 ¥35/月(250GB) | `kl888` | 自研端 + Clash/Shadowrocket 通用订阅 | 想先月付低成本试水、或写代码+看 4K 视频均衡兼顾 |
| **4** | **[速界](/reviews/sujie/)** | IEPL 专线 · VLESS | ¥15/月(50GB) · 极速 ¥25/月(130GB) | `sujie888` | 自研端 + Clash/Shadowrocket 通用订阅 | 专攻 ChatGPT/Claude/Gemini/Cursor/Codex 等 AI 工具链 |
| **5** | **[边缘节点](/reviews/edgenova/)** | 全线 1 倍率 IEPL · VLESS | ¥25/月(100GB) · 不限设备 | `xk808` | **仅官方客户端（不支持 Clash/小火箭）** | 不想学任何配置文件、只想点开官端手动锁美/日/马节点开全局 |
| **6** | **[可信云](/reviews/kexinyun/)** | IEPL 专线 · VLESS | ¥15/月(60GB) · 旗舰 ¥200/月(1.2TB) | `kxy80`（8折） | 仅第三方通用订阅（Clash/小火箭等） | 懂自己写分流规则与测节点、需要低价大流量备用池的折腾党 |

---

### 1. 第 1 名：光年梯（GuangNianTi）—— 终端与日常全场景的性价比天花板

- **传送门**：[前往光年梯官网](/go/guangnianti/) ｜ [光年梯深度测评](/reviews/guangnianti/)
- **线路协议**：IEPL 专线 · VLESS · 自研客户端 + Clash/Shadowrocket/v2rayN/Sing-box 通用订阅
- **原价套餐梯度（叠优惠码 `GNT80` 享 8 折档优惠）**：
  - **限时年付小包（首推）**：¥89/年，每月 50GB 流量（折合 ¥7.4/月）
  - **基础套餐**：¥18/月，120GB/月（约 ¥0.15/GB）
  - **晋级版**：¥34/月，220GB/月
  - **专业版**：¥68/月，450GB/月
  - **至尊版**：¥130/月（超大流量档，以官网结算页实时标注为准）
- **实测点评**：光年梯排在第一的原因很实在——**它同时把“极低门槛年付专车”和“主力高性价比月付”两头都占全了**。如果你就想给终端里的 Codex CLI、Git 和日常查文档买个省心车位，¥89/年的限时年付小包每个月给 50GB，叠完 `GNT80` 8 折一年只要七十出头，平均一个月五块多，哪怕天天开着 `codex` 改项目根本用不完这 50GB；而如果你电脑上还要同时拿它看技术视频、拉海外 Docker 镜像，¥18/月 120GB 比第 2 名同价位足足多出 20GB。更关键的是它既照顾新手有自研一键端，又对程序员完全开放 **Clash Verge Rev / v2rayN / Sing-box 通用订阅**，上文写的那套 TUN + 域名分流规则拿来就能直接套。
- **真实短板**：没有不限时按量包，如果你属于一个月只用一两次终端、讨厌流量每月清零的人群，往下看第 2 名。

### 2. 第 2 名：极连云（Hyper Link）—— 不限设备 + 唯一不限时按量包的多端利器

- **传送门**：[前往极连云官网](/go/jilianyun/) ｜ [极连云深度测评](/reviews/jilianyun/)
- **线路协议**：IPLC 专线 · 不限在线设备数 · 支持 Clash/Shadowrocket/v2rayN 等主流通用客户端
- **原价套餐梯度（优惠码 `JLY888`）**：
  - **限时年付套餐（首推）**：¥96/年，每月 60GB 流量（折合 ¥8/月）
  - **基础套餐**：¥18/月，100GB/月
  - **进阶套餐**：¥32/月，200GB/月
  - **旗舰套餐**：¥60/月，500GB/月（¥0.12/GB）
  - **尊享套餐**：¥122/月，1TB/月（¥0.12/GB）
  - **不限时套餐**：¥399 一次性，600GB 用完为止（当前收录中唯一不限时按量包）
- **实测点评**：极连云是很多多设备开发者（台式机 + MacBook + 公司测试机 + 手机全挂着同一条线）的心头好。它最戳中终端痛点的有三件事：**第一是不限在线设备数**，你的家里电脑、公司电脑、云主机通过代理同时连同一个日本或美西 IPLC 节点不会互踢；**第二是全站唯一带 ¥399 一次性 600GB 不限时套餐**，如果只拿来跑 Codex、Claude、Git 和纯文本查资料，这 600GB 用完为止能稳稳陪你干两三年，平均算下来几乎零心理负担；**第三是大流量单价狠**，旗舰 500GB 和尊享 1TB 摊下来只要 ¥0.12/GB，经常在终端拉海外大镜像或跑大量数据的重度玩家极其划算。入门也有 ¥96/年（60GB/月）小包兜底。
- **真实短板**：¥18 基础月付只有 100GB，比光年梯同价位少 20GB；另外没有自研傻瓜客户端，需要你自己会装 Clash Verge Rev 或 v2rayN 导入订阅（对能折腾 Codex CLI 的用户来说倒不算门槛）。

### 3. 第 3 名：快狸（KuaiLi）—— 15 元低成本试错与 250GB 均衡甜点

- **传送门**：[前往快狸官网](/go/kuaili/) ｜ [快狸深度测评](/reviews/kuaili/)
- **线路协议**：IEPL 专线 · VLESS · 自研客户端 + Clash/Shadowrocket 通用订阅 · 2024 年开业
- **原价套餐梯度（优惠码 `kl888`）**：
  - **基础套餐**：¥15/月，50GB/月
  - **小狸**：¥22/月，100GB/月
  - **灵狸（甜点档）**：¥35/月，250GB/月（¥0.14/GB）
  - **夜狸**：¥95/月，500GB/月
  - **天狸**：¥180/月，1TB/月
- **实测点评**：有些同学对新配环境比较谨慎，不想一上来就交八九十块钱买年付，只想花十来块钱先按月试一试自己宽带连过去的晚高峰延迟。快狸 ¥15/月 50GB 就是很好的敲门砖；而如果你不仅写代码用 Codex，下班还喜欢拿同一条梯子看 Netflix、YouTube 4K，**¥35/月 250GB 的“灵狸”档（合 ¥0.14/GB）非常甜**，比很多动辄五十起步的中档流量包便宜一大截，同样支持导出给 Clash 写分流规则。
- **真实短板**：没有百元内的年付小包，也没有不限时流量包；另外到了 500GB（¥95）和 1TB（¥180）高流量段，单价明显被光年梯和极连云甩开。

### 4. 第 4 名：速界（SpeedWorld）—— 专为 AI 生产力人群微调的专线

- **传送门**：[前往速界官网](/go/sujie/) ｜ [速界深度测评](/reviews/sujie/)
- **线路协议**：IEPL 专线 · VLESS · 自研客户端 + Clash/Shadowrocket 通用订阅 · 2024 年开业 · 侧重 ChatGPT/Claude/Gemini/Cursor 等 AI 生产力场景
- **原价套餐梯度（优惠码 `sujie888`）**：
  - **基础套餐**：¥15/月，50GB/月
  - **极速版**：¥25/月，130GB/月
  - **超速版**：¥50/月，260GB/月
  - **光速版**：¥99/月，550GB/月
  - **跃迁版**：¥200/月，1TB/月
- **实测点评**：速界的定位一点都不藏着掖着——就是专门冲着 ChatGPT、Claude、Gemini、Cursor 和终端 AI 工具这波生产力需求做的 IEPL 专线，节点维护上对 AI 平台的可用性和出口稳定性倾注了更多精力。如果你只想买个月付 ¥15/50GB 或 ¥25/130GB 专心写代码、问模型，用着非常顺手，同样支持把订阅塞进 Clash / Shadowrocket 做精细分流。
- **真实短板**：中大流量段的账面性价比不如前三名。举个直观对比：同样 250GB~260GB 左右，快狸灵狸只要 ¥35，速界超速版要 ¥50；到了 1TB 档，速界 ¥200 而极连云只要 ¥122；同时它在流媒体解锁上不是主打强项。

### 5. 第 5 名：边缘节点（EdgeNova）—— 全线 1 倍率硬核 IEPL，但被“仅官端”卡住

- **传送门**：[前往边缘节点官网](/go/edgenova/) ｜ [边缘节点深度测评](/reviews/edgenova/)
- **线路协议**：全线 IEPL 专线（1 倍率）· VLESS · 60+ 节点覆盖港/台/新/日/美/马来西亚 · 不限设备 · **仅支持官方客户端（不支持 Clash/小火箭导入）**
- **原价套餐梯度（优惠码 `xk808`）**：
  - **基础套餐**：¥25/月，100GB/月（约 ¥0.25/GB）
- **实测点评**：如果单看底层传输质量，边缘节点其实挺有诚意：全线 1 倍率不搞虚标倍率套路，60 多个 IEPL 节点里甚至包含很少见的**马来西亚节点**（在 OpenAI 和 Anthropic 官方支持区里属于相当冷门干净的出口），还不限设备数，官端装上点一下就能直接连。
- **真实短板（针对终端用户的核心劝退点）**：排到第 5 名有两个非常硬的局限。第一，**不支持导入 Clash、Shadowrocket、v2rayN 或 Sing-box**，意味着你写不了自定义的 `Merge YAML` 分流规则，没法把 Clash 放进软路由或 Linux 无头服务器上做精细控制，跑终端很多时候只能依赖官端的全局/TUN 模式硬上（国内源和内网分流就得额外靠软件自身规则兜底）；第二，¥25/月 100GB 折合 ¥0.25/GB，入门单价在 6 家里面最高。适合不想碰任何第三方配置、平时习惯直接开官方客户端全球直切美/日/马节点跑终端的懒人玩家。

### 6. 第 6 名：可信云（KeXinYun）—— 梯次规整但一切靠自己动手的务实备选

- **传送门**：[前往可信云官网](/go/kexinyun/) ｜ [可信云深度测评](/reviews/kexinyun/)
- **线路协议**：IEPL 专线 · VLESS · 仅第三方客户端订阅导入（Clash/Shadowrocket 等）· 2024 年开业
- **原价套餐梯度（优惠码 `kxy80` 为 8 折档优惠码）**：
  - **月付小包**：¥15/月，60GB/月
  - **基础版**：¥25/月，150GB/月
  - **标准版**：¥50/月，300GB/月
  - **专业版**：¥100/月，600GB/月
  - **旗舰版**：¥200/月，1.2TB/月
- **实测点评**：可信云也是 2024 年起来的 IEPL 专线，套餐梯次排得非常齐整，60GB 到 1.2TB 一档不落，叠上 8 折优惠码 `kxy80` 之后，¥15 的小包折后只要 ¥12 就能拿 60GB 专线，而且因为纯走 Clash/小火箭第三方订阅，老手拿到手就能直接无缝接入本地已经写好的分流策略。
- **真实短板**：官方极其克制保守——没有自研客户端，**对 AI 工具与流媒体都不提供统一的官方解锁保障**，官网也未明写同时在线设备上限。拿它直接当 Codex CLI 唯一主力的话，你得自己动手用 `curl https://chatgpt.com/cdn-cgi/trace` 把节点逐个筛一遍，挑出当前干净不弹风控的美/日/新/台节点手动绑进策略组，更适合已经身经百战、想低成本备一个第二订阅池的老司机。

### 分场景直接拍板：不用纠结，照着抄就行

- **只想花几十块钱给 Codex / Claude / Git 配一条专用长驻通道**：直接上 **[光年梯](/go/guangnianti/) ¥89/年（50GB/月）** 叠 `GNT80`，或者 **[极连云](/go/jilianyun/) ¥96/年（60GB/月）** 叠 `JLY888`。一年不到一百块，够纯代码终端烧一整年。
- **手头多台电脑 + 远端测试机 + 不想受“月底流量清零”约束**：买 **[极连云](/go/jilianyun/) ¥399 一次性 600GB 不限时套餐** 叠 `JLY888`，不限设备同时在线，写代码用到天荒地老。
- **预算按月走、追求主力全能（终端 + 4K 视频 + 日常浏览）**：首选 **[光年梯](/go/guangnianti/) ¥18/月 120GB**（叠 `GNT80` 约 ¥14.4）；月均流量在 200GB~250GB 左右看 **[快狸](/go/kuaili/) 灵狸 ¥35/月 250GB**（`kl888`）或光年梯晋级版 ¥34/月 220GB；只想先花 15 块钱测试当地宽带稳不稳，快狸和 **[速界](/go/sujie/)** 的 ¥15/50GB 月付最合适。

---

## Codex CLI 终端代理高频 Q&A（9 个实操问答）

### 1. Codex CLI 有专门配置代理的 `config.toml` 字段吗，还是只能靠环境变量？
目前主流版本沿用标准系统网络栈，核心依然读取 `HTTPS_PROXY`、`HTTP_PROXY`、`ALL_PROXY` 和 `NO_PROXY`（或系统的 TUN 路由）。把环境变量开关函数或 TUN 配好，也是连带 `git`/`npm`/`pip` 一并解决的通用解法。

### 2. 用 ChatGPT 账号浏览器 OAuth 登录时，跳回 `localhost:1455` 报错怎么办？
**九成是因为漏配了 `NO_PROXY`，或者浏览器与终端不在同一出口节点。** 确认 `NO_PROXY` 包含 `localhost,127.0.0.1,::1`；仍失败就开 TUN 模式并锁死单条美/日节点重跑 `codex login`，无头服务器直接用 `OPENAI_API_KEY` 或端口转发鉴权。

### 3. 跑 Codex 一个月到底费多少流量？¥89/年的 50GB 够用吗？
**纯跑 Codex 对话和改代码极其省流量。** 发收的都是压缩文本与 JSON，**重度开发者一个月纯交互也就 3GB ~ 10GB**。真正烧流量的是在同一终端挂代理拉 Docker 镜像或依赖包——把国内镜像写进 `NO_PROXY`（或用 TUN 分流），50GB/月绰绰有余。

### 4. `ALL_PROXY=socks5://` 和 `HTTPS_PROXY=http://` 两个同时写会打架吗？
一般不会打架，绝大多数 HTTP 客户端库的优先级都是：`HTTPS_PROXY`（针对 `https://` 请求）高于 `ALL_PROXY`。但要注意两者的**端口号必须对应各自正确的协议**：如果你连的是 Clash Verge Rev 的 `7897` 混合端口，两边都能同时吃 HTTP 和 SOCKS5；但如果你用的是老版 v2rayN，HTTP 端口是 `10809`、SOCKS5 端口是 `10808`，千万别把协议和端口张冠李戴。

### 5. macOS 打开终端 `proxy_on` 后 `curl` 能通，为什么 `codex` 还是报超时？
重点排查两件事：第一，确认你是不是只设置了小写的 `https_proxy` 或只设置了大写（按本文成对导出的写法双保险）；第二，**检查你当前的 macOS 终端是不是运行在某种特殊封装或旧进程里**，或者把 `ALL_PROXY="socks5h://..."` 改回 `"socks5://..."` 或 `"http://..."` 试试——因为某些基于 Rust `reqwest` 构建的二进制包对 `socks5h://` 解析行为存在版本差异，先只保留 `HTTPS_PROXY="http://127.0.0.1:7897"` 单独测试最容易定位。

### 6. Windows 上打开 Clash Verge Rev 的 TUN 模式提示权限不足或无法开启怎么办？
Windows 下接管系统底层虚拟网卡必须依赖管理员权限或服务组件。在 Clash Verge Rev 的“设置”里找到 **Service Mode（服务模式）** 点安装并启用绿色小盾牌，之后重启软件再点开 TUN 开关即可，不用每次都手动右键“以管理员身份运行”。

### 7. 公司电脑装了安全软件或内网代理（如内部 PAC），开 TUN 后内网打不开怎么破？
和跑其他 AI 终端一样：第一，把内网 IP 段（`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`）和公司内网域名后缀全置顶设为 `DIRECT`；第二，如果使用了 Clash Fake-IP 模式，**务必把公司私有域名加入 `dns.fake-ip-filter` 列表里**，防止内网域名被映射成 `198.18.x.x` 假 IP 导致内网服务器认不出。

### 8. 可以用“边缘节点（EdgeNova）”的官方客户端来跑本文这套终端方案吗？
**可以跑通，但没法用本文的 `Merge YAML` 精细分流。** 因为边缘节点仅限官方客户端、不开放 Clash/Sing-box 订阅导出，用它跑 Codex 的正确操作是：在官端里手动选定一条美国、日本或马来西亚（避开香港）节点固定别动，开启官端的全局/TUN 接管模式，这样终端就能稳定连上 OpenAI；代价是遇到国内 `npm`/`pip` 镜像源时得手动临时切换官端模式或靠官方内置规则绕行。

### 9. 除了 Codex CLI，我还同时用 Claude Code、Gemini CLI、Cursor，这套终端代理能通用吗？
**100% 通用。** 无论是 OpenAI Codex CLI、Anthropic Claude Code 还是 Google Gemini CLI，底层的命令行网络机制完全一致——全靠这四个环境变量或者系统的 TUN 虚拟网卡。唯一的区别在于地区白名单敏感度（例如 Claude 对香港 IP 比 OpenAI 更敏感，且对跨国跳 IP 极易风控）。如果想一步到位把全部 AI 工具的规则和节点组配齐，可以顺手对照看本站的 [AI 梯子总指南与分流专题](/recommend/ai/) 与 [Claude 网络设置实战](/ai/claude/)。

---

## 参考来源

- OpenAI Codex CLI 官方开源仓库与网络/沙盒配置说明：`https://github.com/openai/codex`
- OpenAI API 官方支持国家与地区文档：`https://platform.openai.com/docs/supported-countries`
- curl 官方环境变量与代理协议规范（`HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` / `NO_PROXY` / `socks5h`）：`https://curl.se/docs/manpage.html`
- Mihomo（Clash Meta）官方配置文档（TUN、Sniffer 与 Fake-IP 过滤机制）：`https://wiki.metacubex.one/`
- 微软官方 WSL2 网络模式文档（NAT vs Mirrored Networking）：`https://learn.microsoft.com/en-us/windows/wsl/networking`
- 本站相关基础教程与专题延伸：[TUN 虚拟网卡模式详解](/wiki/tun-mode/) ｜ [DNS 泄露与污染排查](/wiki/dns-leak/) ｜ [代理模式与分流原理](/wiki/proxy-modes/) ｜ [AI 工具专线梯子总指南](/recommend/ai/)
