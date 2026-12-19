# 🐱 hack-mao · 贾维斯·具身版（JARVIS Embodied）

> HackFlows·S1 青岛黑客松 · 48H 全新作品 · 硬件赛道方向 03「虚实跨界派·软硬融合联动终端」
>
> **一句话**：让贾维斯从屏幕里走出来——松果 CAM 是他的眼睛和耳朵，MiniCPM-o 5 是大脑，舵机云台是他的头，灯环是他的情绪，浏览器里的琥珀神经元球是他的"数字灵魂"。一句话，实体与数字同时响应。

---

## 🎯 作品概念

传统 AI 助手困在屏幕里。本作品把大模型 Agent **接入真实物理终端**，打通「虚实跨界」最后一公里：

```
你说话 → 松果CAM听见(MiniCPM-o 5) → 理解意图
       ├→ 实体响应：舵机转头看你 + 灯环变色 + 屏幕表情 + 语音口播
       └→ 数字响应：3D琥珀神经元球同步变色/加速/展开蓝图
```

**评委看得见的三件事**：
1. **真实可动**：舵机云台物理转向、灯环物理变色（不是渲染动画）
2. **软硬融合**：同一个 Agent 决策，同时驱动实体硬件 + 3D 数字孪生
3. **全模态交互**：看、听、说、思考一体，可随时打断

---

## 🧩 用了哪些模型

| 用途 | 模型 | 接入方式 |
|---|---|---|
| 前台实时看听说 | `minicpm-o5-realtime`（MiniCPM-o 5） | MAP 平台 WSS `/v1/realtime`，板端扫码绑定免填 Key |
| 视觉理解（可选） | `MiniCPM-V-4.7-*` | MAP 平台 OpenAI 兼容 API |
| 后台多步推理（可选） | 任意 OpenAI 兼容文本模型 | CPM Harness `background` 配置 |
| Agent 运行时 | CPM Harness（O5 Harness） | 板端预装，OTA 更新 |

## 🔧 用了哪些硬件

| 硬件 | 作用 | 接口 |
|---|---|---|
| 松果 CAM（PineaCam / MaixCAM2） | 主控，摄像头+双麦+扬声器+触屏 | AX630C / Ubuntu 22.04 / MaixPy 4.12.6 |
| WS2812B 灯环（16 位） | 情绪可视化（琥珀/青/赤） | GPIO / PWM，`DI → GPIO 4`，5V 独立供电 |
| MG90S 舵机（可选） | 云台转向，"转头看你" | PWM，建议独立 5V 电源防 Brownout |
| KY-040 旋钮（可选） | 物理调节"神经活性" | GPIO 5/6/7 |

> 硬件做减法原则：核心演示只需 **松果 CAM 板载能力（灯效可用屏幕替代）+ 灯环**。舵机/云台是加分项，按需接入。

---

## 🚀 快速开始

### 1. 松果 CAM 上手（板子屏幕上操作）
1. Type-C 供电 + 打开侧面电源开关；设置 → WiFi 连网（网页认证的 WiFi 不支持，用手机热点）
2. `platform.modelbest.cn` 手机号注册 → 设置页绑定松果 CAM → 板上预装应用扫码绑定 → 体验额度自动到账
3. SSH 连板：`ssh root@<板子IP>`，默认密码 `sipeed`（IP 在 设置 → 设备信息）

### 2. 部署 Agent 工具服务（本仓库）
```bash
# 把 pineacam/ 目录传到板子
scp -r pineacam root@<板子IP>:/root/hack-mao
ssh root@<板子IP>
cd /root/hack-mao
python3 tool_server.py &        # 启动本地 HTTP 工具服务(127.0.0.1:8000)
```

### 3. 配置 O5 Harness
```bash
# 先在板子首页退出 Harness，否则退出时会写回旧设置
cp /maixapp/modelbest/current/apps/map_omni_cam2/config.example.json /root/o5_config.json
# 把本仓库 pineacam/o5_config.example.json 的 tools.custom 段合并进 /root/o5_config.json
# 重启 Harness：首页点 O5 Harness → 开始
```

### 4. 打开数字孪生界面
浏览器打开 `digital-twin/index.html`（或部署到 GitHub Pages），确认与板端状态同步。

### 5. 演示口令
见 [demo/SCRIPT.md](demo/SCRIPT.md)。

---

## 📁 目录结构

```
hack-mao/
├── README.md                  # 本文件
├── pineacam/
│   ├── tool_server.py         # 板端 HTTP 工具服务（MaixPy 控制灯环/舵机/屏幕）
│   ├── o5_config.example.json # O5 Harness 配置样例（自定义工具声明）
│   └── README.md              # 板端部署细节
├── digital-twin/
│   ├── index.html             # 3D 琥珀神经元数字孪生界面
│   ├── css/style.css
│   └── js/neural-core.js      # 神经元球引擎 + 硬件状态桥接
└── demo/
    └── SCRIPT.md              # 现场演示脚本 + 评分点映射
```

---

## ⚠️ 安全与红线

- **不含任何 API Key**：仓库仅存配置样例，真实 Key 放板端 `/root/o5_config.json` 或环境变量，**禁止提交**
- 摄像头用完先 `close()` 再调模型；占用摄像头/麦克风期间把 PID 写 `/maixapp/modelbest/run/busy`
- 麦克风/扬声器/摄像头同一时间只能一个程序使用
- 演示视频必须**真机录制**，禁止纯 3D 渲染充当作品主体

---

## 🏆 赛题契合

命中硬件赛道方向 03「虚实跨界派·软硬融合联动终端」+ 权重：
- 原创脑洞奇思 30%：AI 助手"走出屏幕"的具身化叙事
- 物理世界真实可动 30%：舵机转头 + 灯环变色 + 语音口播
- 工程巧思与完成度 25%：CPM Harness 自定义工具 + 数字孪生同步
- 现场交互体验 15%：游园会路人可直接对话互动
