# Leaf-disease model setup

1. Copy your complete Ultralytics NCNN model directory to `models/best_ncnn_model/` (include `model.ncnn.param`, `model.ncnn.bin` and `metadata.yaml`). Model weights and generated camera output are intentionally excluded from Git.
2. Install backend dependencies, then install Python inference dependencies in the Python environment used by the backend:
   ```bash
   python3 -m pip install -r backend/requirements-vision.txt
   ```
   Select package builds/wheels compatible with Raspberry Pi OS, architecture, Python version, PyTorch and NCNN.
3. Copy the variables from `backend/.env.disease-detection.example` into the backend runtime environment. Set `DISEASE_DETECTION_API_KEY` to a long random secret; install the same value at `/etc/hydroponic-one/disease-detection-api-key` with permissions `0600`.
4. Start the backend. It attempts to load the model at startup in a persistent Python worker. The API remains available if model files or dependencies are missing; inference returns 503 until installed.
5. Install `deploy/raspberry-pi/leaf-disease.cron` with `crontab -e`, replacing `/path/to/Hydro0x01` with the checkout path. The cron runs at 07:00, 09:00, ..., 19:00 in the Pi's local timezone and invokes the same `POST /api/disease-detection/run` endpoint as the dashboard button. Ensure `curl` is installed.

The worker reads input dimensions and class names from Ultralytics metadata/model, resizes camera frames to the model input size, and uses `conf=0.25` for prediction so low-confidence boxes do not clutter the annotated preview. Yellowing/chlorosis detections with confidence >= 0.70 trigger the dashboard warning. Configure class-name matching with `DISEASE_ABNORMAL_CLASSES`.

The latest annotated JPEG is atomically overwritten at `backend/data/leaf-disease/latest.jpg`; the latest inference result JSON is saved alongside it. The manual dashboard route uses the regular authenticated session. Scheduled cron uses a separate API key in the `x-api-key` header. Keep the key file private and restrict backend network access.
