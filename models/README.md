# Trained leaf disease model

Copy the complete Ultralytics-exported NCNN model directory onto the Raspberry Pi at:

```text
models/best_ncnn_model/model.ncnn.param
models/best_ncnn_model/model.ncnn.bin
models/best_ncnn_model/metadata.yaml
```

The trained weights and metadata are deployment artifacts and are intentionally not committed to this repository. Install them through your private deployment process. At backend startup, the persistent inference worker loads the directory with Ultralytics `YOLO`; metadata provides class labels and image dimensions. The default model path is `models/best_ncnn_model` and can be overridden with `DISEASE_MODEL_PATH`.

Install Python dependencies from `backend/requirements-vision.txt` in the environment selected by `DISEASE_PYTHON`. On Raspberry Pi, use versions/wheels compatible with its OS, CPU architecture, Python, PyTorch, and NCNN support.

The latest annotated camera image and result JSON are overwritten under `backend/data/leaf-disease/` by default; neither is committed. Classes matching `yellowing` or `chlorosis` are flagged as abnormal at confidence >= 0.70. Set `DISEASE_ABNORMAL_CLASSES` to a comma-separated list matching your model's class labels if needed.
