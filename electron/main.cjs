// Electron 진입점: 내장 웹서버로 웹앱(dist)을 창에 띄우고, 치지직 채팅을 연결해 화면에 전달합니다.
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const { ChzzkClient } = require('chzzk');
const { startServer } = require('./server.cjs');

let win;
let chat = null;
const send = (channel, data) => win?.webContents.send(channel, data);

async function disconnectChat() {
  if (!chat) return;
  const old = chat;
  chat = null;
  old.removeAllListeners?.();
  if (old.connected) await old.disconnect().catch(() => {});
}

// 화면에서 "채널 연결"을 누르면 실행됩니다.
ipcMain.handle('chzzk:connect', async (_e, channelId) => {
  await disconnectChat();
  const c = new ChzzkClient().chat({ channelId, pollInterval: 30000 });
  chat = c;
  c.on('connect', () => send('chzzk:status', { status: 'connected', detail: `치지직 채널 연결됨 (${channelId})` }));
  c.on('reconnect', () => send('chzzk:status', { status: 'connected', detail: '치지직 재연결됨' }));
  c.on('disconnect', () => send('chzzk:status', { status: 'disconnected', detail: '치지직 연결이 끊어졌습니다.' }));
  c.on('chat', (m) =>
    send('chzzk:chat', { userId: m.profile?.userIdHash, nickname: m.profile?.nickname, message: m.message }),
  );
  try {
    await c.connect();
  } catch (err) {
    chat = null;
    throw new Error('방송 중인 채널인지, 채널 ID가 맞는지 확인해 주세요.');
  }
});
ipcMain.handle('chzzk:disconnect', disconnectChat);

function createWindow(url) {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    autoHideMenuBar: true,
    icon: path.join(__dirname, '../icon/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs') },
  });
  // 외부 링크는 기본 브라우저로 열기
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadURL(url);
}

// 프로그램은 하나만 실행 (같은 포트를 두 번 쓰지 않도록)
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => win?.focus());

app.whenReady().then(async () => {
  try {
    createWindow(await startServer());
  } catch {
    dialog.showErrorBox('실행 실패', '4747 포트를 이미 다른 프로그램이 사용 중입니다.');
    app.quit();
  }
});
app.on('window-all-closed', () => app.quit());
