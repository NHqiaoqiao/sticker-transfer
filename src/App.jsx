import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  ClipboardPaste,
  ImagePlus,
  ListRestart,
  LoaderCircle,
  Pin,
  Square,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import ProcessorWorker from './worker/processor.worker.js?worker&inline';
import { BrandMark } from './components/Brand.jsx';
import EmptyState from './components/EmptyState.jsx';
import StickerCard from './components/StickerCard.jsx';
import Inspector from './components/Inspector.jsx';
import CropModal from './components/CropModal.jsx';
import RenameModal from './components/RenameModal.jsx';
import ConfirmModal from './components/ConfirmModal.jsx';
import Toasts from './components/Toasts.jsx';
import {
  MAX_IMPORT_BYTES,
  MAX_LIBRARY_ITEMS,
  defaultNameForFile,
  makeUniqueName,
  pad2,
  sanitizeDisplayName,
} from './lib/format.js';
import { dataUriToEntry, decodeFallback, extractWebImageSources, looksLikeImageBytes } from './lib/webdrop.js';

let seq = 0;
function uid() {
  seq += 1;
  return `s${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function mimeForSource(source) {
  if (!source) return 'application/octet-stream';
  switch (source.format) {
    case 'PNG':
    case 'APNG':
      return 'image/png';
    case 'GIF':
      return 'image/gif';
    case 'JPEG':
      return 'image/jpeg';
    case 'WebP':
    case '动图 WebP':
      return 'image/webp';
    case 'BMP':
      return 'image/bmp';
    default:
      return 'application/octet-stream';
  }
}

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'static', label: '静态' },
  { key: 'animated', label: '动图' },
  { key: 'issue', label: '有提示' },
];

const PHASE_LABEL = {
  sniff: '正在识别格式',
  decode: '正在解析画面',
  optimize: '正在压缩成品',
};

export default function App() {
  const [items, setItems] = useState([]);
  const itemsRef = useRef([]);
  const [selectedId, setSelectedId] = useState(null);
  const selectedIdRef = useRef(null);
  const [checkedIds, setCheckedIds] = useState(() => new Set());
  const checkedIdsRef = useRef(new Set());
  const [filter, setFilter] = useState('all');
  const [modal, setModal] = useState(null);
  const modalRef = useRef(null);
  const [toasts, setToasts] = useState([]);
  const toastTimersRef = useRef(new Map());
  const toastSeqRef = useRef(0);
  const [dragActive, setDragActive] = useState(false);
  const dragDepthRef = useRef(0);
  const [pasteBusy, setPasteBusy] = useState(false);
  const pasteBusyRef = useRef(false);
  const pickBusyRef = useRef(false);
  const [cropBusy, setCropBusy] = useState(false);
  const [pinned, setPinned] = useState(false);
  const pinnedRef = useRef(false);
  const isWeb = window.stickerAPI?.platform === 'web';

  const blobsRef = useRef(new Map());
  const copyItemsRef = useRef(null);
  const workerRef = useRef(null);
  const pendingRef = useRef(new Map());

  useEffect(() => { selectedIdRef.current = selectedId; }, [selectedId]);

  const applyItems = useCallback((updater) => {
    const next = typeof updater === 'function' ? updater(itemsRef.current) : updater;
    if (next === itemsRef.current) return;
    itemsRef.current = next;
    setItems(next);
  }, []);

  const updateItem = useCallback((id, patch) => {
    const current = itemsRef.current.find((it) => it.id === id);
    if (!current) return null;
    const changes = typeof patch === 'function' ? patch(current) : patch;
    const updated = { ...current, ...changes };
    applyItems((list) => list.map((it) => (it.id === id ? updated : it)));
    return updated;
  }, [applyItems]);

  const dismissToast = useCallback((id) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((message, tone = 'info', duration = 3400) => {
    toastSeqRef.current += 1;
    const id = toastSeqRef.current;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    const timer = setTimeout(() => {
      toastTimersRef.current.delete(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, duration);
    toastTimersRef.current.set(id, timer);
  }, []);

  useEffect(() => () => {
    toastTimersRef.current.forEach((t) => clearTimeout(t));
    toastTimersRef.current.clear();
  }, []);

  const showModal = useCallback((next) => {
    modalRef.current = next;
    setModal(next);
  }, []);

  const callWorker = useCallback((message, transfer = []) => new Promise((resolve, reject) => {
    const worker = workerRef.current;
    if (!worker) {
      reject({ code: 'NO_WORKER', title: '处理失败', message: '图片处理引擎还没有准备好，请稍后再试。' });
      return;
    }
    pendingRef.current.set(message.id, { resolve, reject });
    worker.postMessage(message, transfer);
  }), []);

  useEffect(() => {
    const worker = new ProcessorWorker();
    workerRef.current = worker;
    worker.onmessage = (event) => {
      const msg = event.data || {};
      const id = msg.id;
      if (msg.type === 'progress') {
        updateItem(id, (cur) => ({
          progress: Math.max(cur.progress || 0.02, Math.min(1, msg.value)),
          progressLabel: PHASE_LABEL[msg.phase] || cur.progressLabel || '正在处理',
        }));
        return;
      }
      const pending = pendingRef.current.get(id);
      if (!pending) return;
      pendingRef.current.delete(id);
      if (msg.type === 'result') pending.resolve(msg);
      else if (msg.type === 'error') pending.reject(msg.error || { code: 'INTERNAL', title: '处理失败', message: '处理这张图片时出错了。' });
    };
    worker.onerror = (event) => {
      const error = { code: 'WORKER_CRASH', title: '处理引擎出错', message: '图片处理引擎意外中断，请重新导入这张图片。' };
      pendingRef.current.forEach((p) => p.reject(error));
      pendingRef.current.clear();
    };
    return () => {
      worker.terminate();
      workerRef.current = null;
      pendingRef.current.clear();
    };
  }, [updateItem]);

  const revokeEntry = useCallback((entry) => {
    if (!entry) return;
    ['previewUrl', 'posterUrl', 'originalUrl'].forEach((key) => {
      if (entry[key]) {
        try { URL.revokeObjectURL(entry[key]); } catch { /* noop */ }
      }
    });
  }, []);

  const applyResult = useCallback((id, msg, isReprocess) => {
    const exists = itemsRef.current.some((it) => it.id === id);
    if (!exists) return;
    const old = blobsRef.current.get(id) || {};
    revokeEntry(old);
    const outputBytes = msg.bytes;
    const previewBlob = new Blob([outputBytes], { type: msg.output.format === 'GIF' ? 'image/gif' : 'image/png' });
    const posterBlob = new Blob([msg.poster], { type: 'image/png' });
    const previewUrl = URL.createObjectURL(previewBlob);
    const posterUrl = URL.createObjectURL(posterBlob);
    let originalUrl = old.originalUrl;
    let sourceMime = old.sourceMime;
    if (old.sourceBytes) {
      sourceMime = mimeForSource(msg.source);
      originalUrl = URL.createObjectURL(new Blob([old.sourceBytes], { type: sourceMime }));
    }
    const nextEntry = {
      outputBytes,
      clipBytes: msg.clip ? new Uint8Array(msg.clip) : outputBytes,
      posterBytes: msg.poster,
      previewUrl,
      posterUrl,
      originalUrl,
      sourceBytes: old.sourceBytes,
      sourceMime,
    };
    blobsRef.current.set(id, nextEntry);
    updateItem(id, {
      status: 'ready',
      kind: msg.output.isAnimated ? 'animated' : 'static',
      output: msg.output,
      source: msg.source,
      warnings: msg.warnings || [],
      crop: msg.crop,
      error: null,
      busy: false,
      progress: 1,
      progressLabel: '处理完成',
      previewUrl,
      posterUrl,
      originalUrl,
    });
    copyItemsRef.current?.([id], { auto: true });
  }, [revokeEntry, updateItem]);

  const applyError = useCallback((id, error, isReprocess) => {
    const cur = itemsRef.current.find((it) => it.id === id);
    if (!cur) return;
    if (isReprocess && cur.status === 'ready') {
      updateItem(id, { busy: false });
      return;
    }
    const entry = blobsRef.current.get(id);
    revokeEntry(entry);
    blobsRef.current.delete(id);
    updateItem(id, {
      status: 'error',
      error: error || { code: 'INTERNAL', title: '处理失败', message: '处理这张图片时出现意外错误，请换一张图片重试。' },
      kind: null,
      source: null,
      output: null,
      warnings: [],
      busy: false,
      progress: 0,
      previewUrl: null,
      posterUrl: null,
      originalUrl: null,
    });
  }, [revokeEntry, updateItem]);

  const processJob = useCallback(async (job) => {
    let error = null;
    try {
      const copy = job.bytes.slice(0);
      const msg = await callWorker({ id: job.id, cmd: 'process', name: job.name, bytes: copy }, [copy]);
      applyResult(job.id, msg, false);
      return;
    } catch (err) {
      error = err;
    }
    if (error?.code === 'UNSUPPORTED_FORMAT') {
      try {
        const converted = await decodeFallback(job.bytes);
        const msg = await callWorker({ id: job.id, cmd: 'process', name: job.name, bytes: converted }, [converted]);
        applyResult(job.id, msg, false);
        return;
      } catch {
        error = { code: 'DECODE_FAILED', title: '格式无法识别', message: '浏览器也无法解码这个格式，请转成 PNG、JPG、WebP 或 GIF 后再试。' };
      }
    }
    applyError(job.id, error, false);
  }, [applyError, applyResult, callWorker]);

  const importEntries = useCallback((entries) => {
    const clean = (entries || []).filter((e) => e && e.name);
    if (!clean.length) return 0;
    const existing = itemsRef.current;
    const room = MAX_LIBRARY_ITEMS - existing.length;
    if (room <= 0) {
      pushToast(`表情库最多放 ${MAX_LIBRARY_ITEMS} 个表情，请先删除一些再导入`, 'warn', 4200);
      return 0;
    }
    let accepted = clean;
    if (clean.length > room) {
      accepted = clean.slice(0, room);
      pushToast(`一次最多管理 ${MAX_LIBRARY_ITEMS} 个表情，已导入前 ${room} 个`, 'warn', 4200);
    }
    const taken = new Set(existing.map((it) => it.name.toLowerCase()));
    const newItems = [];
    const jobs = [];
    accepted.forEach((entry) => {
      const id = uid();
      const name = defaultNameForFile(entry.name, taken);
      taken.add(name.toLowerCase());
      let presetError = entry.presetError || null;
      const bytes = entry.bytes;
      if (!presetError && !(bytes instanceof ArrayBuffer)) {
        presetError = { code: 'READ_FAILED', title: '读取失败', message: '没有读到文件内容，请重新导入。' };
      }
      if (!presetError && bytes.byteLength === 0) {
        presetError = { code: 'EMPTY_FILE', title: '文件为空', message: '这个文件是 0 字节，里面没有图片内容。' };
      }
      if (!presetError && bytes.byteLength > MAX_IMPORT_BYTES) {
        presetError = { code: 'FILE_TOO_LARGE', title: '文件过大', message: `文件大小 ${(bytes.byteLength / 1048576).toFixed(1)} MB，超过 64 MB 上限，请先压缩或裁剪后再导入。` };
      }
      if (presetError) {
        newItems.push({
          id, name, status: 'error', error: presetError, kind: null, source: null, output: null,
          warnings: [], crop: null, busy: false, progress: 0, previewUrl: null, posterUrl: null,
        });
        return;
      }
      const sourceBytes = bytes.slice(0);
      blobsRef.current.set(id, { sourceBytes });
      newItems.push({
        id, name, status: 'processing', error: null, kind: null, source: null, output: null,
        warnings: [], crop: null, busy: false, progress: 0.02, progressLabel: '正在读取文件',
        previewUrl: null, posterUrl: null,
      });
      jobs.push({ id, name: entry.name, bytes });
    });
    if (!newItems.length) return 0;
    applyItems((list) => [...list, ...newItems]);
    if (!selectedIdRef.current) {
      selectedIdRef.current = newItems[0].id;
      setSelectedId(newItems[0].id);
    }
    jobs.forEach((job) => { processJob(job); });
    return newItems.length;
  }, [applyItems, processJob, pushToast]);

  const handlePick = useCallback(async () => {
    if (pickBusyRef.current) return;
    pickBusyRef.current = true;
    try {
      const res = await window.stickerAPI.pickFiles();
      if (!res || res.canceled || !res.files?.length) return;
      const count = importEntries(res.files);
      if (count > 0) pushToast(`已导入 ${count} 个文件，正在自动处理`, 'info', 2600);
    } catch (err) {
      pushToast(`打开文件选择器失败：${err?.message || '请重试'}`, 'error', 4000);
    } finally {
      pickBusyRef.current = false;
    }
  }, [importEntries, pushToast]);

  const handlePaste = useCallback(async () => {
    if (pasteBusyRef.current) return;
    pasteBusyRef.current = true;
    setPasteBusy(true);
    try {
      const res = await window.stickerAPI.readClipboard();
      if (!res || !res.files?.length) {
        pushToast('剪贴板里没有可用的图片。可以先截图，或复制图片文件后再按 Ctrl+V。', 'info', 3600);
        return;
      }
      const count = importEntries(res.files);
      if (count > 0) {
        const label = res.kind === 'image' ? '已粘贴剪贴板里的图片' : `已粘贴 ${count} 个文件`;
        pushToast(`${label}，正在自动处理`, 'success', 2600);
      }
    } catch (err) {
      pushToast(`读取剪贴板失败：${err?.message || '请重试'}`, 'error', 4000);
    } finally {
      pasteBusyRef.current = false;
      setPasteBusy(false);
    }
  }, [importEntries, pushToast]);

  const handleDroppedFiles = useCallback(async (fileList, skippedDirs = 0, sources = []) => {
    const files = Array.from(fileList || []);
    const fileEntries = [];
    for (const file of files) {
      const name = file.name || '未命名文件';
      if (file.size > MAX_IMPORT_BYTES) {
        fileEntries.push({
          name,
          presetError: { code: 'FILE_TOO_LARGE', title: '文件过大', message: `文件大小 ${(file.size / 1048576).toFixed(1)} MB，超过 64 MB 上限，请先压缩或裁剪后再导入。` },
        });
        continue;
      }
      try {
        const buffer = await file.arrayBuffer();
        fileEntries.push({ name, bytes: buffer });
      } catch {
        fileEntries.push({ name, presetError: { code: 'READ_FAILED', title: '读取失败', message: '无法读取这个文件，可能已损坏或被其他程序占用。' } });
      }
    }
    const webEntries = [];
    const failures = [];
    let webCount = 0;
    for (const source of sources.slice(0, 40)) {
      if (/^data:/i.test(source)) {
        const entry = dataUriToEntry(source);
        if (entry) {
          webEntries.push(entry);
          webCount += 1;
        } else {
          failures.push('内嵌图片数据无法解析');
        }
        continue;
      }
      try {
        const res = await window.stickerAPI.fetchImage(source);
        if (!res || res.error) {
          failures.push(res?.error?.message || '下载失败');
          continue;
        }
        if (!res.bytes) {
          failures.push('没有读到图片内容');
          continue;
        }
        webEntries.push({ name: res.name || '网页图片', bytes: res.bytes, fromUrl: res.fromUrl });
        webCount += 1;
      } catch (err) {
        failures.push(err?.message || '下载失败');
      }
    }
    const imageFiles = fileEntries.filter((e) => e.bytes instanceof ArrayBuffer && looksLikeImageBytes(e.bytes));
    let entries = fileEntries;
    let fallbackUsed = false;
    if (webEntries.length > 0) {
      entries = webEntries;
    } else if (sources.length > 0) {
      entries = imageFiles;
      fallbackUsed = imageFiles.length > 0;
    }
    if (!files.length && skippedDirs === 0 && !sources.length) {
      latestRef.current.handleEmptyDrop?.();
      return;
    }
    const count = importEntries(entries);
    if (webCount > 0) {
      pushToast(`已从网页取到 ${webCount} 张图片，正在自动处理`, 'success', 2600);
    } else if (fallbackUsed) {
      pushToast('网页图片没下载成功，已改用拖入的本地副本处理', 'info', 3200);
    } else if (files.length && count > 0 && !sources.length) {
      pushToast(`已拖入 ${files.length} 个文件，正在自动处理`, 'info', 2600);
    }
    if (failures.length) pushToast(`有 ${failures.length} 张网页图片没取到：${failures[0]}`, 'warn', 5000);
    if (skippedDirs > 0 && count > 0) pushToast(`已跳过 ${skippedDirs} 个文件夹，请拖入其中的图片文件`, 'info', 3200);
  }, [importEntries, pushToast]);

  const latestRef = useRef({});
  latestRef.current.handlePaste = handlePaste;
  latestRef.current.handleDrop = handleDroppedFiles;
  latestRef.current.handleEmptyDrop = () => pushToast('拖入的内容里没有找到图片，可以从网页拖图片或拖入本地图片文件', 'warn', 3800);

  useEffect(() => {
    const hasDraggable = (dt) => Array.from(dt?.types || []).length > 0;
    const onPaste = (event) => {
      const t = event.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      event.preventDefault();
      window.stickerAPI?.capturePaste?.(event.clipboardData);
      latestRef.current.handlePaste?.();
    };
    const onDragEnter = (event) => {
      if (!hasDraggable(event.dataTransfer)) return;
      event.preventDefault();
      dragDepthRef.current += 1;
      setDragActive(true);
    };
    const onDragOver = (event) => {
      if (!hasDraggable(event.dataTransfer)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    };
    const onDragLeave = (event) => {
      if (!hasDraggable(event.dataTransfer)) return;
      event.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setDragActive(false);
    };
    const onDrop = (event) => {
      event.preventDefault();
      dragDepthRef.current = 0;
      setDragActive(false);
      const dt = event.dataTransfer;
      if (!dt) return;
      const files = [];
      let dirs = 0;
      const items = Array.from(dt.items || []);
      if (items.length) {
        items.forEach((it) => {
          if (it.kind !== 'file') return;
          const entry = it.webkitGetAsEntry ? it.webkitGetAsEntry() : null;
          if (entry && entry.isDirectory) {
            dirs += 1;
            return;
          }
          const f = it.getAsFile();
          if (f) files.push(f);
        });
      }
      if (!files.length && dirs === 0) files.push(...Array.from(dt.files || []));
      const sources = extractWebImageSources(dt);
      latestRef.current.handleDrop?.(files, dirs, sources);
    };
    window.addEventListener('paste', onPaste);
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const setChecked = useCallback((nextSet) => {
    checkedIdsRef.current = nextSet;
    setCheckedIds(nextSet);
  }, []);

  const toggleChecked = useCallback((id) => {
    const next = new Set(checkedIdsRef.current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChecked(next);
  }, [setChecked]);

  const selectItem = useCallback((id) => {
    selectedIdRef.current = id;
    setSelectedId(id);
  }, []);

  const commitName = useCallback((id, raw) => {
    const cur = itemsRef.current.find((it) => it.id === id);
    if (!cur) return '';
    const taken = new Set(itemsRef.current.filter((it) => it.id !== id).map((it) => it.name.toLowerCase()));
    const finalName = makeUniqueName(sanitizeDisplayName(raw, cur.name || '表情'), taken);
    if (finalName !== cur.name) updateItem(id, { name: finalName });
    return finalName;
  }, [updateItem]);

  const askDelete = useCallback((ids) => {
    const arr = (Array.isArray(ids) ? ids : [ids]).filter(Boolean);
    if (!arr.length) return;
    showModal({ type: 'confirm-delete', ids: arr });
  }, [showModal]);

  const removeItems = useCallback((ids) => {
    const idSet = new Set(ids);
    const removed = itemsRef.current.filter((it) => idSet.has(it.id));
    if (!removed.length) return;
    removed.forEach((it) => {
      revokeEntry(blobsRef.current.get(it.id));
      blobsRef.current.delete(it.id);
      pendingRef.current.delete(it.id);
      try { workerRef.current?.postMessage({ id: it.id, cmd: 'remove' }); } catch { /* noop */ }
    });
    applyItems((list) => list.filter((it) => !idSet.has(it.id)));
    const nextChecked = new Set([...checkedIdsRef.current].filter((id) => !idSet.has(id)));
    setChecked(nextChecked);
    if (selectedIdRef.current && idSet.has(selectedIdRef.current)) {
      const remaining = itemsRef.current;
      const next = remaining[0]?.id || null;
      selectedIdRef.current = next;
      setSelectedId(next);
    }
    pushToast(`已删除 ${removed.length} 个表情`, 'success', 2400);
  }, [applyItems, pushToast, revokeEntry, setChecked]);

  const confirmDelete = useCallback(() => {
    const m = modalRef.current;
    if (!m || m.type !== 'confirm-delete') return;
    showModal(null);
    removeItems(m.ids);
  }, [removeItems, showModal]);

  const openCrop = useCallback((id) => {
    const item = itemsRef.current.find((it) => it.id === id);
    if (!item || item.status !== 'ready' || item.busy) return;
    showModal({ type: 'crop', id });
  }, [showModal]);

  const handleApplyCrop = useCallback(async (crop) => {
    const m = modalRef.current;
    if (!m || m.type !== 'crop') return;
    const id = m.id;
    const item = itemsRef.current.find((it) => it.id === id);
    if (!item || item.status !== 'ready' || item.busy) return;
    updateItem(id, { busy: true, progress: 0.35, progressLabel: '正在重新生成' });
    setCropBusy(true);
    try {
      const msg = await callWorker({ id, cmd: 'reprocess', crop });
      if (!itemsRef.current.some((it) => it.id === id)) {
        setCropBusy(false);
        showModal(null);
        return;
      }
      applyResult(id, msg, true);
      setCropBusy(false);
      showModal(null);
      pushToast('裁剪已更新，成品已重新生成', 'success', 2600);
    } catch (error) {
      updateItem(id, { busy: false });
      setCropBusy(false);
      pushToast(`重新生成失败：${error?.message || '请再试一次'}`, 'error', 4200);
    }
  }, [applyResult, callWorker, pushToast, showModal, updateItem]);

  const collectReadyFiles = useCallback((ids) => {
    const idSet = new Set(ids);
    const targets = itemsRef.current.filter((it) => it.status === 'ready' && idSet.has(it.id));
    return targets.map((it) => {
      const entry = blobsRef.current.get(it.id);
      if (!entry || !entry.outputBytes) throw new Error(`「${it.name}」的成品数据丢失，请删除后重新导入`);
      return { name: it.name, bytes: entry.clipBytes || entry.outputBytes, poster: entry.posterBytes, kind: 'animated' };
    });
  }, []);

  const copyItems = useCallback(async (ids, opts = {}) => {
    let files;
    try {
      files = collectReadyFiles(ids);
    } catch (error) {
      pushToast(error?.message || '没有可复制的成品', 'error', 4200);
      return;
    }
    if (!files.length) {
      if (!opts.auto) pushToast('没有可复制的成品，先导入图片吧', 'warn', 2800);
      return;
    }
    const last = files[files.length - 1];
    const manualHint = `「${last.name}」已处理完，点一下「复制到微信」把表情放进剪贴板`;
    try {
      const res = await window.stickerAPI.copyStickers(files);
      if (!res || res.error) {
        if (opts.auto && isWeb) {
          pushToast(manualHint, 'info', 5200);
          return;
        }
        pushToast(`复制失败：${res?.error?.message || '请重试'}`, 'error', 4200);
        return;
      }
      const partial = !opts.auto && isWeb && res.count < files.length;
      pushToast(
        opts.auto
          ? (isWeb
            ? `已自动复制「${last.name}」，切到微信聊天框 Ctrl+V 发送`
            : `已自动复制「${last.name}」，切到微信 Ctrl+V 就能发送并添加表情`)
          : partial
            ? `浏览器剪贴板一次只能放 1 张，已复制「${last.name}」，切到微信 Ctrl+V 发送`
            : `已复制 ${res.count} 张成品，切到微信聊天框按 Ctrl+V 就能发送`,
        'success', 4600,
      );
    } catch (error) {
      if (opts.auto && isWeb) {
        pushToast(manualHint, 'info', 5200);
        return;
      }
      pushToast(`复制失败：${error?.message || '请重试'}`, 'error', 4200);
    }
  }, [collectReadyFiles, isWeb, pushToast]);

  useEffect(() => {
    copyItemsRef.current = copyItems;
  }, [copyItems]);

  const copySelected = useCallback(() => {
    const checked = checkedIdsRef.current;
    const ids = checked.size ? [...checked] : itemsRef.current.filter((it) => it.status === 'ready').map((it) => it.id);
    copyItems(ids);
  }, [copyItems]);

  const togglePin = useCallback(async () => {
    if (isWeb) return;
    const next = !pinnedRef.current;
    try {
      const res = await window.stickerAPI.setAlwaysOnTop(next);
      const actual = res && typeof res.pinned === 'boolean' ? res.pinned : next;
      pinnedRef.current = actual;
      setPinned(actual);
      pushToast(actual ? '已置顶，窗口会一直显示在最前面' : '已取消置顶', 'info', 1800);
    } catch {
      pushToast('切换置顶失败，请重试', 'error', 2400);
    }
  }, [isWeb, pushToast]);

  const applyBatchRename = useCallback(({ scope, prefix, start }) => {
    const checked = checkedIdsRef.current;
    const all = itemsRef.current;
    const targets = all.filter((it) => (scope === 'checked' ? checked.has(it.id) : true));
    if (!targets.length) {
      showModal(null);
      return;
    }
    const targetIds = new Set(targets.map((it) => it.id));
    const taken = new Set(all.filter((it) => !targetIds.has(it.id)).map((it) => it.name.toLowerCase()));
    const renameMap = new Map();
    targets.forEach((it, index) => {
      const raw = `${prefix}_${pad2(start + index)}`;
      const finalName = makeUniqueName(raw, taken);
      taken.add(finalName.toLowerCase());
      renameMap.set(it.id, finalName);
    });
    applyItems((list) => list.map((it) => (renameMap.has(it.id) ? { ...it, name: renameMap.get(it.id) } : it)));
    showModal(null);
    pushToast(`已把 ${targets.length} 个表情命名为「${prefix}_${pad2(start)}」格式`, 'success', 3000);
  }, [applyItems, pushToast, showModal]);

  const selectedItem = useMemo(() => items.find((it) => it.id === selectedId) || null, [items, selectedId]);
  const selectedNumber = useMemo(() => {
    const idx = items.findIndex((it) => it.id === selectedId);
    return idx >= 0 ? idx + 1 : 1;
  }, [items, selectedId]);

  const counts = useMemo(() => {
    let ready = 0; let processing = 0; let error = 0; let staticCount = 0; let animated = 0; let issue = 0;
    items.forEach((it) => {
      if (it.status === 'ready') {
        ready += 1;
        if (it.kind === 'animated') animated += 1; else staticCount += 1;
        if (it.warnings.length > 0) issue += 1;
      } else if (it.status === 'processing') processing += 1;
      else if (it.status === 'error') { error += 1; issue += 1; }
    });
    return { all: items.length, ready, processing, error, static: staticCount, animated, issue };
  }, [items]);

  const filtered = useMemo(() => {
    if (filter === 'static') return items.filter((it) => it.status === 'ready' && it.kind === 'static');
    if (filter === 'animated') return items.filter((it) => it.status === 'ready' && it.kind === 'animated');
    if (filter === 'issue') return items.filter((it) => it.status === 'error' || (it.status === 'ready' && it.warnings.length > 0));
    return items;
  }, [items, filter]);

  const filterCounts = { all: counts.all, static: counts.static, animated: counts.animated, issue: counts.issue };
  const allFilteredChecked = filtered.length > 0 && filtered.every((it) => checkedIds.has(it.id));
  const toggleCheckAll = () => {
    const next = new Set(checkedIdsRef.current);
    if (allFilteredChecked) filtered.forEach((it) => next.delete(it.id));
    else filtered.forEach((it) => next.add(it.id));
    setChecked(next);
  };

  const modalItem = modal?.type === 'crop' ? items.find((it) => it.id === modal.id) : null;
  const modalBlob = modalItem ? blobsRef.current.get(modalItem.id) : null;

  useEffect(() => {
    if (modal && modal.type === 'crop' && !modalItem) showModal(null);
  }, [modal, modalItem, showModal]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <BrandMark size={42} />
          <div className="brand-text">
            <div className="brand-name">Sticker Transfer</div>
            <div className="brand-sub">WECHAT STICKER MAKER</div>
          </div>
        </div>

        <div className="topbar-actions">
          {counts.processing > 0 && (
            <span className="processing-pill"><LoaderCircle size={14} className="spin" /> 正在处理 {counts.processing} 个</span>
          )}
          {!isWeb && (
            <button
              type="button"
              className={`btn btn-top-ghost btn-pin ${pinned ? 'is-active' : ''}`}
              onClick={togglePin}
              title={pinned ? '已置顶，点击取消置顶' : '点击把窗口置顶，方便往微信里拖图'}
              aria-pressed={pinned}
              data-testid="pin-toggle"
            >
              <Pin size={16} /> {pinned ? '已置顶' : '置顶'}
            </button>
          )}
          <button type="button" className="btn btn-top-ghost" onClick={handlePick} data-testid="pick-files">
            <ImagePlus size={17} /> 导入图片
          </button>
          <button
            type="button"
            className="btn btn-top-ghost"
            onClick={handlePaste}
            disabled={pasteBusy}
            title="读取剪贴板里的截图或复制的图片文件（Ctrl+V）"
            data-testid="paste-btn"
          >
            {pasteBusy ? <LoaderCircle size={16} className="spin" /> : <ClipboardPaste size={17} />}
            {pasteBusy ? '读取中…' : '粘贴'}
          </button>
          <button
            type="button"
            className="btn btn-copy-top"
            onClick={copySelected}
            disabled={counts.ready === 0}
            title="复制成品到剪贴板，直接在微信聊天框 Ctrl+V 发送（勾选了就复制所选，否则复制全部）"
            data-testid="copy-all"
          >
            <ClipboardPaste size={18} /> 复制到微信
            {counts.ready > 0 && <span className="export-count">{checkedIds.size > 0 ? checkedIds.size : counts.ready}</span>}
          </button>
        </div>
      </header>

      <div className="workspace">
        <main className={`library ${items.length === 0 ? 'is-empty' : ''}`}>
          {items.length === 0 ? (
            <EmptyState onPick={handlePick} onPaste={handlePaste} pasteBusy={pasteBusy} />
          ) : (
            <>
              <div className="library-bar">
                <div className="library-title">
                  <h1>表情库</h1>
                  <span className="lib-total">{counts.all} 个</span>
                </div>
                <div className="filter-tabs" role="tablist" aria-label="筛选表情">
                  {FILTERS.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      role="tab"
                      aria-selected={filter === f.key}
                      className={`filter-tab ${filter === f.key ? 'is-active' : ''}`}
                      onClick={() => setFilter(f.key)}
                      data-testid={`filter-${f.key}`}
                    >
                      {f.label}
                      <span>{filterCounts[f.key]}</span>
                    </button>
                  ))}
                </div>
                <div className="library-actions">
                  <button type="button" className="btn btn-soft btn-sm" onClick={toggleCheckAll} disabled={!filtered.length} data-testid="select-all">
                    {allFilteredChecked ? <CheckSquare size={15} /> : <Square size={15} />}
                    {allFilteredChecked ? '取消全选' : '全选'}
                  </button>
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => showModal({ type: 'rename' })} data-testid="open-rename">
                    <ListRestart size={15} /> 批量命名
                  </button>
                </div>
              </div>

              {checkedIds.size > 0 && (
                <div className="batch-bar" data-testid="batch-bar">
                  <span className="batch-info"><CheckSquare size={15} /> 已勾选 <b>{checkedIds.size}</b> 个表情</span>
                  <div className="batch-actions">
                    <button type="button" className="batch-link" onClick={copySelected} data-testid="batch-copy">
                      <ClipboardPaste size={14} /> 复制所选发微信
                    </button>
                    <button type="button" className="batch-link" onClick={() => showModal({ type: 'rename' })}>
                      <ListRestart size={14} /> 批量命名
                    </button>
                    <button type="button" className="batch-link danger" onClick={() => askDelete([...checkedIds])} data-testid="batch-delete">
                      <Trash2 size={14} /> 删除所选
                    </button>
                    <button type="button" className="batch-link muted" onClick={() => setChecked(new Set())}>
                      <X size={14} /> 取消选择
                    </button>
                  </div>
                </div>
              )}

              <div className="grid-scroll" data-testid="grid-scroll">
                {filtered.length === 0 ? (
                  <div className="filter-empty">
                    <div className="filter-empty-art"><CheckSquare size={26} /></div>
                    <h3>{filter === 'static' ? '还没有静态表情' : filter === 'animated' ? '还没有动图表情' : '没有需要留意的表情'}</h3>
                    <p>
                      {filter === 'static' && '导入 PNG、JPG、WebP 等静态图片，会自动裁成 240×240 的 PNG 表情。'}
                      {filter === 'animated' && '导入 GIF、动图 WebP 或 APNG，会自动压成 3 秒内、500 KB 以内的循环 GIF。'}
                      {filter === 'issue' && '所有表情都合规，没有错误或需要留意的地方。'}
                    </p>
                    <button type="button" className="btn btn-soft" onClick={() => setFilter('all')}>查看全部表情</button>
                  </div>
                ) : (
                  <div className="sticker-grid">
                    {filtered.map((item) => (
                      <StickerCard
                        key={item.id}
                        item={item}
                        index={items.findIndex((it) => it.id === item.id)}
                        selected={selectedId === item.id}
                        checked={checkedIds.has(item.id)}
                        onSelect={selectItem}
                        onToggleCheck={toggleChecked}
                        onDelete={askDelete}
                        onOpenCrop={openCrop}
                        onCopy={(id) => copyItems([id])}
                      />
                    ))}
                    {filter === 'all' && (
                      <button type="button" className="add-tile" onClick={handlePick} aria-label="继续添加表情">
                        <span className="add-tile-icon"><ImagePlus size={22} /></span>
                        <b>继续添加</b>
                        <small>拖入、选择或 Ctrl+V 粘贴</small>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </main>

        <Inspector
          item={selectedItem}
          itemNumber={selectedNumber}
          onCommitName={commitName}
          onOpenCrop={openCrop}
          onRequestDelete={askDelete}
          onCopy={(id) => copyItems([id])}
        />
      </div>

      {dragActive && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-panel">
            <div className="drop-art"><UploadCloud size={44} /></div>
            <h2>松手，放进表情库</h2>
            <p>静态图自动做成 PNG · 动图自动压成循环 GIF · 统一裁成 240×240</p>
            <div className="drop-tags">
              <span>PNG</span><span>JPG</span><span>WebP</span><span>GIF</span><span>BMP</span><span>SVG</span><span>AVIF</span><span>网页图片</span>
            </div>
          </div>
        </div>
      )}

      {modal?.type === 'crop' && modalItem && modalBlob?.originalUrl && (
        <CropModal
          item={modalItem}
          originalUrl={modalBlob.originalUrl}
          busy={cropBusy || modalItem.busy}
          onApply={handleApplyCrop}
          onClose={() => { if (!cropBusy) showModal(null); }}
        />
      )}

      {modal?.type === 'rename' && (
        <RenameModal items={items} checkedIds={checkedIds} onApply={applyBatchRename} onClose={() => showModal(null)} />
      )}

      {modal?.type === 'confirm-delete' && (
        <ConfirmModal
          title={modal.ids.length > 1 ? `删除这 ${modal.ids.length} 个表情？` : '删除这个表情？'}
          message={
            modal.ids.length > 1
              ? '删除后这些表情、裁剪结果和预览都会从表情库移除，无法撤销。'
              : `「${itemsRef.current.find((it) => it.id === modal.ids[0])?.name || '这个表情'}」会从表情库移除，裁剪结果和预览也会一起删除，无法撤销。`
          }
          confirmLabel={modal.ids.length > 1 ? `删除 ${modal.ids.length} 个` : '删除'}
          onConfirm={confirmDelete}
          onClose={() => showModal(null)}
        />
      )}

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
