#!/usr/bin/env python3
"""Persistent JSON-lines worker for Raspberry Pi leaf disease inference."""

import json
import os
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path


def emit(payload):
    sys.stdout.write(json.dumps(payload, allow_nan=False) + "\n")
    sys.stdout.flush()


def read_input_size(metadata_path, model):
    try:
        import yaml
        with metadata_path.open("r", encoding="utf-8") as metadata_file:
            metadata = yaml.safe_load(metadata_file) or {}
        size = metadata.get("imgsz") or metadata.get("img_size") or metadata.get("input_size")
        if isinstance(size, int):
            return size, size
        if isinstance(size, (list, tuple)) and len(size) >= 2:
            return int(size[0]), int(size[1])
    except (OSError, ValueError, TypeError):
        pass

    size = getattr(model, "overrides", {}).get("imgsz", 640)
    if isinstance(size, int):
        return size, size
    if isinstance(size, (list, tuple)) and len(size) >= 2:
        return int(size[0]), int(size[1])
    return 640, 640


def main():
    import cv2
    from ultralytics import YOLO

    model_path = Path(sys.argv[1]).resolve()
    image_path = Path(sys.argv[2]).resolve()
    camera_index = int(sys.argv[3])
    alert_threshold = float(sys.argv[4])
    abnormal_classes = {
        value.strip().casefold()
        for value in os.environ.get("DISEASE_ABNORMAL_CLASSES", "yellowing,chlorosis").split(",")
        if value.strip()
    }

    metadata_path = model_path / "metadata.yaml"
    if not (model_path / "model.ncnn.param").is_file() or not (model_path / "model.ncnn.bin").is_file():
        raise FileNotFoundError(f"NCNN model files are missing from {model_path}")

    model = YOLO(str(model_path), task="detect")
    height, width = read_input_size(metadata_path, model)
    image_path.parent.mkdir(parents=True, exist_ok=True)
    emit({"type": "ready", "inputWidth": width, "inputHeight": height})

    for line in sys.stdin:
        try:
            command = json.loads(line)
            if command.get("action") != "infer":
                emit({"type": "error", "error": "Unsupported worker command"})
                continue

            camera = cv2.VideoCapture(camera_index)
            try:
                if not camera.isOpened():
                    raise RuntimeError(f"Unable to open camera index {camera_index}")
                ok, frame = camera.read()
                if not ok or frame is None:
                    raise RuntimeError("Camera did not provide an image")
                captured_at = datetime.now(timezone.utc).isoformat()
            finally:
                camera.release()

            resized = cv2.resize(frame, (width, height), interpolation=cv2.INTER_AREA)
            # Keep candidate/result and annotated-image thresholds aligned so
            # low-confidence detections do not clutter the preview boxes.
            predictions = model.predict(source=resized, imgsz=[height, width], conf=0.25, device="cpu", verbose=False)
            result = predictions[0]
            names = result.names
            detections = []
            abnormal = False

            if result.boxes is not None:
                for box in result.boxes:
                    class_id = int(box.cls.item())
                    score = float(box.conf.item())
                    label = str(names.get(class_id, class_id) if isinstance(names, dict) else names[class_id])
                    coords = [round(float(value), 2) for value in box.xyxy[0].tolist()]
                    normalized_label = label.casefold()
                    is_yellowing = (
                        normalized_label in abnormal_classes
                        or "yellow" in normalized_label
                        or "chlorosis" in normalized_label
                    ) and score >= alert_threshold
                    abnormal = abnormal or is_yellowing
                    detections.append({
                        "classId": class_id,
                        "className": label,
                        "confidence": score,
                        "box": coords,
                        "abnormal": is_yellowing,
                    })

            annotated = result.plot()
            ok, encoded = cv2.imencode(".jpg", annotated, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
            if not ok:
                raise RuntimeError("Could not encode annotated camera image")
            fd, temporary_name = tempfile.mkstemp(prefix="leaf-disease-", suffix=".jpg", dir=str(image_path.parent))
            try:
                with os.fdopen(fd, "wb") as image_file:
                    image_file.write(encoded.tobytes())
                os.replace(temporary_name, image_path)
            finally:
                if os.path.exists(temporary_name):
                    os.unlink(temporary_name)

            detections.sort(key=lambda item: item["confidence"], reverse=True)
            emit({
                "type": "result",
                "capturedAt": captured_at,
                "detections": detections,
                "abnormal": abnormal,
                "alertThreshold": alert_threshold,
                "imageUrl": "/api/disease-detection/latest/image",
                "inputWidth": width,
                "inputHeight": height,
            })
        except Exception as error:  # Keep the worker alive for later requests.
            emit({"type": "error", "error": str(error)})


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"leaf disease worker startup failed: {error}", file=sys.stderr, flush=True)
        emit({"type": "startup_error", "error": str(error)})
        sys.exit(1)
