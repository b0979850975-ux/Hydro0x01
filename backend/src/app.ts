import Fastify from "fastify";
import cors from "@fastify/cors";
import fastifyJwt from "@fastify/jwt";
import {
  serializerCompiler,
  validatorCompiler,
  ZodTypeProvider,
} from "fastify-type-provider-zod";
import { socketPlugin } from "./plugins/socket.plugin.js";
import { prismaPlugin } from "./plugins/prisma.plugin.js";
import { influxPlugin } from "./plugins/influx.plugin.js";
import { telemetryRoutes } from "./modules/telemetry/telemetry.route.js";
import { systemRoutes } from "./modules/system/system.route.js";
import { configRoutes } from "./modules/config/config.route.js";
import { sensorsRoutes } from "./modules/sensors/sensors.route.js";
import { diseaseDetectionRoutes } from "./modules/disease-detection/disease-detection.route.js";
import { authRoutes } from "./modules/auth/auth.route.js";
import { initMqtt } from "./services/mqtt.service.js";
import { closeDiseaseInference, startDiseaseInference } from "./services/leaf-disease.service.js";
import { setIoInstance } from "./sockets/socket.js";
import { authGuard } from "./hooks/auth.guard.js";
import { validateEnv } from "./config/env.js";

const env = validateEnv();

export const buildApp = async () => {
  const app = Fastify({
    logger: {
      transport: {
        target: "pino-pretty",
        options: {
          translateTime: "HH:MM:ss Z",
          ignore: "pid,hostname",
        },
      },
    },
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(cors, {
    origin: "*",
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
  });

  await app.register(fastifyJwt, { secret: env.JWT_SECRET });
  await app.register(socketPlugin);
  await app.register(prismaPlugin);
  await app.register(influxPlugin);

  await initMqtt();
  app.addHook("onReady", async () => {
    setIoInstance(app.io);
  });

  await authGuard(app);
  await app.register(authRoutes);
  await app.register(telemetryRoutes);
  await app.register(systemRoutes);
  await app.register(configRoutes);
  await app.register(sensorsRoutes);
  await app.register(diseaseDetectionRoutes);

  // Load the model at startup when installed. Keep the rest of the API usable
  // when model files/dependencies are absent; inference endpoints then return 503.
  await startDiseaseInference();
  app.addHook('onClose', async () => closeDiseaseInference());

  app.get("/health", async () => ({ status: "ok", timestamp: new Date().toISOString() }));
  return app;
};
