from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import urllib.error
import urllib.request


ASR_ENDPOINT = "https://tts.zekabot.com/v1/audio/transcriptions"


class NewsgateHandler(SimpleHTTPRequestHandler):
    def do_POST(self):
        if self.path != "/api/transcribe-demo":
            self.send_error(404)
            return

        try:
            with open("artifacts/irinn_demo_30s.wav", "rb") as audio_file:
                audio = audio_file.read()

            boundary = "----newsgate-demo-boundary"
            body = b"".join(
                [
                    part_field(boundary, "model", "whisper-1"),
                    part_field(boundary, "language", "fa"),
                    part_file(boundary, "file", "irinn_demo_30s.wav", "audio/wav", audio),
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
                payload = response.read()
                status = response.status

            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(payload)
        except urllib.error.HTTPError as error:
            payload = error.read() or str(error).encode("utf-8")
            self.send_response(error.code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(payload)
        except Exception as error:
            payload = json.dumps({"error": str(error)}).encode("utf-8")
            self.send_response(500)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(payload)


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
