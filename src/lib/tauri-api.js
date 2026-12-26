import { invoke } from '@tauri-apps/api/core';

function bytesToBase64(bytes) {
  const u8 = new Uint8Array(bytes);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) {
    binary += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function toArrayBuffer(value) {
  if (value == null) return new ArrayBuffer(0);
  if (value instanceof ArrayBuffer) return value;
  if (ArrayBuffer.isView(value)) {
    return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
  }
  if (Array.isArray(value)) return new Uint8Array(value).buffer;
  return new ArrayBuffer(0);
}

function normalizeFile(file) {
  return {
    name: file.name || '未命名文件',
    size: file.size || 0,
    bytes: toArrayBuffer(file.bytes),
    ...(file.preset_error ? { presetError: file.preset_error } : {}),
  };
}

export const stickerAPI = {
  getInfo: () => invoke('app_info'),
  pickFiles: async () => {
    const res = await invoke('pick_files');
    return {
      canceled: !!res.canceled,
      files: (res.files || []).map(normalizeFile),
    };
  },
  readClipboard: async () => {
    const res = await invoke('read_clipboard');
    return {
      kind: res.kind || 'empty',
      files: (res.files || []).map(normalizeFile),
    };
  },
  fetchImage: async (url) => {
    const res = await invoke('fetch_image', { url });
    if (res.error) return { error: res.error };
    return {
      name: res.name || '网页图片',
      bytes: toArrayBuffer(res.bytes),
      fromUrl: url,
    };
  },
  copyStickers: async (files) => {
    const payload = (files || []).map((f) => ({
      name: f.name,
      bytes_b64: bytesToBase64(f.bytes),
      poster_b64: f.poster ? bytesToBase64(f.poster) : null,
      kind: f.kind || 'static',
    }));
    const res = await invoke('copy_stickers', { files: payload });
    if (res.error) return { error: res.error };
    return { count: res.count };
  },
  setAlwaysOnTop: async (pinned) => {
    const actual = await invoke('set_pinned', { pinned: !!pinned });
    return { pinned: !!actual };
  },
};
