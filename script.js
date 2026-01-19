// ==== 設定 ====
const RANGES = [
    { id: 'S', max: 50.0, class: 'status-s', voice: 'Sサイズ' },
    { id: 'M', max: 70.0, class: 'status-m', voice: 'Mサイズ' },
    { id: 'L', max: 999.0, class: 'status-l', voice: 'Lサイズ' }
];

// Bluefy/iOSで確実に認識させるため、長形式のUUIDを使用
const RENPHO_SVC_UUID = "0000fff0-0000-1000-8000-00805f9b34fb";
const STANDARD_SVC_UUID = "0000181d-0000-1000-8000-00805f9b34fb";

const connectBtn = document.getElementById('connectBtn');
const weightDisplay = document.getElementById('weightDisplay');
const rankDisplay = document.getElementById('rankDisplay');
const app = document.getElementById('app');
const rawValSpan = document.getElementById('rawVal');
const statusLog = document.getElementById('statusLog');
const calcModeSelect = document.getElementById('calcMode');

let bluetoothDevice;
let lastWeight = 0;
let stableCount = 0;

function log(msg) {
    const time = new Date().toLocaleTimeString();
    statusLog.innerText = `[${time}] ${msg}\n` + statusLog.innerText;
    console.log(msg);
}

// ページ読み込み時
window.onload = function() {
    if (!navigator.bluetooth) {
        log("⚠️Bluetooth機能が無効です。Bluefyの設定を確認してください。");
    }
};

connectBtn.addEventListener('click', async () => {
    try {
        log("検索開始: フィルターなし...");
        
        // iOS音声有効化
        window.speechSynthesis.speak(new SpeechSynthesisUtterance("検索"));

        // 【最重要修正】
        // フィルターを一切使わず、「すべてのデバイス」を表示させる設定
        // これでリストに表示されない場合は、スマホか体重計の問題に絞り込める
        const options = {
            acceptAllDevices: true,
            optionalServices: [
                RENPHO_SVC_UUID,      // Renpho
                STANDARD_SVC_UUID,    // 標準規格
                0xFFF0, 0x181D        // 短縮形も念のため
            ]
        };

        // デバイス選択画面を開く
        bluetoothDevice = await navigator.bluetooth.requestDevice(options);

        log(`選択: "${bluetoothDevice.name}"`);
        log("サーバーへ接続中...");
        
        const server = await bluetoothDevice.gatt.connect();
        log("接続成功。サービス探索...");

        const services = await server.getPrimaryServices();
        log(`${services.length}個のサービスを発見`);

        let targetChar = null;

        // サービスの中身を総当たりで確認
        for (const service of services) {
            log(`確認中: ${service.uuid.substring(0,8)}...`);
            try {
                const chars = await service.getCharacteristics();
                for (const char of chars) {
                    if (char.properties.notify || char.properties.indicate) {
                        log(`★当たり: ${char.uuid}`);
                        targetChar = char;
                        
                        // FFF1 (Renphoデータ) なら即決
                        if (char.uuid.includes("fff1")) break;
                    }
                }
            } catch(e) {
                // セキュリティ制限で読めないサービスは無視
            }
            if (targetChar && targetChar.uuid.includes("fff1")) break;
        }

        if (!targetChar) {
            throw new Error("データ送信機能が見つかりませんでした");
        }

        log("受信開始...");
        await targetChar.startNotifications();
        targetChar.addEventListener('characteristicvaluechanged', handleData);
        
        connectBtn.textContent = "接続中";
        connectBtn.style.backgroundColor = "#34C759";

    } catch (error) {
        log(`✕エラー: ${error.message}`);
        alert(`接続失敗:\n${error.message}`);
    }
});

function handleData(event) {
    const value = event.target.value;
    const data = new Uint8Array(value.buffer);
    
    // データ解析 (Renpho / 標準)
    let rawVal = 0;
    
    // 一般的なデータ構造: [Header, Flag, WeightHigh, WeightLow, ...]
    if (data.length >= 4) {
        rawVal = (data[2] << 8) + data[3];
    } else if (data.length >= 2) {
        rawVal = (data[0] << 8) + data[1];
    }

    rawValSpan.innerText = rawVal;

    // 計算
    const mode = calcModeSelect.value;
    let weight = rawVal / (mode === 'div20' ? 20 : 100);

    updateUI(weight);
}

function updateUI(weight) {
    // 異常値カット
    if (weight > 300 || weight <= 0.1) return;

    weightDisplay.innerText = weight.toFixed(2);

    // 安定判定
    if (Math.abs(lastWeight - weight) < 0.05) {
        stableCount++;
    } else {
        stableCount = 0;
        resetRank();
    }
    lastWeight = weight;

    if (stableCount > 8) { 
        determineRank(weight);
    }
}

function determineRank(weight) {
    const lastSpoken = parseFloat(app.getAttribute('data-last-spoken') || 0);
    if (Math.abs(lastSpoken - weight) < 0.1) return;

    let currentRank = null;
    for (const range of RANGES) {
        if (weight < range.max) {
            currentRank = range;
            break;
        }
    }

    if (currentRank) {
        app.className = currentRank.class;
        rankDisplay.innerText = currentRank.id;

        const intPart = Math.floor(weight);
        const decPart = Math.round((weight % 1) * 10);
        let text = `${currentRank.voice}、${intPart}キロ`;
        if (decPart > 0) text += `${decPart}`;
        
        speak(text);
        app.setAttribute('data-last-spoken', weight.toFixed(2));
    }
}

function resetRank() {
    if(app.className !== 'status-waiting') {
        app.className = 'status-waiting';
        rankDisplay.innerText = '--';
    }
}

function speak(text) {
    if (window.speechSynthesis.speaking) return;
    const uttr = new SpeechSynthesisUtterance(text);
    uttr.lang = "ja-JP";
    window.speechSynthesis.speak(uttr);
}