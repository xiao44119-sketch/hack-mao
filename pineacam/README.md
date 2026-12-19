# 松果 CAM 板端部署

## 接线（做减法，先跑通核心）

| 外设 | 引脚 | 备注 |
|---|---|---|
| WS2812B 灯环 DI | GPIO 4 | 5V **独立供电**，别从板子取电 |
| MG90S 舵机信号 | PWM 0 | 5V 独立供电，防 Brownout 重启 |
| KY-040 旋钮（可选） | CLK/DT/SW → GPIO 5/6/7 | |

> 没有外设也能跑：`tool_server.py` 会自动降级为 log 输出，Harness 工具调用照样返回 ok，Demo 不崩。

## 部署步骤

```bash
ssh root@<板子IP>              # 密码 sipeed
mkdir -p /root/hack-mao
# 把本目录传上去（在你的电脑上执行 scp）
# scp -r pineacam/* root@<板子IP>:/root/hack-mao/

cd /root/hack-mao
python3 tool_server.py &       # 后台启动，监听 127.0.0.1:8000
curl http://127.0.0.1:8000/status   # 自测，应返回 JSON 状态
```

开机自启（可选）：把 `python3 /root/hack-mao/tool_server.py &` 加到 `/etc/rc.local` 或建 systemd service。

## 配置 O5 Harness

1. **先在首页退出 Harness**（否则退出时会写回旧配置）
2. 复制默认配置：`cp /maixapp/modelbest/current/apps/map_omni_cam2/config.example.json /root/o5_config.json`
3. 把本仓库 `o5_config.example.json` 里的 `foreground.taskPrompt` 和 `tools.custom` 段合并进 `/root/o5_config.json`
4. 首页点 **O5 Harness → 开始**，说「请只回答松果两个字」验证；日志出现 `session.created` 即连上

## 关键坑（必读）

- 摄像头用完先 `close()` 再请求模型，否则 `AX_POOL` 错误甚至重启
- 占用摄像头/麦克风/扬声器期间，`tool_server.py` 会自动写 `/maixapp/modelbest/run/busy`，结束删除
- 麦克风/扬声器/摄像头**同一时间只能一个程序用**（首页应用和 Harness 不能同时开）
- 前台只支持 MiniCPM-o 5；`protocolVersion` 保持 `"5"`，`omniMode` 保持 `"video"`
- 板子时间不对会导致签名校验失败，先联网对时
- 401 = Key 无效或无 o5 权限；「未绑定 MAP」= 先扫码绑定
