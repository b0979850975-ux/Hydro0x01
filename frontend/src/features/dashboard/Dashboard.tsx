import { useMemo, useEffect, useState } from 'react';
import { useTelemetryStore } from '../../store/useTelemetryStore';
import { SensorCard } from '../../components/SensorCard';
import { fetchLatestDiseaseResult, runDiseaseDetection, type DiseaseDetectionResult } from '../../services/api';
import { useAuthStore } from '../../store/useAuthStore';
import {
  Thermometer, Wind, Droplets, Battery, Gauge, FlaskConical, Camera, AlertTriangle, Loader2,
} from 'lucide-react';
import { toast } from 'sonner';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3000';

const getStatus = (val: number | undefined, min: number, max: number, critMin: number, critMax: number) => {
  if (val === undefined || isNaN(val)) return 'unknown' as const;
  if (val <= critMin || val >= critMax) return 'critical' as const;
  if (val <= min || val >= max) return 'warning' as const;
  return 'normal' as const;
};

export default function DashboardPage() {
  const { latestData, history } = useTelemetryStore();
  const token = useAuthStore(state => state.token);
  const [diseaseResult, setDiseaseResult] = useState<DiseaseDetectionResult | null>(null);
  const [annotatedImageUrl, setAnnotatedImageUrl] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);

  const g = (k1: string, k2: string) => latestData?.[k1] ?? latestData?.[k2];
  const waterTemp = g('water_temperature', 'water_temp');
  const airTemp = g('air_temperature', 'air_temp');
  const humidity = g('air_humidity', 'humidity');
  const waterLevel = g('water_level', 'water_level_percent');
  const battery = g('power_battery', 'battery_voltage');
  const pressure = g('air_pressure', 'pressure');
  const waterEC = g('water_ec', 'ec');
  const waterPH = g('water_ph', 'ph');

  useEffect(() => {
    let mounted = true;
    const loadLatest = async () => {
      try {
        const result = await fetchLatestDiseaseResult();
        if (mounted) setDiseaseResult(result);
      } catch {
        // A 404 simply means no camera inference has run yet.
      }
    };
    void loadLatest();
    const interval = window.setInterval(() => void loadLatest(), 60_000);
    return () => { mounted = false; window.clearInterval(interval); };
  }, []);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    const loadAnnotatedImage = async () => {
      if (!diseaseResult || !token) {
        setAnnotatedImageUrl(null);
        return;
      }

      try {
        const imageEndpoint = diseaseResult.imageUrl.startsWith('http')
          ? diseaseResult.imageUrl
          : `${API_BASE}${diseaseResult.imageUrl}`;
        const response = await fetch(`${imageEndpoint}?t=${encodeURIComponent(diseaseResult.capturedAt)}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        if (!response.ok) throw new Error(`Image request failed (${response.status})`);
        const blob = await response.blob();
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setAnnotatedImageUrl(objectUrl);
      } catch (error) {
        if (active) {
          setAnnotatedImageUrl(null);
          console.error('Failed to load annotated leaf-disease image:', error);
        }
      }
    };

    void loadAnnotatedImage();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [diseaseResult, token]);

  const trends = useMemo(() => ({
    waterTemp: history.map(h => h.water_temperature ?? h.water_temp).filter(v => v !== undefined),
    airTemp: history.map(h => h.air_temperature ?? h.air_temp).filter(v => v !== undefined),
    humidity: history.map(h => h.air_humidity ?? h.humidity).filter(v => v !== undefined),
    waterLevel: history.map(h => h.water_level ?? h.water_level_percent).filter(v => v !== undefined),
    battery: history.map(h => h.power_battery ?? h.battery_voltage).filter(v => v !== undefined),
    pressure: history.map(h => h.air_pressure ?? h.pressure).filter(v => v !== undefined),
    waterEC: history.map(h => h.water_ec ?? h.ec).filter(v => v !== undefined),
    waterPH: history.map(h => h.water_ph ?? h.ph).filter(v => v !== undefined),
  }), [history]);

  const captureAndDetect = async () => {
    setCapturing(true);
    try {
      setDiseaseResult(await runDiseaseDetection());
      toast.success('Leaf image captured and analyzed');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Leaf detection failed');
    } finally {
      setCapturing(false);
    }
  };

  const topDetection = diseaseResult?.detections[0];

  return (
    <div>
      <div style={{ marginBottom: 32 }}>
        <h1 style={{ fontSize: 28, marginBottom: 4 }}>System Overview</h1>
        <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>Real-time telemetry from your hydroponic system</p>
      </div>

      <section className="card disease-card" aria-labelledby="disease-title">
        <div className="disease-heading">
          <div>
            <h2 id="disease-title">Leaf Disease Detection</h2>
            <p>Raspberry Pi camera · Ultralytics YOLO NCNN</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={captureAndDetect} disabled={capturing}>
            {capturing ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
            {capturing ? 'Analyzing…' : 'Capture & detect now'}
          </button>
        </div>
        {diseaseResult?.abnormal && (
          <div className="disease-alert" role="alert">
            <AlertTriangle size={20} />
            <span>Yellowing anomaly detected — please inspect the plant.</span>
          </div>
        )}
        <div className="disease-content">
          <div>
            <h3>{topDetection?.className ?? 'No detections'}</h3>
            {topDetection && <p>Confidence: {(topDetection.confidence * 100).toFixed(1)}%</p>}
            <p>Captured: {diseaseResult ? new Date(diseaseResult.capturedAt).toLocaleString() : 'No image captured yet'}</p>
            <p>Alert threshold: {diseaseResult ? `${Math.round(diseaseResult.alertThreshold * 100)}%` : '70%'}</p>
            {diseaseResult && <p>{diseaseResult.detections.length} detection(s)</p>}
          </div>
          {annotatedImageUrl && <img className="disease-preview" src={annotatedImageUrl} alt="Latest camera capture with model detections annotated" />}
        </div>
      </section>

      <div className="sensor-grid">
        <SensorCard name="Water Temp" value={waterTemp} unit="°C" icon={Thermometer} trend={trends.waterTemp} status={getStatus(waterTemp, 18, 25, 15, 28)} className="animate-fade-in stagger-1" />
        <SensorCard name="Air Temp" value={airTemp} unit="°C" icon={Thermometer} trend={trends.airTemp} status={getStatus(airTemp, 20, 30, 15, 35)} className="animate-fade-in stagger-2" />
        <SensorCard name="Humidity" value={humidity} unit="%" icon={Wind} trend={trends.humidity} status={getStatus(humidity, 40, 70, 30, 80)} className="animate-fade-in stagger-3" />
        <SensorCard name="Water Level" value={waterLevel} unit="%" icon={Droplets} trend={trends.waterLevel} status={getStatus(waterLevel, 30, 95, 15, 100)} className="animate-fade-in stagger-4" />
        <SensorCard name="Water EC" value={waterEC} unit="mS/cm" icon={FlaskConical} trend={trends.waterEC} status={getStatus(waterEC, 1.2, 2.5, 0.5, 3.5)} className="animate-fade-in stagger-5" />
        <SensorCard name="Water pH" value={waterPH} unit="pH" icon={FlaskConical} trend={trends.waterPH} status={getStatus(waterPH, 5.5, 6.5, 4.0, 8.0)} className="animate-fade-in stagger-6" />
        <SensorCard name="Battery" value={battery} unit="V" icon={Battery} trend={trends.battery} status={getStatus(battery, 11.5, 14.5, 11.0, 15.0)} className="animate-fade-in stagger-7" />
        <SensorCard name="Pressure" value={pressure} unit="hPa" icon={Gauge} trend={trends.pressure} status={getStatus(pressure, 950, 1050, 900, 1100)} className="animate-fade-in stagger-8" />
      </div>

      <style>{`
        .sensor-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; }
        .disease-card { margin-bottom: 20px; padding: 22px; }
        .disease-heading, .disease-content { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px; }
        .disease-heading h2 { margin: 0 0 4px; font-size: 19px; }
        .disease-heading p, .disease-content p { margin: 6px 0; color: var(--text-muted); font-size: 13px; }
        .disease-content { margin-top: 20px; align-items: center; }
        .disease-content h3 { margin: 0 0 8px; font-size: 17px; }
        .disease-preview { width: min(100%, 520px); max-height: 360px; object-fit: contain; border-radius: var(--radius-md); border: 1px solid var(--border-default); background: var(--bg-surface); }
        .disease-alert { display: flex; align-items: center; gap: 10px; margin-top: 16px; padding: 12px 14px; border: 1px solid var(--danger, #ef4444); border-radius: var(--radius-md); color: var(--danger, #ef4444); font-weight: 700; }
        @media (max-width: 1200px) { .sensor-grid { grid-template-columns: repeat(3, 1fr); } }
        @media (max-width: 900px) { .sensor-grid { grid-template-columns: repeat(2, 1fr); } }
        @media (max-width: 600px) { .sensor-grid { grid-template-columns: 1fr; } .disease-heading, .disease-content { flex-direction: column; } .disease-preview { width: 100%; } }
      `}</style>
    </div>
  );
}
