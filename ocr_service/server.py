"""PaddleOCR as a small internal HTTP service: POST image bytes to /read."""
import io
import json
from http.server import BaseHTTPRequestHandler, HTTPServer

import numpy as np
from paddleocr import PaddleOCR
from PIL import Image

engine = PaddleOCR(text_detection_model_name="PP-OCRv6_tiny_det",
                   text_recognition_model_name="PP-OCRv6_tiny_rec",
                   use_doc_orientation_classify=False, use_doc_unwarping=False,
                   use_textline_orientation=False, enable_mkldnn=False)


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        size = int(self.headers.get("Content-Length", 0))
        if self.path != "/read" or not 0 < size <= 8_000_000:
            self.send_error(404)
            return
        try:
            image = Image.open(io.BytesIO(self.rfile.read(size))).convert("RGB")
            result = engine.predict(np.array(image)[:, :, ::-1])[0]
            scores = [float(s) for s in result["rec_scores"]]
            body = json.dumps({"text": "\n".join(result["rec_texts"]),
                               "confidence": sum(scores) / len(scores) if scores else 0}).encode()
        except Exception as error:
            print("OCR failed:", error)
            self.send_error(500)
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    print("PaddleOCR service on http://127.0.0.1:8001")
    HTTPServer(("127.0.0.1", 8001), Handler).serve_forever()
