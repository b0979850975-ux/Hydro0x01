#ifndef KALMAN_FILTER_1D_H
#define KALMAN_FILTER_1D_H

#include <math.h>

/**
 * Reusable scalar (one-dimensional) Kalman filter.
 *
 * The first finite measurement initializes the estimate directly, avoiding
 * an artificial transient from a zero-valued prior. Non-finite measurements
 * are ignored; update() returns the latest estimate (or NAN before init).
 */
class KalmanFilter1D {
public:
    explicit KalmanFilter1D(float processNoise = 0.01f,
                            float measurementNoise = 0.1f,
                            float initialEstimateError = 1.0f)
        : _processNoise(processNoise >= 0.0f ? processNoise : 0.01f),
          _measurementNoise(measurementNoise > 0.0f ? measurementNoise : 0.1f),
          _estimateError(initialEstimateError > 0.0f ? initialEstimateError : 1.0f),
          _estimate(0.0f),
          _initialized(false) {}

    /** Add a measurement and return the filtered estimate. */
    float update(float measurement) {
        if (!isfinite(measurement)) {
            return _initialized ? _estimate : NAN;
        }

        if (!_initialized) {
            _estimate = measurement;
            _initialized = true;
            return _estimate;
        }

        _estimateError += _processNoise;
        const float gain = _estimateError / (_estimateError + _measurementNoise);
        _estimate += gain * (measurement - _estimate);
        _estimateError *= (1.0f - gain);
        return _estimate;
    }

    bool isInitialized() const { return _initialized; }
    float value() const { return _initialized ? _estimate : NAN; }

    void reset() {
        _estimate = 0.0f;
        _estimateError = 1.0f;
        _initialized = false;
    }

    void setNoise(float processNoise, float measurementNoise) {
        if (isfinite(processNoise) && processNoise >= 0.0f) {
            _processNoise = processNoise;
        }
        if (isfinite(measurementNoise) && measurementNoise > 0.0f) {
            _measurementNoise = measurementNoise;
        }
    }

private:
    float _processNoise;
    float _measurementNoise;
    float _estimateError;
    float _estimate;
    bool _initialized;
};

#endif // KALMAN_FILTER_1D_H
