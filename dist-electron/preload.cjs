var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// electron/preload.ts
var preload_exports = {};
module.exports = __toCommonJS(preload_exports);
var import_electron = require("electron");
import_electron.contextBridge.exposeInMainWorld("nexmix", {
  isElectron: true,
  platform: process.platform,
  getVersion: () => import_electron.ipcRenderer.invoke("app:get-version"),
  windowControls: {
    minimize: () => import_electron.ipcRenderer.invoke("window:minimize"),
    toggleMaximize: () => import_electron.ipcRenderer.invoke("window:toggle-maximize"),
    close: () => import_electron.ipcRenderer.invoke("window:close"),
    isMaximized: () => import_electron.ipcRenderer.invoke("window:is-maximized"),
    onStateChange: (cb) => {
      const listener = (_event, info) => cb(info);
      import_electron.ipcRenderer.on("window:state", listener);
      return () => {
        import_electron.ipcRenderer.removeListener("window:state", listener);
      };
    },
    onVisibilityChange: (cb) => {
      const listener = (_event, info) => cb(info);
      import_electron.ipcRenderer.on("window:visibility", listener);
      return () => {
        import_electron.ipcRenderer.removeListener("window:visibility", listener);
      };
    }
  },
  audio: {
    getState: () => import_electron.ipcRenderer.invoke("audio:get-state"),
    setMasterVolume: (volume) => import_electron.ipcRenderer.invoke("audio:set-master-volume", volume),
    setMasterMute: (muted) => import_electron.ipcRenderer.invoke("audio:set-master-mute", muted),
    setDevice: (deviceId) => import_electron.ipcRenderer.invoke("audio:set-device", deviceId),
    refreshDevices: () => import_electron.ipcRenderer.invoke("audio:refresh-devices"),
    refreshSessions: () => import_electron.ipcRenderer.invoke("audio:refresh-sessions"),
    setAppVolume: (id, volume) => import_electron.ipcRenderer.invoke("audio:set-app-volume", id, volume),
    setAppMute: (id, muted) => import_electron.ipcRenderer.invoke("audio:set-app-mute", id, muted),
    setAppOutputDevice: (id, deviceId) => import_electron.ipcRenderer.invoke("audio:set-app-output-device", id, deviceId),
    clearAllAppOutputDevices: () => import_electron.ipcRenderer.invoke("audio:clear-all-app-output-devices"),
    setSoloBackup: (backup) => import_electron.ipcRenderer.invoke("audio:set-solo-backup", backup),
    restartBridge: () => import_electron.ipcRenderer.invoke("audio:restart-bridge"),
    onStatus: (cb) => {
      const listener = (_event, info) => cb(info);
      import_electron.ipcRenderer.on("audio:status", listener);
      return () => {
        import_electron.ipcRenderer.removeListener("audio:status", listener);
      };
    },
    onMaster: (cb) => {
      const listener = (_event, payload) => cb(payload);
      import_electron.ipcRenderer.on("audio:master", listener);
      return () => {
        import_electron.ipcRenderer.removeListener("audio:master", listener);
      };
    },
    onDevices: (cb) => {
      const listener = (_event, payload) => cb(payload);
      import_electron.ipcRenderer.on("audio:devices", listener);
      return () => {
        import_electron.ipcRenderer.removeListener("audio:devices", listener);
      };
    },
    onSessions: (cb) => {
      const listener = (_event, sessions) => cb(sessions);
      import_electron.ipcRenderer.on("audio:sessions", listener);
      return () => {
        import_electron.ipcRenderer.removeListener("audio:sessions", listener);
      };
    },
    onMeter: (cb) => {
      const listener = (_event, payload) => cb(payload);
      import_electron.ipcRenderer.on("audio:meter", listener);
      return () => {
        import_electron.ipcRenderer.removeListener("audio:meter", listener);
      };
    },
    onError: (cb) => {
      const listener = (_event, payload) => cb(payload);
      import_electron.ipcRenderer.on("audio:error", listener);
      return () => {
        import_electron.ipcRenderer.removeListener("audio:error", listener);
      };
    }
  },
  eq: {
    getStatus: () => import_electron.ipcRenderer.invoke("eq:get-status"),
    apply: (eqState) => import_electron.ipcRenderer.invoke("eq:apply", eqState)
  },
  visualizer: {
    start: () => import_electron.ipcRenderer.invoke("visualizer:start"),
    stop: () => import_electron.ipcRenderer.invoke("visualizer:stop"),
    isVisible: () => import_electron.ipcRenderer.invoke("visualizer:is-visible"),
    onData: (cb) => {
      const listener = (_event, payload) => cb(payload);
      import_electron.ipcRenderer.on("visualizer:data", listener);
      return () => {
        import_electron.ipcRenderer.removeListener("visualizer:data", listener);
      };
    },
    onStatus: (cb) => {
      const listener = (_event, payload) => cb(payload);
      import_electron.ipcRenderer.on("visualizer:status", listener);
      return () => {
        import_electron.ipcRenderer.removeListener("visualizer:status", listener);
      };
    }
  }
});
