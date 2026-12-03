# Windows quick start (without Docker)

## What the launcher does

From the repository root, double-click `start-windows.bat`. It checks for Node.js/npm and `backend/.env`, installs the backend and frontend npm dependencies on the first run, starts both development servers, and opens the dashboard at <http://localhost:5173> when it is ready. Keep the launcher window open; press **Ctrl+C** or close that window to stop both servers and their child processes.

The launcher does **not** install or start the platform's data services. Those services must be installed and running natively on Windows (or reachable over the network); Docker is not used. You need PostgreSQL, InfluxDB 2.x, and a reachable MQTT broker. A public MQTT broker can be used for development, but use an appropriately secured broker for real devices.

## One-time setup

1. Install Node.js 20 or newer, including npm, and reopen your terminal after installation.
2. Install and start PostgreSQL and InfluxDB 2.x, and make an MQTT broker available. Create the PostgreSQL database and InfluxDB organization/bucket/token you intend to use.
3. Copy `backend/.env.example` to `backend/.env` and set values for `DATABASE_URL`, `INFLUX_URL`, `INFLUX_TOKEN`, `INFLUX_ORG`, `INFLUX_BUCKET`, `MQTT_BROKER`, and `MQTT_PORT` to match those services. Set `JWT_SECRET` to a unique random value of at least 32 characters; do not use a published example or commit this file. `PORT=3000` and `FRONTEND_ORIGIN=http://localhost:5173` are the development defaults.
4. If your PostgreSQL schema has not been initialized yet, open a terminal in `backend` and run:

   ```powershell
   npx prisma db push
   ```

5. Double-click `start-windows.bat` from File Explorer. On first run it runs `npm ci` in `backend` and `frontend`; allow a few minutes for installation. The dashboard will open automatically once Vite is responding.

The frontend's development proxy forwards `/api` and `/socket.io` to the backend at `127.0.0.1:3000`. If either port is already in use, stop the other application before launching HydroponicOne.

## Troubleshooting

- **Missing `backend/.env`:** Copy the example file as described above, fill in the required connection values, and retry.
- **Backend exits or the dashboard does not become ready:** Check the launcher output and confirm PostgreSQL, InfluxDB, and MQTT are reachable, database credentials and InfluxDB token/org/bucket are correct, Prisma schema is initialized, and ports 3000/5173 are free.
- **Node/npm not found:** Install Node.js 20+ and restart the launcher so the updated PATH is loaded.
- **Dependency installation fails:** Check network access and rerun the launcher. You can also run `npm ci` manually from the affected `backend` or `frontend` directory to see the full npm error.

This is a local development launcher using the repository's backend and Vite development scripts; it is not intended as a production deployment method.
