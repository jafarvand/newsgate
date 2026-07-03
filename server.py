from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import time
import urllib.error
import urllib.request


ASR_ENDPOINT = "https://tts.zekabot.com/v1/audio/transcriptions"
ARTIFACTS_DIR = Path("artifacts")
LIVE_DIR = ARTIFACTS_DIR / "live"
QUEUE_FILE = ARTIFACTS_DIR / "employee_queue.json"
DEFAULT_HLS_URL = "https://ncdn.telewebion.ir/irinn/live/playlist.m3u8"


class NewsgateHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/api/queue":
            self.send_json({"items": read_queue()})
            return

        super().do_GET()

    def do_POST(self):
        if self.path == "/api/transcribe-demo":
            self.transcribe_demo()
            return

        if self.path == "/api/capture-live":
            self.capture_live()
            return

        self.send_error(404)

    def transcribe_demo(self):
        try:
            with open("artifacts/irinn_demo_30s.wav", "rb") as audio_file:
                payload = transcribe_audio(audio_file.read())

            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(payload)
        except urllib.error.HTTPError as error:
            self.send_asr_error(error)
        except Exception as error:
            self.send_json({"error": str(error)}, status=500)

    def capture_live(self):
        try:
            payload = self.read_json_body()
            hls_url = payload.get("hlsUrl") or DEFAULT_HLS_URL
            source_url = payload.get("sourceUrl") or "https://telewebion.ir/live/irinn"
            source_name = payload.get("sourceName") or "IRINN / شبکه خبر"
            duration = max(5, min(int(payload.get("duration") or 30), 120))
            timestamp = time.strftime("%Y%m%d_%H%M%S")

            LIVE_DIR.mkdir(parents=True, exist_ok=True)
            video_path = LIVE_DIR / f"irinn_live_{timestamp}.mp4"
            audio_path = LIVE_DIR / f"irinn_live_{timestamp}.wav"

            run_ffmpeg_capture(hls_url, duration, video_path)
            run_ffmpeg_audio(video_path, audio_path)
            asr_payload = transcribe_audio(audio_path.read_bytes())
            transcript = json.loads(asr_payload.decode("utf-8")).get("text", "").strip()

            item = {
                "id": f"irinn-{timestamp}",
                "sourceName": source_name,
                "sourceUrl": source_url,
                "hlsUrl": hls_url,
                "capturedAt": timestamp,
                "duration": duration,
                "videoPath": str(video_path).replace("\\", "/"),
                "audioPath": str(audio_path).replace("\\", "/"),
                "transcript": transcript,
                "status": "pending_review",
                "feedback": [],
            }

            queue = [item] + read_queue()
            write_queue(queue[:25])
            self.send_json({"item": item, "items": queue[:25]})
        except urllib.error.HTTPError as error:
            self.send_asr_error(error)
        except subprocess.CalledProcessError as error:
            stderr = (error.stderr or b"").decode("utf-8", errors="replace")
            self.send_json({"error": f"ffmpeg failed: {stderr[-800:]}"}, status=500)
        except Exception as error:
            self.send_json({"error": str(error)}, status=500)

    def read_json_body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if not length:
            return {}
        body = self.rfile.read(length)
        return json.loads(body.decode("utf-8"))

    def send_asr_error(self, error):
        payload = error.read() or str(error).encode("utf-8")
        self.send_response(error.code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.end_headers()
        self.wfile.write(payload)

    def send_json(self, payload, status=200):
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.end_headers()
        self.wfile.write(json.dumps(payload, ensure_ascii=False).encode("utf-8"))


def run_ffmpeg_capture(hls_url, duration, video_path):
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-headers",
            "User-Agent: Mozilla/5.0\r\nReferer: https://telewebion.ir/live/irinn\r\n",
            "-i",
            hls_url,
            "-t",
            str(duration),
            "-c",
            "copy",
            str(video_path),
        ],
        check=True,
        capture_output=True,
    )


def run_ffmpeg_audio(video_path, audio_path):
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(video_path),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            str(audio_path),
        ],
        check=True,
        capture_output=True,
    )


def transcribe_audio(audio):
    boundary = "----newsgate-demo-boundary"
    body = b"".join(
        [
            part_field(boundary, "model", "whisper-1"),
            part_field(boundary, "language", "fa"),
            part_file(boundary, "file", "audio.wav", "audio/wav", audio),
            f"--{boundary}--\r\n".encode("utf-8"),
        ]
    )

    request = urllib.request.Request(
        ASR_ENDPOINT,
        data=body,
        method="POST",
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
    )

    with urllib.request.urlopen(request, timeout=120) as response:
        return response.read()


def read_queue():
    if not QUEUE_FILE.exists():
        return []
    return json.loads(QUEUE_FILE.read_text(encoding="utf-8"))


def write_queue(items):
    ARTIFACTS_DIR.mkdir(exist_ok=True)
    QUEUE_FILE.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")


def part_field(boundary, name, value):
    return (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="{name}"\r\n\r\n'
        f"{value}\r\n"
    ).encode("utf-8")


def part_file(boundary, name, filename, content_type, payload):
    header = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="{name}"; filename="{filename}"\r\n'
        f"Content-Type: {content_type}\r\n\r\n"
    ).encode("utf-8")
    return header + payload + b"\r\n"


if __name__ == "__main__":
    port = int(os.environ.get("NEWSGATE_PORT", "5173"))
    server = ThreadingHTTPServer(("127.0.0.1", port), NewsgateHandler)
    print(f"Newsgate dashboard: http://127.0.0.1:{port}/")
    server.serve_forever()
