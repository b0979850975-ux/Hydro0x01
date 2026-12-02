import { z } from 'zod'

const envSchema = z.object({
  MQTT_BROKER: z.string(),
  MQTT_PORT: z.string().optional(),
  MQTT_USER: z.string().optional(),
  MQTT_PASSWORD: z.string().optional(),
  MQTT_BASE_TOPIC: z.string().default('HydroponicOne'),
  INFLUX_URL: z.string(),
  INFLUX_TOKEN: z.string(),
  INFLUX_ORG: z.string(),
  INFLUX_BUCKET: z.string(),
  DATABASE_URL: z.string(),
  PORT: z.string().default('3000'),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
  JWT_SECRET: z.string().refine(
    (secret) => secret.trim().length >= 32 && ![
      'openhydro_super_secret_jwt_key_develop_only',
      'HydroponicOne_super_secret_jwt_key_development_only',
      'change_me_in_production_run_openssl_rand_base64_32',
    ].includes(secret.trim()),
    { message: 'JWT_SECRET must be a unique random secret of at least 32 characters; generate one with openssl rand -base64 32' },
  ),
  DISEASE_MODEL_PATH: z.string().default('models/best_ncnn_model'),
  DISEASE_IMAGE_PATH: z.string().default('backend/data/leaf-disease/latest.jpg'),
  DISEASE_PYTHON: z.string().default('python3'),
  DISEASE_CAMERA_INDEX: z.coerce.number().int().nonnegative().default(0),
  DISEASE_ALERT_THRESHOLD: z.coerce.number().min(0).max(1).default(0.7),
  DISEASE_ABNORMAL_CLASSES: z.string().default('yellowing,chlorosis'),
  DISEASE_DETECTION_API_KEY: z.string().default(''),
})

export type Env = ReturnType<typeof validateEnv>;

export function validateEnv() {
  const parsed = envSchema.safeParse(process.env)
  if (!parsed.success) {
    console.error('Invalid environment variables', parsed.error.format())
    process.exit(1)
  }
  const env = parsed.data
  return {
    MQTT_BROKER: env.MQTT_BROKER,
    MQTT_PORT: parseInt(env.MQTT_PORT || '8883', 10),
    MQTT_USER: env.MQTT_USER,
    MQTT_PASSWORD: env.MQTT_PASSWORD,
    MQTT_BASE_TOPIC: env.MQTT_BASE_TOPIC,
    INFLUX_URL: env.INFLUX_URL,
    INFLUX_TOKEN: env.INFLUX_TOKEN,
    INFLUX_ORG: env.INFLUX_ORG,
    INFLUX_BUCKET: env.INFLUX_BUCKET,
    DATABASE_URL: env.DATABASE_URL,
    PORT: parseInt(env.PORT, 10),
    FRONTEND_ORIGIN: env.FRONTEND_ORIGIN,
    JWT_SECRET: env.JWT_SECRET,
    DISEASE_MODEL_PATH: env.DISEASE_MODEL_PATH,
    DISEASE_IMAGE_PATH: env.DISEASE_IMAGE_PATH,
    DISEASE_PYTHON: env.DISEASE_PYTHON,
    DISEASE_CAMERA_INDEX: env.DISEASE_CAMERA_INDEX,
    DISEASE_ALERT_THRESHOLD: env.DISEASE_ALERT_THRESHOLD,
    DISEASE_ABNORMAL_CLASSES: env.DISEASE_ABNORMAL_CLASSES,
    DISEASE_DETECTION_API_KEY: env.DISEASE_DETECTION_API_KEY,
  }
}
