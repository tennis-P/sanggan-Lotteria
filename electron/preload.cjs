// 화면(React)에서 window.chzzk 로 치지직 기능을 쓸 수 있게 연결해 줍니다.
const { contextBridge, ipcRenderer } = require('electron');

const listen = (channel) => (cb) => {
  const handler = (_e, data) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('chzzk', {
  connect: (channelId) => ipcRenderer.invoke('chzzk:connect', channelId),
  disconnect: () => ipcRenderer.invoke('chzzk:disconnect'),
  onChat: listen('chzzk:chat'),
  onStatus: listen('chzzk:status'),
});
