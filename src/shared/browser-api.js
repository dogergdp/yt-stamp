/* Cross-browser WebExtension API adapter (Chromium + Firefox) */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};

  function getApi() {
    if (typeof root.browser !== 'undefined' && root.browser?.runtime) {
      return root.browser;
    }
    if (typeof root.chrome !== 'undefined' && root.chrome?.runtime) {
      return root.chrome;
    }
    return null;
  }

  function storageGet(key) {
    const api = getApi();
    if (!api?.storage?.local) return Promise.resolve({});
    return Promise.resolve(api.storage.local.get(key));
  }

  function storageSet(items) {
    const api = getApi();
    if (!api?.storage?.local) return Promise.resolve();
    return Promise.resolve(api.storage.local.set(items));
  }

  function storageRemove(keys) {
    const api = getApi();
    if (!api?.storage?.local?.remove) return Promise.resolve();
    return Promise.resolve(api.storage.local.remove(keys));
  }

  function onStorageChanged(handler) {
    const api = getApi();
    if (!api?.storage?.onChanged) return;
    api.storage.onChanged.addListener(handler);
  }

  function onRuntimeMessage(handler) {
    const api = getApi();
    if (!api?.runtime?.onMessage) return;
    api.runtime.onMessage.addListener(handler);
  }

  async function sendRuntimeMessage(message) {
    const api = getApi();
    if (!api?.runtime?.sendMessage) return null;
    try {
      return await api.runtime.sendMessage(message);
    } catch (_) {
      return null;
    }
  }

  async function sendTabMessage(tabId, message) {
    const api = getApi();
    if (!api?.tabs?.sendMessage || !tabId) return null;
    try {
      return await api.tabs.sendMessage(tabId, message);
    } catch (_) {
      return null;
    }
  }

  async function queryTabs(queryInfo) {
    const api = getApi();
    if (!api?.tabs?.query) return [];
    try {
      return await api.tabs.query(queryInfo);
    } catch (_) {
      return [];
    }
  }

  async function getTab(tabId) {
    const api = getApi();
    if (!api?.tabs?.get) return null;
    try {
      return await api.tabs.get(tabId);
    } catch (_) {
      return null;
    }
  }

  function openTab(url) {
    const api = getApi();
    if (!api?.tabs?.create) return;
    api.tabs.create({ url });
  }

  function getExtensionUrl(path) {
    const api = getApi();
    if (api?.runtime?.getURL) return api.runtime.getURL(path);
    return path;
  }

  ns.browserApi = {
    get raw() {
      return getApi();
    },
    storageGet,
    storageSet,
    storageRemove,
    onStorageChanged,
    onRuntimeMessage,
    sendRuntimeMessage,
    sendTabMessage,
    queryTabs,
    getTab,
    openTab,
    getExtensionUrl
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ns.browserApi;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
