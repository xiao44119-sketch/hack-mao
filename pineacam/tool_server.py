#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
hack-mao · 松果CAM 板端工具服务
在板上跑一个本地 HTTP 服务(127.0.0.1:8000)，供 CPM Harness 的自定义 HTTP 工具调用。
把「AI 的意图」翻译成「物理世界的动作」：灯环、舵机、屏幕、蜂鸣器。

MaixPy 4.12.6 / Ubuntu 22.04 aarch64 (AX630C, MaixCAM2)
硬件按实际接线启用；缺硬件时自动降级为 log，保证 Demo 不崩。
"""
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# ---------- 硬件抽象：有硬件走硬件，没硬件走 log ----------
HAS_MAIX = False
try:
    from maix import gpio, pwm, app, time as maix_time
    HAS_MAIX = True
except Exception:
    pass

STATE = {
    "spectrum": "amber",   # amber / cyan / crimson
    "activity": 55,        # 0-100 神经活性
    "head_angle": 90,      # 舵机角度 0-180
    "mood": "idle",        # idle / listening / thinking / excited
    "busy_pid_written": False,
}

BUSY_FILE = "/maixapp/modelbest/run/busy"

SPECTRUM_RGB = {
    "amber":  (255, 170, 40),
    "cyan":   (40, 220, 255),
    "crimson":(255, 60, 70),
}

def mark_busy():
    """占用外设期间写 busy 标记，防 OTA 中途升级；结束时删除。"""
    try:
        if not STATE["busy_pid_written"]:
            os.makedirs(os.path.dirname(BUSY_FILE), exist_ok=True)
            with open(BUSY_FILE, "w") as f:
                f.write(str(os.getpid()))
            STATE["busy_pid_written"] = True
    except Exception as e:
        print("mark_busy:", e)

def mark_free():
    try:
        if STATE["busy_pid_written"]:
            if os.path.exists(BUSY_FILE):
                os.remove(BUSY_FILE)
            STATE["busy_pid_written"] = False
    except Exception as e:
        print("mark_free:", e)

# 灯环：优先 WS2812B，缺失则用板载屏幕/日志降级
_led = None
def init_led():
    global _led
    if not HAS_MAIX:
        return
    try:
        from maix import neopixel
        _led = neopixel.NeoPixel(4, 16)  # DI -> GPIO4, 16 位
    except Exception as e:
        print("NeoPixel unavailable, fallback to log:", e)

def set_ring(rgb, brightness=100):
    r, g, b = rgb
    k = brightness / 100.0
    r, g, b = int(r*k), int(g*k), int(b*k)
    mark_busy()
    try:
        if _led is not None:
            for i in range(_led.count):
                _led[i] = (r, g, b)
            _led.show()
        else:
            print(f"[LED] rgb=({r},{g},{b})")
    finally:
        mark_free()

# 舵机：MG90S, PWM
_servo = None
def init_servo():
    global _servo
    if not HAS_MAIX:
        return
    try:
        _servo = pwm.PWM(0)   # 按实际 PWM 通道调整
        _servo.set_freq(50)   # 舵机 50Hz
    except Exception as e:
        print("Servo unavailable:", e)

def angle_to_duty(angle):
    # 0°~180° -> 2%~12% 占空比(500us~2500us @50Hz)
    return 2.0 + (max(0, min(180, angle)) / 180.0) * 10.0

def set_servo(angle):
    mark_busy()
    try:
        a = max(0, min(180, int(angle)))
        if _servo is not None:
            _servo.set_duty(angle_to_duty(a))
        print(f"[SERVO] angle={a}")
        STATE["head_angle"] = a
    finally:
        mark_free()

# ---------- 工具动作 ----------
def act_set_spectrum(spectrum="amber", activity=None):
    spectrum = str(spectrum).lower()
    if spectrum not in SPECTRUM_RGB:
        spectrum = "amber"
    STATE["spectrum"] = spectrum
    if activity is not None:
        STATE["activity"] = max(0, min(100, int(activity)))
    set_ring(SPECTRUM_RGB[spectrum], 70 + STATE["activity"] // 5)
    return {"ok": True, "spectrum": spectrum, "activity": STATE["activity"]}

def act_set_head(angle=90):
    set_servo(angle)
    return {"ok": True, "angle": STATE["head_angle"]}

def act_set_mood(mood="idle"):
    mood = str(mood).lower()
    STATE["mood"] = mood
    mood_spec = {
        "idle":      ("cyan", 45),
        "listening": ("cyan", 75),
        "thinking":  ("amber", 65),
        "excited":   ("crimson", 95),
    }
    spec, act = mood_spec.get(mood, ("amber", 55))
    return act_set_spectrum(spec, act)

def act_pulse(times=3):
    """情绪脉冲：呼吸灯效果"""
    base = SPECTRUM_RGB[STATE["spectrum"]]
    for _ in range(max(1, min(10, int(times)))):
        set_ring(base, 100)
        time.sleep(0.12)
        set_ring(base, 30)
        time.sleep(0.12)
    return {"ok": True, "pulses": times}

def act_status():
    return {"ok": True, **STATE, "has_maix": HAS_MAIX}

# ---------- HTTP 路由 ----------
ROUTES = {
    "set_spectrum": lambda p: act_set_spectrum(p.get("spectrum", "amber"), p.get("activity")),
    "set_head":     lambda p: act_set_head(p.get("angle", 90)),
    "set_mood":     lambda p: act_set_mood(p.get("mood", "idle")),
    "pulse":        lambda p: act_pulse(p.get("times", 3)),
    "status":       lambda p: act_status(),
}

class Handler(BaseHTTPRequestHandler):
    def _send(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        # 允许浏览器/3D孪生轮询状态: /status
        path = self.path.split("?")[0].strip("/")
        fn = ROUTES.get(path)
        if fn:
            try:
                self._send(fn({}))
            except Exception as e:
                self._send({"ok": False, "error": str(e)}, 500)
        else:
            self._send({"ok": True, "name": "hack-mao tool server",
                        "tools": list(ROUTES.keys())}, 200)

    def do_POST(self):
        path = self.path.split("?")[0].strip("/")
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length) if length else b"{}"
        try:
            params = json.loads(raw.decode("utf-8"))
        except Exception:
            params = {}
        fn = ROUTES.get(path)
        if fn:
            try:
                self._send(fn(params))
            except Exception as e:
                self._send({"ok": False, "error": str(e)}, 500)
        else:
            self._send({"ok": False, "error": "unknown tool"}, 404)

    def log_message(self, fmt, *args):
        # 精简日志，避免刷屏
        pass

def main():
    init_led()
    init_servo()
    srv = ThreadingHTTPServer(("127.0.0.1", 8000), Handler)
    print("hack-mao tool server listening on 127.0.0.1:8000")
    print("tools:", ", ".join(ROUTES.keys()))
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        mark_free()
        srv.shutdown()

if __name__ == "__main__":
    main()
