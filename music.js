/* Native, audio-only BGM. The single audio node survives app view changes. */
(() => {
  'use strict';
  const config = window.TAVERN_BGM || {};
  const audio = document.querySelector('#audio');
  const button = document.querySelector('#music');
  const status = document.querySelector('#music-status');
  const input = document.querySelector('#audio-file');
  let state = 'missing';
  let enabled = read('tavern-bgm-enabled', 'true') !== 'false';
  let volume = Number(read('tavern-volume', '35'));
  let objectUrl = '', sourceName = config.title || '背景音乐';
  let attempt = 0, pending = false, disposed = false, lastError = '';
  let local = false, restoring = false, connectionTimer = null;
  if (!Number.isFinite(volume)) volume = 35;
  audio.loop = true;
  audio.autoplay = false; // initialize() owns the automatic playback attempt.
  audio.volume = Math.max(0, Math.min(1, volume / 100));
  // Migrate the old mute preference once. Explicit pause is respected thereafter.
  if (read('tavern-bgm-enabled', '') === '' && read('tavern-muted', 'false') === 'true') enabled = false;

  function read(key, fallback) { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } }
  function write(key, value) { try { localStorage.setItem(key, String(value)); } catch {} }
  function hasSource() { return Boolean(audio.getAttribute('src')); }
  function paint(next, text) {
    state = next;
    status.textContent = text;
    const playing = next === 'playing';
    button.classList.toggle('is-playing', playing);
    button.dataset.state = next;
    button.setAttribute('aria-pressed', String(playing));
    button.setAttribute('aria-busy', String(next === 'loading'));
    const label = playing ? '暂停背景音乐' : next === 'missing' ? '背景音乐尚未配置，点击选择音频' : next === 'loading' ? '音乐正在加载，点击取消播放' : next === 'error' ? '音乐加载失败，点击重试' : '播放背景音乐';
    button.setAttribute('aria-label', label);
    button.title = label;
    const dialogStatus = document.querySelector('#audio-dialog-status');
    if (dialogStatus) dialogStatus.textContent = text;
  }
  function stopConnectionTimer() { clearTimeout(connectionTimer); connectionTimer = null; }
  function pause() {
    enabled = false; write('tavern-bgm-enabled', false);
    attempt++; pending = false; stopConnectionTimer();
    audio.pause();
    paint(hasSource() ? 'paused' : 'missing', hasSource() ? '背景音乐已暂停，点击唱片继续。' : '尚未配置可播放的音频文件。');
  }
  async function play(userInitiated = false) {
    if (pending || disposed || !hasSource()) return;
    if (userInitiated) { enabled = true; write('tavern-bgm-enabled', true); }
    if (!enabled) return;
    const token = ++attempt;
    pending = true; lastError = '';
    paint('loading', '正在加载背景音乐…');
    stopConnectionTimer();
    connectionTimer = setTimeout(() => {
      if (token !== attempt || !pending) return;
      lastError = '音频加载超时，请检查网络后点击唱片重试。';
      attempt++; pending = false; audio.pause(); paint('error', lastError);
    }, 15000);
    try {
      await audio.play();
      if (token !== attempt) return;
      if (!enabled) { audio.pause(); return; }
      pending = false; stopConnectionTimer();
      // playing, pause, waiting and error events are the source of UI truth.
    } catch (error) {
      if (token !== attempt || !enabled || disposed) return;
      pending = false; stopConnectionTimer();
      if (error.name === 'NotAllowedError') {
        paint('blocked', '浏览器暂未允许有声自动播放，点击唱片或开始操作后播放。');
      } else if (error.name !== 'AbortError') {
        lastError = '音频无法播放，请检查音频地址，或长按唱片更换文件。';
        paint('error', lastError);
      }
    }
  }
  function assignSource(src, name, isLocal) {
    attempt++; pending = false; stopConnectionTimer(); audio.pause();
    audio.src = src; audio.loop = true; local = isLocal;
    sourceName = name || config.title || '背景音乐';
    paint('paused', `${sourceName} · 准备播放`);
  }
  function onGesture(event) {
    if (!event.isTrusted || !enabled || !hasSource() || pending || !audio.paused || state === 'error') return;
    if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return;
    if (event.target.closest?.('#music, dialog, #audio-file')) return;
    // Called in a genuine app interaction: no fake clicks or muted-audio workaround.
    play();
  }
  document.addEventListener('click', onGesture, { capture: true });
  document.addEventListener('keydown', onGesture, { capture: true });

  audio.addEventListener('playing', () => {
    if (!enabled) { audio.pause(); return; }
    pending = false; stopConnectionTimer();
    paint('playing', `${sourceName} · 正在循环播放`);
  });
  audio.addEventListener('pause', () => {
    stopConnectionTimer();
    if (hasSource() && state !== 'error') paint('paused', '背景音乐已暂停，点击唱片继续。');
  });
  audio.addEventListener('waiting', () => { if (enabled && hasSource()) paint('loading', '正在缓冲背景音乐…'); });
  audio.addEventListener('error', () => {
    if (!hasSource()) return;
    attempt++; pending = false; stopConnectionTimer();
    lastError = '音频加载失败。点击唱片重试，或长按唱片选择普通 MP3 / M4A。';
    paint('error', lastError);
  });
  audio.addEventListener('ended', () => {
    if (enabled) { audio.currentTime = 0; play(); }
  });

  function openSettings() {
    modal(`<span class="preview-badge">背景音乐 · 纯音频循环</span><h2>${esc(config.title || '背景音乐')}</h2><p class="lead">${esc(config.artist || '')}</p><p id="audio-dialog-status" class="hint" role="status">${esc(status.textContent)}</p>${!hasSource() ? '<p class="audio-file-note">尚未接入这首歌的普通音频。选择可用于本机试玩的 MP3 / M4A 后，唱片会随播放转动。</p>' : `<p class="hint">当前音频：${esc(sourceName)}${local ? '（仅在本机保存）' : ''}</p>`}<button id="choose-music" class="primary wide">${hasSource() ? '更换音频文件' : '选择音频文件'}</button><div class="audio-volume"><label for="music-volume">音量</label><input id="music-volume" type="range" min="0" max="100" value="${Math.round(audio.volume * 100)}"></div><div class="audio-dialog-actions"><button id="dialog-play" class="back" ${hasSource() ? '' : 'disabled'}>${state === 'playing' ? '暂停播放' : '播放音乐'}</button><button id="clear-music" class="back" ${local ? '' : 'disabled'}>移除本机音频</button></div><p class="hint">点击右上角唱片播放或暂停；长按唱片或按 Shift + Enter 可打开此设置。浏览器限制时，首次操作后开始播放。</p>`);
    document.querySelector('#choose-music').onclick = () => input.click();
    document.querySelector('#music-volume').oninput = event => {
      audio.volume = Number(event.target.value) / 100;
      write('tavern-volume', event.target.value);
    };
    document.querySelector('#dialog-play').onclick = () => {
      if (!audio.paused || pending) pause(); else play(true);
      document.querySelector('#modal').close();
    };
    document.querySelector('#clear-music').onclick = async () => {
      pause();
      await fileStore('delete').catch(() => {});
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = ''; local = false;
      audio.removeAttribute('src'); audio.load();
      if (config.src) { assignSource(config.src, config.title, false); }
      else paint('missing', '尚未配置可播放的音频文件。');
      openSettings();
    };
  }
  // Only a long press opens settings. A normal click is exclusively a play/pause action.
  let longPressTimer = null, longPressed = false;
  button.addEventListener('pointerdown', () => {
    longPressed = false;
    longPressTimer = setTimeout(() => { longPressed = true; openSettings(); }, 650);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(event => button.addEventListener(event, () => clearTimeout(longPressTimer)));
  button.addEventListener('contextmenu', event => { event.preventDefault(); openSettings(); });
  button.addEventListener('keydown', event => {
    if (event.shiftKey && event.key === 'Enter') { event.preventDefault(); openSettings(); }
  });
  button.onclick = () => {
    if (longPressed) { longPressed = false; return; }
    if (restoring) return;
    if (!hasSource()) { openSettings(); return; }
    if (!audio.paused || pending) { pause(); return; }
    if (state === 'error') audio.load();
    play(true);
  };

  // Store a user-chosen local file privately so the next visit can attempt autoplay.
  // It is never uploaded, included in a public share URL, or copied into the repo.
  function fileStore(action, value) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('tavern-music', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('audio');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction('audio', action === 'get' ? 'readonly' : 'readwrite');
        const store = transaction.objectStore('audio');
        const operation = action === 'get' ? store.get('bgm') : action === 'delete' ? store.delete('bgm') : store.put(value, 'bgm');
        let result;
        operation.onsuccess = () => { result = operation.result; };
        transaction.oncomplete = () => { db.close(); resolve(result); };
        transaction.onerror = () => { db.close(); reject(transaction.error); };
      };
    });
  }
  input.onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    if (!/\.(mp3|m4a|wav|ogg)$/i.test(file.name)) { toast('请选择 MP3、M4A、WAV 或 OGG，NCM 不能直接播放。'); return; }
    if (file.size > 40 * 1024 * 1024) { toast('音频请控制在 40 MB 以内。'); return; }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(file);
    assignSource(objectUrl, file.name, true);
    document.querySelector('#modal').close();
    // Keep this play() inside the original file selection gesture.
    play(true);
    try { await fileStore('put', { blob: file, name: file.name }); }
    catch { toast('音乐可在本次访问播放，但浏览器未允许保存文件。'); }
    input.value = '';
  };
  async function initialize() {
    restoring = true;
    try {
      const saved = await fileStore('get');
      if (saved?.blob instanceof Blob) {
        objectUrl = URL.createObjectURL(saved.blob);
        assignSource(objectUrl, saved.name, true);
      } else if (config.src) assignSource(config.src, config.title, false);
    } catch { if (config.src) assignSource(config.src, config.title, false); }
    finally { restoring = false; }
    if (!hasSource()) { paint('missing', '尚未接入原曲音频。点击唱片可选择 MP3 / M4A。'); return; }
    if (enabled) play(); else paint('paused', '已保留上次的暂停状态，点击唱片播放。');
  }
  // bfcache keeps the object URL valid. Browser disposal reclaims it automatically.
  window.addEventListener('pagehide', event => { if (!event.persisted) { disposed = true; attempt++; stopConnectionTimer(); } });
  window.addEventListener('pageshow', event => { if (event.persisted) disposed = false; });
  initialize();
})();
