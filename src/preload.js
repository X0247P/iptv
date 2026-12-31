'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const CALLS = [
  'session:get', 'session:login', 'session:logout', 'session:refresh',
  'library:get', 'info:movie', 'info:series', 'epg:get',
  'user:get', 'user:favorite', 'user:forget',
  'settings:get', 'settings:set', 'network:get',
  'player:play', 'player:stop', 'player:mode', 'player:rect', 'player:command', 'player:snapshot',
];
const EVENTS = ['player:update', 'player:zap', 'player:finished', 'player:activity'];

contextBridge.exposeInMainWorld('tv', {
  call: async (channel, ...args) => {
    if (!CALLS.includes(channel)) throw new Error(`Unbekannter Aufruf: ${channel}`);
    const { value, error } = await ipcRenderer.invoke(channel, ...args);
    // Fehler kommen als Objekt, weil Electron eigene Felder an Error-Instanzen verwirft.
    if (error) return Promise.reject({ code: error.code, message: error.message });
    return value;
  },
  on: (channel, listener) => {
    if (!EVENTS.includes(channel)) throw new Error(`Unbekanntes Ereignis: ${channel}`);
    ipcRenderer.on(channel, (_event, data) => listener(data));
  },
});
