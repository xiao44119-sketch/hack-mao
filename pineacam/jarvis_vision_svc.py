#!/usr/bin/env python3
"""
松果 CAM (PineaCam / MaixCAM2) 视觉目标自动识图微服务
运行在板端 /root/jarvis_vision_svc.py（OTA 不覆盖），端口默认 8090。

核心功能：
1. 复用板端已绑定的 MAP 账号签名凭证（零硬编码密钥、无需人工填 Key）调用 MiniCPM-V-4.7-1B；
2. POST /capture_and_describe：
   - 先检测 o5-harness-rs 是否独占摄像头，避免设备冲突；
   - 通过 MaixPy 打开摄像头 -> 预热自动曝光 -> 抓取 JPEG -> 立即同步 cam.close()（严防 AX_POOL 崩溃！）-> 调用 MiniCPM-V 提取视觉特征、目标大类与挂绳色标预设；
3. POST /analyze_jpeg：
   - 对前端上传的参考照（base64 JPEG/PNG）直接调用 MiniCPM-V 提取视觉特征（即使 O5 Harness 正在运行也完全可用！）；
4. GET /health：健康检查与绑定/摄像头占用状态。
"""

from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MAP_VISION_APP = "/maixapp/modelbest/current/apps/map_vision_cam2"
if os.path.isdir(MAP_VISION_APP) and MAP_VISION_APP not in sys.path:
    sys.path.insert(0, MAP_VISION_APP)

from map_demos import describe_jpeg, devsig  # noqa: E402
from map_demos.binding import Store  # noqa: E402

LOCK = threading.Lock()
MAX_BYTES = 3 * 1024 * 1024

RECOGNIZE_PROMPT = (
    "你正在为一台具身寻人/寻物机器人提取目标视觉特征。"
    "请仔细观察照片主体，必须全部使用简体中文回答，严格只输出一段合法 JSON（不要 Markdown、不要英文句子）：\n"
    '{"visual_signature":"28字以内简体中文外观/颜色/服装/物品特征（严禁出现英文）",'
    '"target_class":"person|cup|bottle|cat|cell phone|object",'
    '"badge_preset":"orange|amber|cyan|green|magenta|red|none"}'
)


def is_o5_running() -> bool:
    try:
        out = subprocess.check_output(["pgrep", "-f", "o5-harness-rs"], text=True).strip()
        return bool(out)
    except Exception:
        return False


def load_bound_signer():
    store = Store()
    bound = store.load_bound()
    if bound is None or not getattr(bound, "api_key", ""):
        raise RuntimeError("松果尚未绑定 MAP 账号，请先在预装应用中扫码绑定")
    signer = devsig.DeviceKey.load_or_create(store.key_path)
    return bound.api_key, signer, getattr(bound, "account", "")


def normalize_to_jpeg(raw: bytes, quality: int = 80) -> bytes:
    """若上传的是 PNG/WEBP，尝试用 MaixPy 或 PIL 转 JPEG；已是 JPEG 直接校验首尾字节返回。"""
    if len(raw) >= 4 and raw.startswith(b"\xff\xd8") and raw.endswith(b"\xff\xd9"):
        return raw
    try:
        from PIL import Image
        import io
        im = Image.open(io.BytesIO(raw)).convert("RGB")
        im.thumbnail((640, 480))
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=quality)
        return buf.getvalue()
    except Exception:
        pass
    # 兼容末尾有填充的 JPEG
    if raw.startswith(b"\xff\xd8"):
        end = raw.rfind(b"\xff\xd9")
        if end > 2:
            return raw[: end + 2]
    raise ValueError("需要有效的 JPEG/PNG 图片字节（若为 PNG 且板端无 Pillow 请先转为 JPEG）")


def capture_camera_jpeg_in_main(out_path: str, width: int = 640, height: int = 480, quality: int = 78) -> int:
    """必须在独立进程主线程内执行：抓取 JPEG -> 同步 cam.close() -> 进程退出自动彻底释放 AX_POOL！"""
    from maix import camera, image

    cam = None
    try:
        try:
            cam = camera.Camera(width, height, image.Format.FMT_RGB888, fps=15)
        except Exception:
            cam = camera.Camera(width, height, image.Format.FMT_RGB888)
        frame = None
        for _ in range(8):
            frame = cam.read(block=True, block_ms=1500)
            if frame is None:
                time.sleep(0.05)
        if frame is None:
            raise RuntimeError("摄像头读帧超时")
        data = frame.to_jpeg(quality).to_bytes()
        if not data or not data.startswith(b"\xff\xd8"):
            raise RuntimeError("JPEG 编码失败")
        if not data.endswith(b"\xff\xd9"):
            end = data.rfind(b"\xff\xd9")
            if end > 2:
                data = data[: end + 2]
        with open(out_path, "wb") as f:
            f.write(data)
        return len(data)
    finally:
        if cam is not None:
            try:
                cam.close()
            except Exception:
                pass
            time.sleep(0.2)


def capture_camera_jpeg(width: int = 640, height: int = 480, quality: int = 78) -> bytes:
    """通过子进程主线程抓拍，规避 MaixPy signal() 主线程限制并彻底避免 AX_POOL 泄漏。"""
    tmp_path = "/tmp/jarvis_pineacam_snap.jpg"
    if os.path.exists(tmp_path):
        try:
            os.remove(tmp_path)
        except Exception:
            pass
    proc = subprocess.run(
        [sys.executable, os.path.abspath(__file__), "--grab-jpeg", tmp_path, str(width), str(height), str(quality)],
        capture_output=True,
        text=True,
        timeout=20,
    )
    if proc.returncode != 0 or not os.path.isfile(tmp_path):
        err = (proc.stderr or proc.stdout or "抓拍子进程异常").strip()
        raise RuntimeError(err[-240:])
    with open(tmp_path, "rb") as f:
        data = f.read()
    try:
        os.remove(tmp_path)
    except Exception:
        pass
    if len(data) < 200:
        raise RuntimeError("抓拍图片过小")
    return data


def parse_model_json(text: str) -> dict:
    cleaned = re.sub(r"```json\s*|```", "", text or "", flags=re.I).strip()
    s = cleaned.find("{")
    e = cleaned.rfind("}")
    if s >= 0 and e > s:
        try:
            obj = json.loads(cleaned[s : e + 1])
            sig = str(obj.get("visual_signature") or "").strip()
            cls = str(obj.get("target_class") or "person").strip()
            badge = str(obj.get("badge_preset") or "none").strip().lower()
            if cls not in ("person", "cup", "bottle", "cat", "cell phone", "object"):
                cls = "person"
            if badge not in ("orange", "amber", "cyan", "green", "magenta", "red", "none"):
                badge = "none"
            if sig:
                return {
                    "visual_signature": sig[:48],
                    "target_class": cls,
                    "badge_preset": badge,
                    "raw_text": text,
                }
        except Exception:
            pass
    # 兜底：若模型直接返回自然语言描述
    short = re.sub(r"\s+", " ", cleaned)[:40]
    return {
        "visual_signature": short or "已完成松果视觉采样特征提取",
        "target_class": "person",
        "badge_preset": "none",
        "raw_text": text,
    }


def analyze_jpeg_with_minicpm(jpeg: bytes, target_name: str = "") -> dict:
    api_key, signer, account = load_bound_signer()
    prompt = RECOGNIZE_PROMPT
    if target_name:
        prompt = f"目标代称：{target_name}。\n{RECOGNIZE_PROMPT}"
    t0 = time.time()
    text = describe_jpeg(api_key, jpeg, prompt, signer=signer)
    elapsed_ms = int((time.time() - t0) * 1000)
    parsed = parse_model_json(text)
    parsed["elapsed_ms"] = elapsed_ms
    parsed["model"] = "MiniCPM-V-4.7-1B"
    parsed["account"] = account
    return parsed


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _json(self, code: int, data: dict):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/health":
            bound_ok = False
            account = ""
            try:
                _, _, account = load_bound_signer()
                bound_ok = True
            except Exception:
                pass
            return self._json(
                200,
                {
                    "ok": True,
                    "service": "pineacam-vision-svc",
                    "bound": bound_ok,
                    "account": account,
                    "o5_running": is_o5_running(),
                    "model": "MiniCPM-V-4.7-1B",
                },
            )
        return self._json(404, {"ok": False, "error": "not_found"})

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        try:
            body = self._read_json()
        except Exception as e:
            return self._json(400, {"ok": False, "error": f"bad_json: {e}"})

        if path == "/capture_and_describe":
            if is_o5_running():
                return self._json(
                    409,
                    {
                        "ok": False,
                        "error": "O5 Harness 正在占用松果摄像头。请先在松果屏幕点右上角退出 O5 回到首页再点「松果拍照识图」，或直接上传照片由 MiniCPM-V 自动识图。",
                    },
                )
            target_name = str(body.get("target_name") or "").strip()
            with LOCK:
                try:
                    jpeg = capture_camera_jpeg()
                    result = analyze_jpeg_with_minicpm(jpeg, target_name=target_name)
                    b64 = base64.b64encode(jpeg).decode("ascii")
                    return self._json(
                        200,
                        {
                            "ok": True,
                            "source": "pineacam_camera",
                            "target_name": target_name,
                            "image_base64": f"data:image/jpeg;base64,{b64}",
                            "jpeg_bytes": len(jpeg),
                            **result,
                        },
                    )
                except Exception as e:
                    return self._json(500, {"ok": False, "error": f"拍照识图失败：{e}"})

        if path == "/analyze_jpeg":
            image_b64 = str(body.get("image_base64") or "").strip()
            target_name = str(body.get("target_name") or "").strip()
            if not image_b64:
                return self._json(400, {"ok": False, "error": "缺少 image_base64"})
            if "," in image_b64:
                image_b64 = image_b64.split(",", 1)[1]
            try:
                raw = base64.b64decode(image_b64)
                if len(raw) > MAX_BYTES:
                    return self._json(400, {"ok": False, "error": "图片超过 3MB"})
                jpeg = normalize_to_jpeg(raw)
                result = analyze_jpeg_with_minicpm(jpeg, target_name=target_name)
                return self._json(
                    200,
                    {
                        "ok": True,
                        "source": "uploaded_photo",
                        "target_name": target_name,
                        "jpeg_bytes": len(jpeg),
                        **result,
                    },
                )
            except Exception as e:
                return self._json(500, {"ok": False, "error": f"视觉特征识别失败：{e}"})

        return self._json(404, {"ok": False, "error": "unknown_endpoint"})


def main():
    if len(sys.argv) >= 3 and sys.argv[1] == "--grab-jpeg":
        out_path = sys.argv[2]
        w = int(sys.argv[3]) if len(sys.argv) > 3 else 640
        h = int(sys.argv[4]) if len(sys.argv) > 4 else 480
        q = int(sys.argv[5]) if len(sys.argv) > 5 else 78
        n = capture_camera_jpeg_in_main(out_path, w, h, q)
        print(f"GRAB_OK {n}")
        return
    port = int(os.environ.get("JARVIS_VISION_PORT", "8090"))
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print(f"[PineaCam Vision Svc] Listening on 0.0.0.0:{port} (MiniCPM-V-4.7-1B)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
