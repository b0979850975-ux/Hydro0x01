# Hydro0x01 樹莓派＋ESP32 新手操作手冊

本手冊說明如何在**同一個家用區域網路**中，使用 Raspberry Pi 執行 Hydro0x01 後端、資料庫、MQTT Broker 和網頁，再讓 ESP32 透過 Wi-Fi/MQTT 傳送感測資料。

> **適用情境：**內網測試／家庭原型。本文的匿名 MQTT 設定和預設服務連接埠不適合直接暴露到網際網路。不要在路由器設定 port forwarding；正式或遠端部署前，請設定 MQTT 帳號、TLS、防火牆及安全的服務密碼。
>
> **先知道這件事：**目前專案的 Docker／前端／後端 MQTT 預設設定有幾項不一致。若照預設值啟動，可能出現網頁能開、ESP32 或即時資料卻連不上的情形。請依本手冊先完成「部署前必要設定」。

## 1. 需要準備的東西

- Raspberry Pi 4 或 5，建議使用 64-bit Raspberry Pi OS，並接上網路。
- ESP32 開發板及可傳輸資料的 USB 線。
- 一台電腦，用來 SSH 操作樹莓派、編輯 ESP32 韌體。
- 感測器及接線。請先依 [硬體接線指南](02_HARDWARE_SETUP.md) 確認 GPIO、供電和電壓。
- 樹莓派和 ESP32 必須連到同一個家用網路。ESP32 通常需要 2.4 GHz Wi-Fi。

以下命令在樹莓派終端機執行。範例中的 `<PI_IP>` 要換成樹莓派實際的 IP，例如 `192.168.1.50`；輸入命令時不要包含角括號。

## 2. 找出樹莓派 IP

在樹莓派或 SSH 終端機執行：

```bash
hostname -I
```

記下第一個區域網路 IP。建議在家用路由器為樹莓派設定 DHCP 固定租約，避免 IP 改變後 ESP32 和瀏覽器找不到它。

## 3. 安裝 Docker 並取得專案

```bash
sudo apt update
sudo apt install -y git docker.io docker-compose-plugin
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
```

登出 SSH 並重新登入後，確認 Docker：

```bash
docker --version
docker compose version
```

若系統找不到 `docker-compose-plugin` 或 `docker compose`，請依目前 Raspberry Pi OS 版本安裝 Docker Compose plugin，再繼續。

下載專案：

```bash
git clone https://github.com/b0979850975-ux/Hydro0x01.git
cd Hydro0x01
```

## 4. 部署前必要設定

### 4.1 設定內網測試用 Mosquitto

專案中的 `docker/mosquitto.conf` 預設為空。編輯它：

```bash
nano docker/mosquitto.conf
```

貼上以下內容：

```conf
listener 1883 0.0.0.0
allow_anonymous true
```

儲存：按 `Ctrl+O`、Enter，再按 `Ctrl+X`。

此設定允許內網匿名連線，**只用於可信任的隔離測試網路**；不要將 port 1883 開放到公網。正式環境應設定帳號密碼與 TLS。

### 4.2 讓後端用一般 MQTT 連本機測試 Broker

目前 `backend/src/services/mqtt.service.ts` 使用 `mqtts://`，而 Docker Compose 的 Mosquitto 使用一般 MQTT `1883` port。兩者不相容。若採用本手冊的內網測試 broker，需要編輯：

```bash
nano backend/src/services/mqtt.service.ts
```

找到：

```ts
const url = `mqtts://${env.MQTT_BROKER}:${env.MQTT_PORT}`
```

**只在本手冊的內網測試設定中**改為：

```ts
const url = `mqtt://${env.MQTT_BROKER}:${env.MQTT_PORT}`
```

正式部署請改用正確的 TLS 憑證驗證設定，而不是長期使用明文 MQTT。

### 4.3 設定前端連線到樹莓派

前端 API 網址必須是瀏覽器可連到的樹莓派 IP；不能用 `localhost`，因為在手機或電腦瀏覽時，`localhost` 指的是該手機或電腦本身。

編輯 `docker/docker-compose.yml`，在 `frontend` 的 `build.args` 中，將 API URL 設成樹莓派 IP，並加入 Socket.IO URL。例如樹莓派 IP 是 `192.168.1.50`：

```yaml
  frontend:
    build:
      context: ../frontend
      dockerfile: Dockerfile
      args:
        VITE_API_URL: http://192.168.1.50:3000
        VITE_SOCKET_URL: http://192.168.1.50:3000
```

也要讓 Vite 在建置時收到 `VITE_SOCKET_URL`。編輯 `frontend/Dockerfile`，在 `ARG VITE_API_URL` / `ENV VITE_API_URL=$VITE_API_URL` 旁加入：

```dockerfile
ARG VITE_SOCKET_URL
ENV VITE_SOCKET_URL=$VITE_SOCKET_URL
```

`VITE_API_URL` 和 `VITE_SOCKET_URL` 都會被編入前端公開檔案，**不可放秘密、密碼或 token**。改完後必須重新 build 前端映像，單純重啟容器不會更新網址。

### 4.4 設定 JWT 密鑰

從專案根目錄執行：

```bash
mkdir -p docker
openssl rand -base64 32
```

複製輸出的隨機字串，建立 Compose 使用的環境檔：

```bash
nano docker/.env
```

填入以下一行，並將值替換成剛才產生的字串：

```dotenv
JWT_SECRET=請貼上剛才產生的隨機字串
```

儲存並離開。不要把此檔案或密鑰提交到 Git，也不要在截圖中公開。重啟時保留同一個密鑰；更換密鑰會讓現有登入 token 失效。

> 專案 Compose 檔目前還包含開發用的 PostgreSQL、InfluxDB 預設帳密／token。請只在可信任的內網測試使用；正式部署前應改成獨一無二的密碼和 token，並限制資料庫 port 的網路存取。

## 5. 建置並啟動樹莓派服務

在專案根目錄執行：

```bash
docker compose -f docker/docker-compose.yml up -d --build
```

查看服務狀態：

```bash
docker compose -f docker/docker-compose.yml ps
```

查看最近的啟動訊息：

```bash
docker compose -f docker/docker-compose.yml logs --tail=100
```

追蹤後端即時日誌：

```bash
docker compose -f docker/docker-compose.yml logs -f backend
```

按 `Ctrl+C` 只會離開日誌畫面，不會停止容器。

健康檢查：

```bash
curl http://127.0.0.1:3000/health
```

從同一個 Wi-Fi 上的電腦或手機開啟：

```text
http://<PI_IP>/
```

例如 `http://192.168.1.50/`。依網頁提示建立管理員帳號，使用不容易猜到的密碼。

## 6. 設定 ESP32 韌體

### 6.1 安裝開發工具

在電腦安裝 Visual Studio Code，並安裝 **PlatformIO IDE** 擴充套件。用 VS Code 開啟專案的 `firmware` 資料夾。

### 6.2 建立本機設定檔

將範本複製成個人設定檔：

```bash
cd firmware
cp include/config.example.h include/config.h
```

在 VS Code 開啟 `firmware/include/config.h`，設定 Wi-Fi、Broker 和 topic：

```cpp
#define SYSTEM_NAME "HydroNode_01"

#define MQTT_USE_TLS false
#define MQTT_BROKER "<PI_IP>"
#define MQTT_PORT_PLAIN 1883
#define MQTT_BASE_TOPIC "HydroponicOne"

#define WIFI_SSID "你的Wi-Fi名稱"
#define WIFI_PASSWORD "你的Wi-Fi密碼"
```

例如樹莓派 IP 為 `192.168.1.50`：

```cpp
#define MQTT_BROKER "192.168.1.50"
```

請確認：

- `MQTT_USE_TLS` 在本手冊的內網測試中為 `false`。
- `MQTT_BASE_TOPIC` 必須與後端一致；此專案 Docker Compose 預設為 `HydroponicOne`。
- 每片 ESP32 的 `SYSTEM_NAME` 必須唯一，例如 `HydroNode_01`、`HydroNode_02`。
- Wi-Fi 名稱、密碼大小寫必須完全正確。ESP32 通常要使用 2.4 GHz 網路。
- `config.h` 含 Wi-Fi 密碼，不要上傳或分享。此設定檔已設計為本機設定，不應提交。

### 6.3 確認硬體環境並燒錄

`firmware/platformio.ini` 預設環境是 `dht_bmp`（DHT 加 BMP280）。如硬體不同，先確認設定中的環境與感測器相符。接上 ESP32 的 USB 資料線，在 PlatformIO Terminal 執行：

```bash
pio run -e dht_bmp -t upload
```

若使用 PlatformIO 的 VS Code 介面，也可以選擇 Build 再選 Upload。若上傳失敗，確認 USB 線可傳資料、已選對序列埠，必要時按住 ESP32 的 BOOT 鍵直到開始上傳。

開啟序列埠監視器：

```bash
pio device monitor -b 115200
```

出現 Wi-Fi 和 MQTT 連線狀態後，再到 dashboard 查看設備和感測資料。

## 7. 連線驗收清單

按順序確認，不要一次同時除錯所有設備：

1. **樹莓派服務啟動：** `docker compose ... ps` 中服務為 `Up`。
2. **後端健康：** `curl http://127.0.0.1:3000/health` 有回應。
3. **瀏覽器可開：** `http://<PI_IP>/` 能顯示登入或初始設定頁。
4. **ESP32 Wi-Fi：**序列埠顯示已連線，IP 位址不是空值。
5. **ESP32 MQTT：**序列埠顯示 MQTT connected。
6. **後端收到訊息：**後端日誌有 MQTT broker 連線／訂閱訊息，且 ESP32 傳送的 topic 以 `HydroponicOne/HydroNode_01/` 開頭。
7. **網頁資料：**dashboard 顯示設備或感測器資料。即時 Socket.IO 有問題時，檢查瀏覽器開發者工具 Console 以及 Network 中的 `/socket.io` 連線。

## 8. 常見連線問題

| 現象 | 檢查方式 |
|---|---|
| `http://<PI_IP>/` 打不開 | 確認手機／電腦與 Pi 在同一網路；執行 `docker compose -f docker/docker-compose.yml ps`；查看 `frontend` 日誌及 Pi 防火牆。 |
| 網頁能開，API 登入或讀取失敗 | 確認 `VITE_API_URL` 是 `http://<PI_IP>:3000`，不是 `localhost`；修改後重新 build。查看 backend 日誌。 |
| 網頁能開，但即時資料不更新 | 確認 `VITE_SOCKET_URL` 已加入 Compose build args，且 Dockerfile 有 `ARG`/`ENV`；重新 build。檢查瀏覽器 Console 和 `/socket.io`。 |
| ESP32 無法連 Wi-Fi | 核對 SSID、密碼、2.4 GHz Wi-Fi 及訊號強度；確認 `config.h` 的設定已燒進板子。 |
| ESP32 有 Wi-Fi，MQTT 連線拒絕 | 核對 `MQTT_BROKER` 是 Pi 的 IP，port 是 `1883`，`MQTT_USE_TLS` 是 `false`，Mosquitto 設定已儲存並重啟。 |
| 後端 MQTT 出現 TLS handshake／`wrong version number` | 本機測試 broker 是明文 1883；確認 `mqtt.service.ts` 使用 `mqtt://` 而不是 `mqtts://`，再重建 backend。 |
| 後端無法啟動，提到 `JWT_SECRET` | 確認 `docker/.env` 存在，格式為 `JWT_SECRET=...`，值至少 32 字元，沒有留空；再看 `docker compose ... logs backend`。 |
| ESP32 已連 MQTT，但網頁沒有設備資料 | 確認兩邊 `MQTT_BASE_TOPIC` 完全相同，設備 ID 唯一；在後端日誌搜尋設備名稱和 MQTT 訊息。 |
| 重新啟動後登入失效 | 確認 `docker/.env` 的 `JWT_SECRET` 沒有被重新產生。 |

## 9. 停止、啟動與更新

停止並移除容器（**保留資料卷**）：

```bash
docker compose -f docker/docker-compose.yml down
```

重新啟動：

```bash
docker compose -f docker/docker-compose.yml up -d
```

修改 Dockerfile、前端 build args 或程式碼後重新建置：

```bash
docker compose -f docker/docker-compose.yml up -d --build
```

> 不要隨意執行 `docker compose down -v`；`-v` 會移除資料卷，可能刪除 PostgreSQL 和 InfluxDB 資料。

## 10. 安全與硬體注意事項

- 本手冊的匿名 MQTT 和明文 MQTT 僅限可信任內網測試，不要開放到網際網路。
- 不要在路由器設定 1883、3000、5432 或 8086 的公網轉發。
- 更換 Compose 中開發用資料庫密碼和 InfluxDB token，並保護 `docker/.env`。
- MQTT、API、登入密碼及 JWT 密鑰不要貼到公開 issue、截圖或聊天中。
- 在沒有檢查繼電器和泵浦安全狀態前，不要啟用自動加藥或自動泵浦。先不接泵浦負載測試繼電器，再逐一測試。
- ESP32 GPIO 為 3.3V 邏輯；5V 感測器輸出不能直接接入 ESP32 GPIO。請依硬體指南使用分壓或電平轉換。
- 水和市電有觸電風險。電子設備需遠離水面，泵浦電源使用適當保險絲、繼電器和防水接線；不確定時請找合格人員協助。
- 疾病辨識模型／攝影機是額外功能，不是 ESP32 MQTT 基本連線的必要條件。先完成基本遙測，再依 `models/README.md` 和樹莓派部署文件設定。

## 相關文件

- [系統總覽](01_SYSTEM_OVERVIEW.md)
- [硬體接線指南](02_HARDWARE_SETUP.md)
- [韌體指南](03_FIRMWARE_GUIDE.md)
- [故障排除](06_TROUBLESHOOTING.md)
- [MQTT 指南](MQTT_GUIDE.md)
- [專案 README](../README.md)
