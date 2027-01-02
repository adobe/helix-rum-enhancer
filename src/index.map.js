/*
 * Copyright 2024 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */
(function () {
  'use strict';

  const h = (s, a) => [...s].reduce((p, c) => p + c.charCodeAt(0), a) % 1371;
  const fflags = {
    has: f => fflags[f].includes(h(window.origin, 1)) || /localhost/.test(window.origin),
    enabled: (f, c) => fflags.has(f) && c(),
    disabled: (f, c) => !fflags.has(f) && c(),
    eagercwv: [683],
    example: [543, 770, 1136],
    allresources: [543, 1139, 339],
    a11y: [557, 781, 897, 955, 959],
    softnav: [273]
  };

  const KNOWN_PROPERTIES = ['weight', 'id', 'referer', 'checkpoint', 't', 'source', 'target', 'cwv', 'CLS', 'FID', 'LCP', 'INP', 'TTFB', 'ua'];
  const DEFAULT_TRACKING_EVENTS = ['click', 'cwv', 'form', 'viewblock', 'viewmedia', 'loadresource', 'utm', 'paid', 'email', 'consent'];
  fflags.enabled('example', () => DEFAULT_TRACKING_EVENTS.push('example'));

  const {
    href
  } = window.location;
  const urlSanitizers = {
    full: (url = href) => new URL(url).toString(),
    origin: (url = href) => new URL(url).origin,
    path: (url = href) => {
      const u = new URL(url);
      return `${u.origin}${u.pathname}`;
    }
  };

  const getTargetValue = el => el.getAttribute('data-rum-target') || el.getAttribute('href') || el.currentSrc || el.getAttribute('src') || el.dataset.action || el.action;
  const targetSelector = el => {
    try {
      if (!el) {
        return undefined;
      }
      let v = getTargetValue(el);
      if (!v && el.tagName !== 'A' && el.closest('a')) {
        v = getTargetValue(el.closest('a'));
      }
      if (v && !v.startsWith('https://')) {
        v = new URL(v, window.location).href;
      }
      return v;
    } catch (error) {
      return null;
    }
  };
  const untrustedClickPayload = event => {
    if (event && event.isTrusted === false) {
      const ua = navigator.userAgent;
      return {
        ua: ua.includes('+http') ? ua : `${ua} +http://event.untrusted`
      };
    }
    return {};
  };
  function walk(el, check) {
    if (!el || el === document.body || el === document.documentElement) {
      return undefined;
    }
    return check(el) || walk(el.parentElement || el.parentNode && el.parentNode.host, check);
  }
  function isDialog(el) {
    const cs = window.getComputedStyle(el);
    return el.tagName === 'DIALOG' || ['dialog', 'alertdialog'].find(r => el.getAttribute('role') === r) || el.getAttribute('aria-modal') === 'true' || cs && cs.position === 'fixed' && cs.zIndex > 100;
  }
  function isButton(el) {
    if (el.tagName === 'BUTTON' || el.tagName === 'INPUT' && el.getAttribute('type') === 'button') {
      return true;
    }
    if (el.tagName === 'A') {
      return Array.from(el.classList).some(cls => cls.match(/button|cta/));
    }
    return el.getAttribute('role') === 'button';
  }
  function srcContext(el) {
    const form = el.closest('form');
    if (form) {
      const id = form.getAttribute('id');
      if (id) {
        return `form#${CSS.escape(id)}`;
      }
      return `form${form.classList.length > 0 ? `.${CSS.escape(form.classList[0])}` : ''}`;
    }
    const block = el.closest('.block[data-block-name]');
    return block && `.${block.getAttribute('data-block-name')}` || walk(el, isDialog) && 'dialog' || walk(el, e => e.tagName && e.tagName.includes('-') && e.tagName.toLowerCase()) || ['nav', 'header', 'footer', 'aside'].find(t => el.closest(t)) || walk(el, e => e.id && `#${CSS.escape(e.id)}`);
  }
  function srcElement(el) {
    const f = el.closest('form');
    if (f && Array.from(f.elements).includes(el)) {
      return el.tagName.toLowerCase() + (['INPUT', 'BUTTON'].includes(el.tagName) ? `[type='${el.getAttribute('type') || ''}']` : '');
    }
    return walk(el, isButton) && 'button' || el.tagName.toLowerCase().match(/^(a|img|video|form)$/) && el.tagName.toLowerCase();
  }
  function srcId(el) {
    return el.id && `#${CSS.escape(el.id)}` || el.getAttribute('data-block-name') && `.${el.getAttribute('data-block-name')}` || el.classList.length > 0 && `.${CSS.escape(el.classList[0])}`;
  }
  const sourceSelector = el => {
    try {
      if (!el || el === document.body || el === document.documentElement) {
        return undefined;
      }
      if (el.getAttribute('data-rum-source')) {
        return el.getAttribute('data-rum-source');
      }
      const ctx = srcContext(el.parentElement) || '';
      const name = srcElement(el) || '';
      const id = srcId(el) || '';
      return `${ctx} ${name}${id}`.trim() || `"${el.textContent.substring(0, 10)}"`;
    } catch (error) {
      return null;
    }
  };

  function getCookie(name) {
    try {
      const matches = document.cookie.split(';').map(c => c.trim()).filter(c => c.startsWith(`${name}=`));
      if (!matches.length) {
        return undefined;
      }
      return matches.length === 1 ? matches[0].slice(name.length + 1) : null;
    } catch {
      return undefined;
    }
  }
  function getLocalStorage(name) {
    try {
      return window.localStorage.getItem(name);
    } catch {
      return null;
    }
  }

  const {
    sampleRUM,
    queue,
    isSelected
  } = window.hlx && window.hlx.rum ? window.hlx.rum : {};
  const createMO = cb => window.MutationObserver ? new MutationObserver(cb) : {};
  const [blocksMO, mediaMO] = [blocksMCB, mediaMCB].map(createMO);
  const hasCookie = key => getCookie(key) !== undefined;
  const pluginBase = new URL(document.currentScript.src).href.replace(/index(\.map)?\.js/, 'plugins');
  const CONSENT_PROVIDERS = [{
    name: 'onetrust',
    detect: () => ['OptanonAlertBoxClosed', 'OptanonConsent'].some(hasCookie) || document.querySelector('#onetrust-banner-sdk, #onetrust-pc-sdk')
  }, {
    name: 'trustarc',
    detect: () => ['notice_gdpr_prefs', 'notice_preferences'].some(hasCookie) || document.querySelector('#truste-consent-track')
  }, {
    name: 'usercentrics',
    detect: () => getLocalStorage('uc_gcm') || hasCookie('uc_consent_status_essential') || document.querySelector('#usercentrics-root')
  }];
  const getConsent = () => CONSENT_PROVIDERS.find(({
    detect
  }) => detect());
  const bodyChildMO = {
    target: document.body,
    options: {
      attributes: false,
      childList: true,
      subtree: false
    }
  };
  const PLUGINS = {
    cwv: `${pluginBase}/cwv.js`,
    a11y: `${pluginBase}/a11y.js`,
    form: {
      url: `${pluginBase}/form.js`,
      when: ({
        added = [document.body]
      }) => added.some(n => n.matches && (n.matches('form') || n.querySelector('form'))),
      moParams: {
        target: document.body,
        options: {
          childList: true,
          subtree: true
        }
      }
    },
    redirect: {
      url: `${pluginBase}/redirect.js`,
      when: ({
        perfEntry: pe,
        urlParameters: usp
      }) => pe && (usp.get('redirect_from') || pe.redirectCount > 0 || pe.fetchStart > 50)
    },
    video: {
      url: `${pluginBase}/video.js`,
      when: () => document.querySelector('video'),
      isBlockDependent: true
    },
    webcomponent: {
      url: `${pluginBase}/webcomponent.js`,
      when: () => [...document.querySelectorAll('*')].some(el => el.tagName && el.tagName.includes('-')),
      isBlockDependent: true
    },
    softnav: {
      url: `${pluginBase}/softnav.js`,
      when: ({
        fflags: f
      }) => f.has('softnav')
    },
    martech: {
      url: `${pluginBase}/martech.js`,
      when: ({
        urlParameters
      }) => urlParameters.size > 0
    },
    consent: {
      when: () => getConsent(),
      isBlockDependent: true,
      moParams: bodyChildMO
    }
  };
  const MAX_EV = 1023;
  const vmDedupe = new Set();
  function getIntersectionObserver(checkpoint) {
    if (!window.IntersectionObserver) {
      return null;
    }
    const obs = new IntersectionObserver(entries => {
      try {
        entries.filter(e => e.isIntersecting).forEach(e => {
          obs.unobserve(e.target);
          const target = targetSelector(e.target);
          const source = sourceSelector(e.target);
          if (checkpoint === 'viewmedia') {
            const key = `${source}\0${target}`;
            if (vmDedupe.has(key)) {
              return;
            }
            if (vmDedupe.size < MAX_EV) {
              vmDedupe.add(key);
            }
          }
          sampleRUM(checkpoint, {
            target,
            source
          });
        });
      } catch (error) {}
    });
    return obs;
  }
  const PLUGIN_PARAMS = {
    context: document.body,
    fflags,
    sampleRUM,
    sourceSelector,
    targetSelector,
    untrustedClickPayload,
    getIntersectionObserver,
    createMO
  };
  const pluginCache = new Map();
  function loadPlugin(key, params) {
    const plugin = PLUGINS[key];
    const usp = new URLSearchParams(window.location.search);
    if (!pluginCache.has(key) && plugin.when && !plugin.when({
      ...params,
      urlParameters: usp
    })) {
      if (plugin.moParams && !plugin.isBeingObserved) {
        createPluginMO(key, params, usp);
      }
      return null;
    }
    if (key === 'consent') {
      plugin.url = `${pluginBase}/${getConsent().name}.js`;
    }
    if (!pluginCache.has(key)) {
      pluginCache.set(key, import(`${plugin.url || plugin}`));
    }
    return pluginCache.get(key).then(p => p.default && p.default(params) || typeof p === 'function' && p(params)).catch(() => {});
  }
  function loadPlugins(filter = () => true, params = PLUGIN_PARAMS) {
    Object.entries(PLUGINS).filter(([, plugin]) => filter(plugin)).map(([key]) => loadPlugin(key, params));
  }
  function createPluginMO(key, params, usp) {
    const plugin = PLUGINS[key];
    const obs = createMO(mutations => {
      const added = mutations.flatMap(m => [...m.addedNodes]);
      if (plugin.when({
        urlParameters: usp,
        added
      })) {
        plugin.isBeingObserved = false;
        obs.disconnect();
        loadPlugin(key, params);
      }
    });
    if (obs instanceof MutationObserver) {
      plugin.isBeingObserved = true;
      obs.observe(plugin.moParams.target, plugin.moParams.options);
    }
  }
  let maxEvents = MAX_EV;
  function trackCheckpoint(checkpoint, data, t) {
    const {
      weight,
      id
    } = window.hlx.rum;
    if (isSelected && maxEvents) {
      maxEvents -= 1;
      const body = JSON.stringify({
        weight,
        id,
        referer: urlSanitizers[window.hlx.RUM_MASK_URL || 'path'](),
        checkpoint,
        t,
        ...data
      }, KNOWN_PROPERTIES);
      const urlParams = window.RUM_PARAMS ? `?${new URLSearchParams(window.RUM_PARAMS).toString()}` : '';
      const {
        href: url,
        origin
      } = new URL(`.rum/${weight}${urlParams.length > 1 ? urlParams : ''}`, sampleRUM.collectBaseURL);
      if (window.location.origin === origin) {
        const headers = {
          type: 'application/json'
        };
        navigator.sendBeacon(url, new Blob([body], headers));
      } else {
        navigator.sendBeacon(url, body);
      }
      console.debug(`ping:${checkpoint}`, data);
    }
  }
  function processQueue() {
    while (queue && queue.length) {
      const ck = queue.shift();
      trackCheckpoint(...ck);
    }
  }
  function addNavigationTracking() {
    const navigate = (source, type, perfEntry) => {
      const payload = {
        source: source && urlSanitizers.path(source),
        target: document.visibilityState
      };
      if (document.prerendering) {
        document.addEventListener('prerenderingchange', () => {
          payload.target = 'prerendered';
          sampleRUM('navigate', payload);
        }, {
          once: true
        });
        if (type === 'navigate') {
          sampleRUM('prerender', payload);
        }
      } else if (type === 'reload' || source === window.location.href) {
        sampleRUM('reload', payload);
      } else if (type && type !== 'navigate') {
        sampleRUM(type, payload);
      } else if (source && window.location.origin === new URL(source).origin) {
        sampleRUM('navigate', payload);
      } else {
        sampleRUM('enter', payload);
      }
      loadPlugin('redirect', {
        ...PLUGIN_PARAMS,
        perfEntry
      });
    };
    const processed = new Set();
    new PerformanceObserver(list => list.getEntries().filter(({
      type
    }) => !processed.has(type) && processed.add(type)).map(e => navigate(window.hlx.referrer || document.referrer, e.type, e))).observe({
      type: 'navigation',
      buffered: true
    });
  }
  function addLoadResourceTracking() {
    const obs = new PerformanceObserver(list => {
      try {
        const entries = list.getEntries();
        entries.filter(e => !e.responseStatus || e.responseStatus < 400).filter(e => window.location.hostname === new URL(e.name).hostname || fflags.has('allresources')).filter(e => {
          const {
            pathname,
            hostname
          } = new URL(e.name);
          const extMatch = pathname.match(hostname !== window.location.hostname ? '.*(\\.html$|\\.json|\\.js|graphql|api)' : '.*(\\.plain\\.html$|\\.json|graphql|api)');
          const isDropIn = fflags.has('allresources') && (pathname.includes('__dropins__/storefront-') || pathname.includes('scripts/dropins/storefront-'));
          const isImage = fflags.has('allresources') && pathname.match(/\.(png|jpe?g|svg)$/i);
          return extMatch || isDropIn || isImage;
        }).forEach(e => {
          sampleRUM('loadresource', {
            source: e.name,
            target: Math.round(e.duration)
          });
        });
        entries.filter(e => e.responseStatus >= 400).filter(e => !new URL(e.name).pathname.match('.*(/\\.rum/1[0-9]{0,3})')).forEach(e => {
          sampleRUM('missingresource', {
            source: e.name,
            target: e.responseStatus
          });
        });
      } catch (error) {}
    });
    obs.observe({
      type: 'resource',
      buffered: true
    });
  }
  function activateBlocksMO() {
    if (!blocksMO || blocksMO.active) {
      return;
    }
    blocksMO.active = true;
    blocksMO.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-block-status']
    });
  }
  function activateMediaMO() {
    if (!mediaMO || mediaMO.active) {
      return;
    }
    mediaMO.active = true;
    mediaMO.observe(document.body, {
      subtree: true,
      attributes: false,
      childList: true
    });
  }
  function addViewBlockTracking(el) {
    const blockObs = getIntersectionObserver('viewblock');
    if (blockObs) {
      const blocks = el.getAttribute('data-block-status') ? [el] : el.querySelectorAll('div[data-block-status="loaded"]');
      blocks.forEach(b => blockObs.observe(b));
    }
  }
  const observedMedia = new Set();
  function addViewMediaTracking(parent) {
    const mediaObs = getIntersectionObserver('viewmedia');
    if (mediaObs) {
      parent.querySelectorAll('img, video, audio, iframe').forEach(m => {
        if (!observedMedia.has(m)) {
          observedMedia.add(m);
          mediaObs.observe(m);
        }
      });
    }
  }
  function addObserver(ck, fn, block) {
    return DEFAULT_TRACKING_EVENTS.includes(ck) && fn(block);
  }
  function blocksMCB(mutations) {
    mutations.filter(m => m.type === 'attributes' && m.attributeName === 'data-block-status').filter(m => m.target.dataset.blockStatus === 'loaded').forEach(m => {
      addObserver('form', el => loadPlugins(p => p.isBlockDependent, {
        ...PLUGIN_PARAMS,
        context: el
      }), m.target);
      addObserver('viewblock', addViewBlockTracking, m.target);
    });
  }
  function mediaMCB(mutations) {
    mutations.forEach(m => {
      addObserver('viewmedia', addViewMediaTracking, m.target);
    });
  }
  function addTrackingFromConfig() {
    activateBlocksMO();
    activateMediaMO();
    document.addEventListener('click', event => {
      if (event.optelHandled) {
        return;
      }
      sampleRUM('click', {
        target: targetSelector(event.target),
        source: sourceSelector(event.target),
        ...untrustedClickPayload(event)
      });
    });
    addNavigationTracking();
    addLoadResourceTracking();
    addViewBlockTracking(document.body);
    addViewMediaTracking(document.body);
    loadPlugins();
    const target = navigator.language;
    const source = document.documentElement.lang;
    sampleRUM('language', {
      source,
      target
    });
  }
  function initEnhancer() {
    try {
      if (sampleRUM) {
        addTrackingFromConfig();
        window.hlx.rum.collector = trackCheckpoint;
        processQueue();
      }
    } catch (error) {}
  }
  initEnhancer();

})();
//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiaW5kZXgubWFwLmpzIiwic291cmNlcyI6WyIuLi9tb2R1bGVzL2ZmbGFncy5qcyIsIi4uL21vZHVsZXMvZGVmYXVsdHMuanMiLCIuLi9tb2R1bGVzL3V0aWxzLmpzIiwiLi4vbW9kdWxlcy9kb20uanMiLCIuLi9tb2R1bGVzL2NvbnNlbnQuanMiLCIuLi9tb2R1bGVzL2luZGV4LmpzIl0sInNvdXJjZXNDb250ZW50IjpbIi8qXG4gKiBDb3B5cmlnaHQgMjAyNCBBZG9iZS4gQWxsIHJpZ2h0cyByZXNlcnZlZC5cbiAqIFRoaXMgZmlsZSBpcyBsaWNlbnNlZCB0byB5b3UgdW5kZXIgdGhlIEFwYWNoZSBMaWNlbnNlLCBWZXJzaW9uIDIuMCAodGhlIFwiTGljZW5zZVwiKTtcbiAqIHlvdSBtYXkgbm90IHVzZSB0aGlzIGZpbGUgZXhjZXB0IGluIGNvbXBsaWFuY2Ugd2l0aCB0aGUgTGljZW5zZS4gWW91IG1heSBvYnRhaW4gYSBjb3B5XG4gKiBvZiB0aGUgTGljZW5zZSBhdCBodHRwOi8vd3d3LmFwYWNoZS5vcmcvbGljZW5zZXMvTElDRU5TRS0yLjBcbiAqXG4gKiBVbmxlc3MgcmVxdWlyZWQgYnkgYXBwbGljYWJsZSBsYXcgb3IgYWdyZWVkIHRvIGluIHdyaXRpbmcsIHNvZnR3YXJlIGRpc3RyaWJ1dGVkIHVuZGVyXG4gKiB0aGUgTGljZW5zZSBpcyBkaXN0cmlidXRlZCBvbiBhbiBcIkFTIElTXCIgQkFTSVMsIFdJVEhPVVQgV0FSUkFOVElFUyBPUiBSRVBSRVNFTlRBVElPTlNcbiAqIE9GIEFOWSBLSU5ELCBlaXRoZXIgZXhwcmVzcyBvciBpbXBsaWVkLiBTZWUgdGhlIExpY2Vuc2UgZm9yIHRoZSBzcGVjaWZpYyBsYW5ndWFnZVxuICogZ292ZXJuaW5nIHBlcm1pc3Npb25zIGFuZCBsaW1pdGF0aW9ucyB1bmRlciB0aGUgTGljZW5zZS5cbiAqL1xuY29uc3QgaCA9IChzLCBhKSA9PiBbLi4uc10ucmVkdWNlKChwLCBjKSA9PiBwICsgYy5jaGFyQ29kZUF0KDApLCBhKSAlIDEzNzE7XG5cbmV4cG9ydCBjb25zdCBmZmxhZ3MgPSB7XG4gIGhhczogKGYpID0+IGZmbGFnc1tmXS5pbmNsdWRlcyhoKHdpbmRvdy5vcmlnaW4sIDEpKSB8fCAvbG9jYWxob3N0Ly50ZXN0KHdpbmRvdy5vcmlnaW4pLFxuICBlbmFibGVkOiAoZiwgYykgPT4gZmZsYWdzLmhhcyhmKSAmJiBjKCksXG4gIGRpc2FibGVkOiAoZiwgYykgPT4gIWZmbGFncy5oYXMoZikgJiYgYygpLFxuICBlYWdlcmN3djogWzY4M10sXG4gIGV4YW1wbGU6IFs1NDMsIDc3MCwgMTEzNl0sXG4gIGFsbHJlc291cmNlczogWzU0MywgMTEzOSwgMzM5XSxcbiAgYTExeTogWzU1NywgNzgxLCA4OTcsIDk1NSwgOTU5XSxcbiAgc29mdG5hdjogWzI3M10sXG59O1xuIiwiLypcbiAqIENvcHlyaWdodCAyMDI0IEFkb2JlLiBBbGwgcmlnaHRzIHJlc2VydmVkLlxuICogVGhpcyBmaWxlIGlzIGxpY2Vuc2VkIHRvIHlvdSB1bmRlciB0aGUgQXBhY2hlIExpY2Vuc2UsIFZlcnNpb24gMi4wICh0aGUgXCJMaWNlbnNlXCIpO1xuICogeW91IG1heSBub3QgdXNlIHRoaXMgZmlsZSBleGNlcHQgaW4gY29tcGxpYW5jZSB3aXRoIHRoZSBMaWNlbnNlLiBZb3UgbWF5IG9idGFpbiBhIGNvcHlcbiAqIG9mIHRoZSBMaWNlbnNlIGF0IGh0dHA6Ly93d3cuYXBhY2hlLm9yZy9saWNlbnNlcy9MSUNFTlNFLTIuMFxuICpcbiAqIFVubGVzcyByZXF1aXJlZCBieSBhcHBsaWNhYmxlIGxhdyBvciBhZ3JlZWQgdG8gaW4gd3JpdGluZywgc29mdHdhcmUgZGlzdHJpYnV0ZWQgdW5kZXJcbiAqIHRoZSBMaWNlbnNlIGlzIGRpc3RyaWJ1dGVkIG9uIGFuIFwiQVMgSVNcIiBCQVNJUywgV0lUSE9VVCBXQVJSQU5USUVTIE9SIFJFUFJFU0VOVEFUSU9OU1xuICogT0YgQU5ZIEtJTkQsIGVpdGhlciBleHByZXNzIG9yIGltcGxpZWQuIFNlZSB0aGUgTGljZW5zZSBmb3IgdGhlIHNwZWNpZmljIGxhbmd1YWdlXG4gKiBnb3Zlcm5pbmcgcGVybWlzc2lvbnMgYW5kIGxpbWl0YXRpb25zIHVuZGVyIHRoZSBMaWNlbnNlLlxuICovXG5pbXBvcnQgeyBmZmxhZ3MgfSBmcm9tICcuL2ZmbGFncy5qcyc7XG5cbmV4cG9ydCBjb25zdCBLTk9XTl9QUk9QRVJUSUVTID0gWyd3ZWlnaHQnLCAnaWQnLCAncmVmZXJlcicsICdjaGVja3BvaW50JywgJ3QnLCAnc291cmNlJywgJ3RhcmdldCcsICdjd3YnLCAnQ0xTJywgJ0ZJRCcsICdMQ1AnLCAnSU5QJywgJ1RURkInLCAndWEnXTtcbmV4cG9ydCBjb25zdCBERUZBVUxUX1RSQUNLSU5HX0VWRU5UUyA9IFsnY2xpY2snLCAnY3d2JywgJ2Zvcm0nLCAndmlld2Jsb2NrJywgJ3ZpZXdtZWRpYScsICdsb2FkcmVzb3VyY2UnLCAndXRtJywgJ3BhaWQnLCAnZW1haWwnLCAnY29uc2VudCddO1xuZmZsYWdzLmVuYWJsZWQoJ2V4YW1wbGUnLCAoKSA9PiBERUZBVUxUX1RSQUNLSU5HX0VWRU5UUy5wdXNoKCdleGFtcGxlJykpO1xuIiwiLypcbiAqIENvcHlyaWdodCAyMDI0IEFkb2JlLiBBbGwgcmlnaHRzIHJlc2VydmVkLlxuICogVGhpcyBmaWxlIGlzIGxpY2Vuc2VkIHRvIHlvdSB1bmRlciB0aGUgQXBhY2hlIExpY2Vuc2UsIFZlcnNpb24gMi4wICh0aGUgXCJMaWNlbnNlXCIpO1xuICogeW91IG1heSBub3QgdXNlIHRoaXMgZmlsZSBleGNlcHQgaW4gY29tcGxpYW5jZSB3aXRoIHRoZSBMaWNlbnNlLiBZb3UgbWF5IG9idGFpbiBhIGNvcHlcbiAqIG9mIHRoZSBMaWNlbnNlIGF0IGh0dHA6Ly93d3cuYXBhY2hlLm9yZy9saWNlbnNlcy9MSUNFTlNFLTIuMFxuICpcbiAqIFVubGVzcyByZXF1aXJlZCBieSBhcHBsaWNhYmxlIGxhdyBvciBhZ3JlZWQgdG8gaW4gd3JpdGluZywgc29mdHdhcmUgZGlzdHJpYnV0ZWQgdW5kZXJcbiAqIHRoZSBMaWNlbnNlIGlzIGRpc3RyaWJ1dGVkIG9uIGFuIFwiQVMgSVNcIiBCQVNJUywgV0lUSE9VVCBXQVJSQU5USUVTIE9SIFJFUFJFU0VOVEFUSU9OU1xuICogT0YgQU5ZIEtJTkQsIGVpdGhlciBleHByZXNzIG9yIGltcGxpZWQuIFNlZSB0aGUgTGljZW5zZSBmb3IgdGhlIHNwZWNpZmljIGxhbmd1YWdlXG4gKiBnb3Zlcm5pbmcgcGVybWlzc2lvbnMgYW5kIGxpbWl0YXRpb25zIHVuZGVyIHRoZSBMaWNlbnNlLlxuICovXG5cbmNvbnN0IHsgaHJlZiB9ID0gd2luZG93LmxvY2F0aW9uO1xuXG5leHBvcnQgY29uc3QgdXJsU2FuaXRpemVycyA9IHtcbiAgLyoqXG4gICAqIFJldHVybnMgdGhlIGZ1bGwgdXJsLlxuICAgKiBJZiBubyB1cmwgaXMgcHJvdmlkZWQsIGl0IGRlZmF1bHRzIHRvIHdpbmRvdy5sb2NhdGlvbi5ocmVmLlxuICAgKiBAcGFyYW0ge3N0cmluZ30gdXJsIChkZWZhdWx0OiB3aW5kb3cubG9jYXRpb24uaHJlZikgVGhlIHVybCB0byBzYW5pdGl6ZVxuICAgKiBAcmV0dXJucyB7c3RyaW5nfSBUaGUgc2FuaXRpemVkIHVybFxuICAgKi9cbiAgZnVsbDogKHVybCA9IGhyZWYpID0+IG5ldyBVUkwodXJsKS50b1N0cmluZygpLFxuICAvKipcbiAgICogUmV0dXJucyB0aGUgb3JpZ2luIG9mIHRoZSBwcm92aWRlZCB1cmwuXG4gICAqIElmIG5vIHVybCBpcyBwcm92aWRlZCwgaXQgZGVmYXVsdHMgdG8gd2luZG93LmxvY2F0aW9uLmhyZWYuXG4gICAqIEBwYXJhbSB7c3RyaW5nfSB1cmwgKGRlZmF1bHQ6IHdpbmRvdy5sb2NhdGlvbi5ocmVmKSBUaGUgdXJsIHRvIHNhbml0aXplXG4gICAqIEByZXR1cm5zIHtzdHJpbmd9IFRoZSBzYW5pdGl6ZWQgdXJsXG4gICAqL1xuICBvcmlnaW46ICh1cmwgPSBocmVmKSA9PiBuZXcgVVJMKHVybCkub3JpZ2luLFxuICAvKipcbiAgICogUmV0dXJucyB0aGUgc2FuaXRpemVkIHVybDogdGhlIG9yaWdpbiBhbmQgdGhlIHBhdGggKG5vIHF1ZXJ5IHBhcmFtcyBvciBoYXNoKVxuICAgKiBJZiBubyB1cmwgaXMgcHJvdmlkZWQsIGl0IGRlZmF1bHRzIHRvIHdpbmRvdy5sb2NhdGlvbi5ocmVmLlxuICAgKiBAcGFyYW0ge3N0cmluZ30gdXJsIChkZWZhdWx0OiB3aW5kb3cubG9jYXRpb24uaHJlZikgVGhlIHVybCB0byBzYW5pdGl6ZVxuICAgKiBAcmV0dXJucyB7c3RyaW5nfSBUaGUgc2FuaXRpemVkIHVybFxuICAgKi9cbiAgcGF0aDogKHVybCA9IGhyZWYpID0+IHtcbiAgICBjb25zdCB1ID0gbmV3IFVSTCh1cmwpO1xuICAgIHJldHVybiBgJHt1Lm9yaWdpbn0ke3UucGF0aG5hbWV9YDtcbiAgfSxcbn07XG4iLCIvKlxuICogQ29weXJpZ2h0IDIwMjQgQWRvYmUuIEFsbCByaWdodHMgcmVzZXJ2ZWQuXG4gKiBUaGlzIGZpbGUgaXMgbGljZW5zZWQgdG8geW91IHVuZGVyIHRoZSBBcGFjaGUgTGljZW5zZSwgVmVyc2lvbiAyLjAgKHRoZSBcIkxpY2Vuc2VcIik7XG4gKiB5b3UgbWF5IG5vdCB1c2UgdGhpcyBmaWxlIGV4Y2VwdCBpbiBjb21wbGlhbmNlIHdpdGggdGhlIExpY2Vuc2UuIFlvdSBtYXkgb2J0YWluIGEgY29weVxuICogb2YgdGhlIExpY2Vuc2UgYXQgaHR0cDovL3d3dy5hcGFjaGUub3JnL2xpY2Vuc2VzL0xJQ0VOU0UtMi4wXG4gKlxuICogVW5sZXNzIHJlcXVpcmVkIGJ5IGFwcGxpY2FibGUgbGF3IG9yIGFncmVlZCB0byBpbiB3cml0aW5nLCBzb2Z0d2FyZSBkaXN0cmlidXRlZCB1bmRlclxuICogdGhlIExpY2Vuc2UgaXMgZGlzdHJpYnV0ZWQgb24gYW4gXCJBUyBJU1wiIEJBU0lTLCBXSVRIT1VUIFdBUlJBTlRJRVMgT1IgUkVQUkVTRU5UQVRJT05TXG4gKiBPRiBBTlkgS0lORCwgZWl0aGVyIGV4cHJlc3Mgb3IgaW1wbGllZC4gU2VlIHRoZSBMaWNlbnNlIGZvciB0aGUgc3BlY2lmaWMgbGFuZ3VhZ2VcbiAqIGdvdmVybmluZyBwZXJtaXNzaW9ucyBhbmQgbGltaXRhdGlvbnMgdW5kZXIgdGhlIExpY2Vuc2UuXG4gKi9cbmV4cG9ydCBjb25zdCBnZXRUYXJnZXRWYWx1ZSA9IChlbCkgPT4gZWwuZ2V0QXR0cmlidXRlKCdkYXRhLXJ1bS10YXJnZXQnKSB8fCBlbC5nZXRBdHRyaWJ1dGUoJ2hyZWYnKVxuICB8fCBlbC5jdXJyZW50U3JjIHx8IGVsLmdldEF0dHJpYnV0ZSgnc3JjJykgfHwgZWwuZGF0YXNldC5hY3Rpb24gfHwgZWwuYWN0aW9uO1xuXG5leHBvcnQgY29uc3QgdGFyZ2V0U2VsZWN0b3IgPSAoZWwpID0+IHtcbiAgdHJ5IHtcbiAgICBpZiAoIWVsKSB7XG4gICAgICByZXR1cm4gdW5kZWZpbmVkO1xuICAgIH1cbiAgICBsZXQgdiA9IGdldFRhcmdldFZhbHVlKGVsKTtcbiAgICBpZiAoIXYgJiYgZWwudGFnTmFtZSAhPT0gJ0EnICYmIGVsLmNsb3Nlc3QoJ2EnKSkge1xuICAgICAgdiA9IGdldFRhcmdldFZhbHVlKGVsLmNsb3Nlc3QoJ2EnKSk7XG4gICAgfVxuICAgIGlmICh2ICYmICF2LnN0YXJ0c1dpdGgoJ2h0dHBzOi8vJykpIHtcbiAgICAgIC8vIHJlc29sdmUgcmVsYXRpdmUgbGlua3NcbiAgICAgIHYgPSBuZXcgVVJMKHYsIHdpbmRvdy5sb2NhdGlvbikuaHJlZjtcbiAgICB9XG4gICAgcmV0dXJuIHY7XG4gICAgLyogYzggaWdub3JlIG5leHQgMyAqL1xuICB9IGNhdGNoIChlcnJvcikge1xuICAgIHJldHVybiBudWxsO1xuICB9XG59O1xuXG5leHBvcnQgY29uc3QgdW50cnVzdGVkQ2xpY2tQYXlsb2FkID0gKGV2ZW50KSA9PiB7XG4gIGlmIChldmVudCAmJiBldmVudC5pc1RydXN0ZWQgPT09IGZhbHNlKSB7XG4gICAgY29uc3QgdWEgPSBuYXZpZ2F0b3IudXNlckFnZW50O1xuICAgIHJldHVybiB7IHVhOiB1YS5pbmNsdWRlcygnK2h0dHAnKSA/IHVhIDogYCR7dWF9ICtodHRwOi8vZXZlbnQudW50cnVzdGVkYCB9O1xuICB9XG4gIHJldHVybiB7fTtcbn07XG5cbmZ1bmN0aW9uIHdhbGsoZWwsIGNoZWNrKSB7XG4gIGlmICghZWwgfHwgZWwgPT09IGRvY3VtZW50LmJvZHkgfHwgZWwgPT09IGRvY3VtZW50LmRvY3VtZW50RWxlbWVudCkge1xuICAgIHJldHVybiB1bmRlZmluZWQ7XG4gIH1cblxuICByZXR1cm4gY2hlY2soZWwpIHx8IHdhbGsoZWwucGFyZW50RWxlbWVudCB8fCAoZWwucGFyZW50Tm9kZSAmJiBlbC5wYXJlbnROb2RlLmhvc3QpLCBjaGVjayk7XG59XG5cbmZ1bmN0aW9uIGlzRGlhbG9nKGVsKSB7XG4gIGNvbnN0IGNzID0gd2luZG93LmdldENvbXB1dGVkU3R5bGUoZWwpO1xuICByZXR1cm4gZWwudGFnTmFtZSA9PT0gJ0RJQUxPRydcbiAgICB8fCBbJ2RpYWxvZycsICdhbGVydGRpYWxvZyddLmZpbmQoKHIpID0+IGVsLmdldEF0dHJpYnV0ZSgncm9sZScpID09PSByKVxuICAgIHx8IGVsLmdldEF0dHJpYnV0ZSgnYXJpYS1tb2RhbCcpID09PSAndHJ1ZSdcbiAgICB8fCAoY3MgJiYgY3MucG9zaXRpb24gPT09ICdmaXhlZCcgJiYgY3MuekluZGV4ID4gMTAwKTtcbn1cblxuZnVuY3Rpb24gaXNCdXR0b24oZWwpIHtcbiAgaWYgKGVsLnRhZ05hbWUgPT09ICdCVVRUT04nIHx8IChlbC50YWdOYW1lID09PSAnSU5QVVQnICYmIGVsLmdldEF0dHJpYnV0ZSgndHlwZScpID09PSAnYnV0dG9uJykpIHtcbiAgICByZXR1cm4gdHJ1ZTtcbiAgfVxuICBpZiAoZWwudGFnTmFtZSA9PT0gJ0EnKSB7XG4gICAgcmV0dXJuIEFycmF5LmZyb20oZWwuY2xhc3NMaXN0KS5zb21lKChjbHMpID0+IGNscy5tYXRjaCgvYnV0dG9ufGN0YS8pKTtcbiAgfVxuICByZXR1cm4gZWwuZ2V0QXR0cmlidXRlKCdyb2xlJykgPT09ICdidXR0b24nO1xufVxuXG5mdW5jdGlvbiBzcmNDb250ZXh0KGVsKSB7XG4gIGNvbnN0IGZvcm0gPSBlbC5jbG9zZXN0KCdmb3JtJyk7XG4gIGlmIChmb3JtKSB7XG4gICAgY29uc3QgaWQgPSBmb3JtLmdldEF0dHJpYnV0ZSgnaWQnKTtcbiAgICBpZiAoaWQpIHtcbiAgICAgIHJldHVybiBgZm9ybSMke0NTUy5lc2NhcGUoaWQpfWA7XG4gICAgfVxuICAgIHJldHVybiBgZm9ybSR7Zm9ybS5jbGFzc0xpc3QubGVuZ3RoID4gMCA/IGAuJHtDU1MuZXNjYXBlKGZvcm0uY2xhc3NMaXN0WzBdKX1gIDogJyd9YDtcbiAgfVxuICBjb25zdCBibG9jayA9IGVsLmNsb3Nlc3QoJy5ibG9ja1tkYXRhLWJsb2NrLW5hbWVdJyk7XG4gIHJldHVybiAoKGJsb2NrICYmIGAuJHtibG9jay5nZXRBdHRyaWJ1dGUoJ2RhdGEtYmxvY2stbmFtZScpfWApXG4gICAgfHwgKHdhbGsoZWwsIGlzRGlhbG9nKSAmJiAnZGlhbG9nJylcbiAgICB8fCAod2FsayhlbCwgKGUpID0+IGUudGFnTmFtZSAmJiBlLnRhZ05hbWUuaW5jbHVkZXMoJy0nKSAmJiBlLnRhZ05hbWUudG9Mb3dlckNhc2UoKSkpXG4gICAgfHwgWyduYXYnLCAnaGVhZGVyJywgJ2Zvb3RlcicsICdhc2lkZSddLmZpbmQoKHQpID0+IGVsLmNsb3Nlc3QodCkpXG4gICAgfHwgd2FsayhlbCwgKGUpID0+IGUuaWQgJiYgYCMke0NTUy5lc2NhcGUoZS5pZCl9YCkpO1xufVxuXG5mdW5jdGlvbiBzcmNFbGVtZW50KGVsKSB7XG4gIGNvbnN0IGYgPSBlbC5jbG9zZXN0KCdmb3JtJyk7XG4gIGlmIChmICYmIEFycmF5LmZyb20oZi5lbGVtZW50cykuaW5jbHVkZXMoZWwpKSB7XG4gICAgcmV0dXJuIChlbC50YWdOYW1lLnRvTG93ZXJDYXNlKClcbiAgICAgICsgKFsnSU5QVVQnLCAnQlVUVE9OJ10uaW5jbHVkZXMoZWwudGFnTmFtZSlcbiAgICAgICAgPyBgW3R5cGU9JyR7ZWwuZ2V0QXR0cmlidXRlKCd0eXBlJykgfHwgJyd9J11gXG4gICAgICAgIDogJycpKTtcbiAgfVxuICByZXR1cm4gKHdhbGsoZWwsIGlzQnV0dG9uKSAmJiAnYnV0dG9uJylcbiAgICB8fCAoZWwudGFnTmFtZS50b0xvd2VyQ2FzZSgpLm1hdGNoKC9eKGF8aW1nfHZpZGVvfGZvcm0pJC8pICYmIGVsLnRhZ05hbWUudG9Mb3dlckNhc2UoKSk7XG59XG5cbmZ1bmN0aW9uIHNyY0lkKGVsKSB7XG4gIHJldHVybiAoZWwuaWQgJiYgYCMke0NTUy5lc2NhcGUoZWwuaWQpfWApXG4gICAgfHwgKGVsLmdldEF0dHJpYnV0ZSgnZGF0YS1ibG9jay1uYW1lJykgJiYgYC4ke2VsLmdldEF0dHJpYnV0ZSgnZGF0YS1ibG9jay1uYW1lJyl9YClcbiAgICB8fCAoZWwuY2xhc3NMaXN0Lmxlbmd0aCA+IDAgJiYgYC4ke0NTUy5lc2NhcGUoZWwuY2xhc3NMaXN0WzBdKX1gKTtcbn1cblxuZXhwb3J0IGNvbnN0IHNvdXJjZVNlbGVjdG9yID0gKGVsKSA9PiB7XG4gIHRyeSB7XG4gICAgaWYgKCFlbCB8fCBlbCA9PT0gZG9jdW1lbnQuYm9keSB8fCBlbCA9PT0gZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50KSB7XG4gICAgICByZXR1cm4gdW5kZWZpbmVkO1xuICAgIH1cbiAgICBpZiAoZWwuZ2V0QXR0cmlidXRlKCdkYXRhLXJ1bS1zb3VyY2UnKSkge1xuICAgICAgcmV0dXJuIGVsLmdldEF0dHJpYnV0ZSgnZGF0YS1ydW0tc291cmNlJyk7XG4gICAgfVxuICAgIGNvbnN0IGN0eCA9IHNyY0NvbnRleHQoZWwucGFyZW50RWxlbWVudCkgfHwgJyc7XG4gICAgY29uc3QgbmFtZSA9IHNyY0VsZW1lbnQoZWwpIHx8ICcnO1xuICAgIGNvbnN0IGlkID0gc3JjSWQoZWwpIHx8ICcnO1xuICAgIHJldHVybiBgJHtjdHh9ICR7bmFtZX0ke2lkfWAudHJpbSgpIHx8IGBcIiR7ZWwudGV4dENvbnRlbnQuc3Vic3RyaW5nKDAsIDEwKX1cImA7XG4gICAgLyogYzggaWdub3JlIG5leHQgMyAqL1xuICB9IGNhdGNoIChlcnJvcikge1xuICAgIHJldHVybiBudWxsO1xuICB9XG59O1xuIiwiLypcbiAqIENvcHlyaWdodCAyMDI2IEFkb2JlLiBBbGwgcmlnaHRzIHJlc2VydmVkLlxuICogVGhpcyBmaWxlIGlzIGxpY2Vuc2VkIHRvIHlvdSB1bmRlciB0aGUgQXBhY2hlIExpY2Vuc2UsIFZlcnNpb24gMi4wICh0aGUgXCJMaWNlbnNlXCIpO1xuICogeW91IG1heSBub3QgdXNlIHRoaXMgZmlsZSBleGNlcHQgaW4gY29tcGxpYW5jZSB3aXRoIHRoZSBMaWNlbnNlLiBZb3UgbWF5IG9idGFpbiBhIGNvcHlcbiAqIG9mIHRoZSBMaWNlbnNlIGF0IGh0dHA6Ly93d3cuYXBhY2hlLm9yZy9saWNlbnNlcy9MSUNFTlNFLTIuMFxuICpcbiAqIFVubGVzcyByZXF1aXJlZCBieSBhcHBsaWNhYmxlIGxhdyBvciBhZ3JlZWQgdG8gaW4gd3JpdGluZywgc29mdHdhcmUgZGlzdHJpYnV0ZWQgdW5kZXJcbiAqIHRoZSBMaWNlbnNlIGlzIGRpc3RyaWJ1dGVkIG9uIGFuIFwiQVMgSVNcIiBCQVNJUywgV0lUSE9VVCBXQVJSQU5USUVTIE9SIFJFUFJFU0VOVEFUSU9OU1xuICogT0YgQU5ZIEtJTkQsIGVpdGhlciBleHByZXNzIG9yIGltcGxpZWQuIFNlZSB0aGUgTGljZW5zZSBmb3IgdGhlIHNwZWNpZmljIGxhbmd1YWdlXG4gKiBnb3Zlcm5pbmcgcGVybWlzc2lvbnMgYW5kIGxpbWl0YXRpb25zIHVuZGVyIHRoZSBMaWNlbnNlLlxuICovXG5cbi8vIFJlYWQgb25seSB0aGUgcmVxdWVzdGVkIHZhbHVlLiBTdG9yYWdlIGNhbiBiZSB1bmF2YWlsYWJsZSBpbiBzYW5kYm94ZWQgZG9jdW1lbnRzLlxuZXhwb3J0IGZ1bmN0aW9uIGdldENvb2tpZShuYW1lKSB7XG4gIHRyeSB7XG4gICAgY29uc3QgbWF0Y2hlcyA9IGRvY3VtZW50LmNvb2tpZS5zcGxpdCgnOycpLm1hcCgoYykgPT4gYy50cmltKCkpXG4gICAgICAuZmlsdGVyKChjKSA9PiBjLnN0YXJ0c1dpdGgoYCR7bmFtZX09YCkpO1xuICAgIGlmICghbWF0Y2hlcy5sZW5ndGgpIHtcbiAgICAgIHJldHVybiB1bmRlZmluZWQ7XG4gICAgfVxuICAgIC8vIG51bGwgZGlzdGluZ3Vpc2hlcyBhbiBhbWJpZ3VvdXMgY29va2llIGZyb20gYW4gYWJzZW50IG9uZSAodW5kZWZpbmVkKS5cbiAgICByZXR1cm4gbWF0Y2hlcy5sZW5ndGggPT09IDEgPyBtYXRjaGVzWzBdLnNsaWNlKG5hbWUubGVuZ3RoICsgMSkgOiBudWxsO1xuICB9IGNhdGNoIHtcbiAgICByZXR1cm4gdW5kZWZpbmVkO1xuICB9XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBnZXRMb2NhbFN0b3JhZ2UobmFtZSkge1xuICB0cnkge1xuICAgIHJldHVybiB3aW5kb3cubG9jYWxTdG9yYWdlLmdldEl0ZW0obmFtZSk7XG4gIH0gY2F0Y2gge1xuICAgIHJldHVybiBudWxsO1xuICB9XG59XG5cbi8vIFJlcXVpcmVkIGNhdGVnb3JpZXMgbXVzdCBiZSByZW1vdmVkIGJ5IHRoZSBwcm92aWRlciBiZWZvcmUgY2FsbGluZyB0aGlzIGhlbHBlci5cbi8vIEluY29tcGxldGUsIGFtYmlndW91cyBvciBlbXB0eSBzZXRzIG11c3Qgbm90IGJlY29tZSBhIGdyYW50IG9yIGEgcmVqZWN0aW9uLlxuZXhwb3J0IGZ1bmN0aW9uIGNsYXNzaWZ5Q29uc2VudChjaG9pY2VzKSB7XG4gIGlmICghY2hvaWNlcy5sZW5ndGggfHwgY2hvaWNlcy5sZW5ndGggPiA2NCB8fCBjaG9pY2VzLnNvbWUoKHYpID0+IHR5cGVvZiB2ICE9PSAnYm9vbGVhbicpKSB7XG4gICAgcmV0dXJuIHVuZGVmaW5lZDtcbiAgfVxuICBpZiAoY2hvaWNlcy5ldmVyeShCb29sZWFuKSkge1xuICAgIHJldHVybiAnZ3JhbnRlZCc7XG4gIH1cbiAgaWYgKGNob2ljZXMuc29tZShCb29sZWFuKSkge1xuICAgIHJldHVybiAnY3VzdG9taXplZCc7XG4gIH1cbiAgcmV0dXJuICdyZWplY3RlZCc7XG59XG4iLCIvKlxuICogQ29weXJpZ2h0IDIwMjQgQWRvYmUuIEFsbCByaWdodHMgcmVzZXJ2ZWQuXG4gKiBUaGlzIGZpbGUgaXMgbGljZW5zZWQgdG8geW91IHVuZGVyIHRoZSBBcGFjaGUgTGljZW5zZSwgVmVyc2lvbiAyLjAgKHRoZSBcIkxpY2Vuc2VcIik7XG4gKiB5b3UgbWF5IG5vdCB1c2UgdGhpcyBmaWxlIGV4Y2VwdCBpbiBjb21wbGlhbmNlIHdpdGggdGhlIExpY2Vuc2UuIFlvdSBtYXkgb2J0YWluIGEgY29weVxuICogb2YgdGhlIExpY2Vuc2UgYXQgaHR0cDovL3d3dy5hcGFjaGUub3JnL2xpY2Vuc2VzL0xJQ0VOU0UtMi4wXG4gKlxuICogVW5sZXNzIHJlcXVpcmVkIGJ5IGFwcGxpY2FibGUgbGF3IG9yIGFncmVlZCB0byBpbiB3cml0aW5nLCBzb2Z0d2FyZSBkaXN0cmlidXRlZCB1bmRlclxuICogdGhlIExpY2Vuc2UgaXMgZGlzdHJpYnV0ZWQgb24gYW4gXCJBUyBJU1wiIEJBU0lTLCBXSVRIT1VUIFdBUlJBTlRJRVMgT1IgUkVQUkVTRU5UQVRJT05TXG4gKiBPRiBBTlkgS0lORCwgZWl0aGVyIGV4cHJlc3Mgb3IgaW1wbGllZC4gU2VlIHRoZSBMaWNlbnNlIGZvciB0aGUgc3BlY2lmaWMgbGFuZ3VhZ2VcbiAqIGdvdmVybmluZyBwZXJtaXNzaW9ucyBhbmQgbGltaXRhdGlvbnMgdW5kZXIgdGhlIExpY2Vuc2UuXG4gKi9cbi8qIGVzbGludC1lbnYgYnJvd3NlciAqL1xuXG5pbXBvcnQgeyBLTk9XTl9QUk9QRVJUSUVTLCBERUZBVUxUX1RSQUNLSU5HX0VWRU5UUyB9IGZyb20gJy4vZGVmYXVsdHMuanMnO1xuaW1wb3J0IHsgdXJsU2FuaXRpemVycyB9IGZyb20gJy4vdXRpbHMuanMnO1xuaW1wb3J0IHsgdGFyZ2V0U2VsZWN0b3IsIHNvdXJjZVNlbGVjdG9yLCB1bnRydXN0ZWRDbGlja1BheWxvYWQgfSBmcm9tICcuL2RvbS5qcyc7XG5pbXBvcnQgeyBmZmxhZ3MgfSBmcm9tICcuL2ZmbGFncy5qcyc7XG5pbXBvcnQgeyBnZXRDb29raWUsIGdldExvY2FsU3RvcmFnZSB9IGZyb20gJy4vY29uc2VudC5qcyc7XG5cbmNvbnN0IHsgc2FtcGxlUlVNLCBxdWV1ZSwgaXNTZWxlY3RlZCB9ID0gKHdpbmRvdy5obHggJiYgd2luZG93LmhseC5ydW0pID8gd2luZG93LmhseC5ydW1cbiAgLyogYzggaWdub3JlIG5leHQgKi8gOiB7fTtcblxuY29uc3QgY3JlYXRlTU8gPSAoY2IpID0+ICh3aW5kb3cuTXV0YXRpb25PYnNlcnZlciA/IG5ldyBNdXRhdGlvbk9ic2VydmVyKGNiKVxuLyogYzggaWdub3JlIG5leHQgKi8gOiB7fSk7XG5cbi8vIGJsb2NrcyAmIG1lZGlhIG11dGF0aW9uIG9ic2VydmVyc1xuLy8gZXNsaW50LWRpc2FibGUtbmV4dC1saW5lIG5vLXVzZS1iZWZvcmUtZGVmaW5lXG5jb25zdCBbYmxvY2tzTU8sIG1lZGlhTU9dID0gW2Jsb2Nrc01DQiwgbWVkaWFNQ0JdLm1hcChjcmVhdGVNTyk7XG5cbi8vIENoZWNrIGZvciB0aGUgcHJlc2VuY2Ugb2YgYSBnaXZlbiBjb29raWVcbmNvbnN0IGhhc0Nvb2tpZSA9IChrZXkpID0+IGdldENvb2tpZShrZXkpICE9PSB1bmRlZmluZWQ7XG5cbi8vIFNldCB0aGUgYmFzZSBwYXRoIGZvciB0aGUgcGx1Z2luc1xuY29uc3QgcGx1Z2luQmFzZSA9IG5ldyBVUkwoZG9jdW1lbnQuY3VycmVudFNjcmlwdC5zcmMpLmhyZWYucmVwbGFjZSgvaW5kZXgoXFwubWFwKT9cXC5qcy8sICdwbHVnaW5zJyk7XG5cbmNvbnN0IENPTlNFTlRfUFJPVklERVJTID0gW1xuICB7XG4gICAgbmFtZTogJ29uZXRydXN0JyxcbiAgICBkZXRlY3Q6ICgpID0+IFsnT3B0YW5vbkFsZXJ0Qm94Q2xvc2VkJywgJ09wdGFub25Db25zZW50J10uc29tZShoYXNDb29raWUpIHx8IGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3IoJyNvbmV0cnVzdC1iYW5uZXItc2RrLCAjb25ldHJ1c3QtcGMtc2RrJyksXG4gIH0sXG4gIHtcbiAgICBuYW1lOiAndHJ1c3RhcmMnLFxuICAgIGRldGVjdDogKCkgPT4gWydub3RpY2VfZ2Rwcl9wcmVmcycsICdub3RpY2VfcHJlZmVyZW5jZXMnXS5zb21lKGhhc0Nvb2tpZSkgfHwgZG9jdW1lbnQucXVlcnlTZWxlY3RvcignI3RydXN0ZS1jb25zZW50LXRyYWNrJyksXG4gIH0sXG4gIHtcbiAgICBuYW1lOiAndXNlcmNlbnRyaWNzJyxcbiAgICBkZXRlY3Q6ICgpID0+IGdldExvY2FsU3RvcmFnZSgndWNfZ2NtJykgfHwgaGFzQ29va2llKCd1Y19jb25zZW50X3N0YXR1c19lc3NlbnRpYWwnKSB8fCBkb2N1bWVudC5xdWVyeVNlbGVjdG9yKCcjdXNlcmNlbnRyaWNzLXJvb3QnKSxcbiAgfSxcbl07XG5cbmNvbnN0IGdldENvbnNlbnQgPSAoKSA9PiBDT05TRU5UX1BST1ZJREVSUy5maW5kKCh7IGRldGVjdCB9KSA9PiBkZXRlY3QoKSk7XG5jb25zdCBib2R5Q2hpbGRNTyA9IHtcbiAgdGFyZ2V0OiBkb2N1bWVudC5ib2R5LFxuICBvcHRpb25zOiB7IGF0dHJpYnV0ZXM6IGZhbHNlLCBjaGlsZExpc3Q6IHRydWUsIHN1YnRyZWU6IGZhbHNlIH0sXG59O1xuXG5jb25zdCBQTFVHSU5TID0ge1xuICBjd3Y6IGAke3BsdWdpbkJhc2V9L2N3di5qc2AsXG4gIGExMXk6IGAke3BsdWdpbkJhc2V9L2ExMXkuanNgLFxuICAvLyBJbnRlcmFjdGl2ZSBlbGVtZW50c1xuICBmb3JtOiB7XG4gICAgdXJsOiBgJHtwbHVnaW5CYXNlfS9mb3JtLmpzYCxcbiAgICAvLyBsb29rcyBvbmx5IGF0IHRoZSBhZGRlZCBub2RlcywgaWYgdGhlcmUgYXJlIGFueTogdGhpcyBydW5zIG9uIGV2ZXJ5IGNoYW5nZSBvZiB0aGUgcGFnZVxuICAgIHdoZW46ICh7IGFkZGVkID0gW2RvY3VtZW50LmJvZHldIH0pID0+IGFkZGVkXG4gICAgICAuc29tZSgobikgPT4gbi5tYXRjaGVzICYmIChuLm1hdGNoZXMoJ2Zvcm0nKSB8fCBuLnF1ZXJ5U2VsZWN0b3IoJ2Zvcm0nKSkpLFxuICAgIC8vIHdhdGNoZXMgdGhlIHdob2xlIHBhZ2UgdW50aWwgdGhlIGZpcnN0IGZvcm0gaXMgYWRkZWQsIHNvIGl0IGlzbid0IGJsb2NrIGRlcGVuZGVudFxuICAgIG1vUGFyYW1zOiB7IHRhcmdldDogZG9jdW1lbnQuYm9keSwgb3B0aW9uczogeyBjaGlsZExpc3Q6IHRydWUsIHN1YnRyZWU6IHRydWUgfSB9LFxuICB9LFxuICByZWRpcmVjdDoge1xuICAgIHVybDogYCR7cGx1Z2luQmFzZX0vcmVkaXJlY3QuanNgLFxuICAgIHdoZW46ICh7IHBlcmZFbnRyeTogcGUsIHVybFBhcmFtZXRlcnM6IHVzcCB9KSA9PiAoXG4gICAgICBwZSAmJiAodXNwLmdldCgncmVkaXJlY3RfZnJvbScpIHx8IHBlLnJlZGlyZWN0Q291bnQgPiAwIHx8IHBlLmZldGNoU3RhcnQgPiA1MClcbiAgICApLFxuICB9LFxuICB2aWRlbzogeyB1cmw6IGAke3BsdWdpbkJhc2V9L3ZpZGVvLmpzYCwgd2hlbjogKCkgPT4gZG9jdW1lbnQucXVlcnlTZWxlY3RvcigndmlkZW8nKSwgaXNCbG9ja0RlcGVuZGVudDogdHJ1ZSB9LFxuICB3ZWJjb21wb25lbnQ6IHtcbiAgICB1cmw6IGAke3BsdWdpbkJhc2V9L3dlYmNvbXBvbmVudC5qc2AsXG4gICAgd2hlbjogKCkgPT4gWy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJyonKV0uc29tZSgoZWwpID0+IGVsLnRhZ05hbWUgJiYgZWwudGFnTmFtZS5pbmNsdWRlcygnLScpKSxcbiAgICBpc0Jsb2NrRGVwZW5kZW50OiB0cnVlLFxuICB9LFxuICBzb2Z0bmF2OiB7IHVybDogYCR7cGx1Z2luQmFzZX0vc29mdG5hdi5qc2AsIHdoZW46ICh7IGZmbGFnczogZiB9KSA9PiBmLmhhcygnc29mdG5hdicpIH0sXG4gIC8vIE1hcnRlY2hcbiAgbWFydGVjaDogeyB1cmw6IGAke3BsdWdpbkJhc2V9L21hcnRlY2guanNgLCB3aGVuOiAoeyB1cmxQYXJhbWV0ZXJzIH0pID0+IHVybFBhcmFtZXRlcnMuc2l6ZSA+IDAgfSxcbiAgY29uc2VudDoge1xuICAgIHdoZW46ICgpID0+IGdldENvbnNlbnQoKSxcbiAgICBpc0Jsb2NrRGVwZW5kZW50OiB0cnVlLFxuICAgIG1vUGFyYW1zOiBib2R5Q2hpbGRNTyxcbiAgfSxcbiAgLy8gdGVzdDogYnJva2VuLXBsdWdpblxufTtcblxuY29uc3QgTUFYX0VWID0gMTAyMztcblxuY29uc3Qgdm1EZWR1cGUgPSBuZXcgU2V0KCk7XG5cbmZ1bmN0aW9uIGdldEludGVyc2VjdGlvbk9ic2VydmVyKGNoZWNrcG9pbnQpIHtcbiAgLyogYzggaWdub3JlIG5leHQgMyAqL1xuICBpZiAoIXdpbmRvdy5JbnRlcnNlY3Rpb25PYnNlcnZlcikge1xuICAgIHJldHVybiBudWxsO1xuICB9XG4gIGNvbnN0IG9icyA9IG5ldyBJbnRlcnNlY3Rpb25PYnNlcnZlcigoZW50cmllcykgPT4ge1xuICAgIHRyeSB7XG4gICAgICBlbnRyaWVzXG4gICAgICAgIC5maWx0ZXIoKGUpID0+IGUuaXNJbnRlcnNlY3RpbmcpXG4gICAgICAgIC5mb3JFYWNoKChlKSA9PiB7XG4gICAgICAgICAgb2JzLnVub2JzZXJ2ZShlLnRhcmdldCk7IC8vIG9ic2VydmUgb25seSBvbmNlXG4gICAgICAgICAgY29uc3QgdGFyZ2V0ID0gdGFyZ2V0U2VsZWN0b3IoZS50YXJnZXQpO1xuICAgICAgICAgIGNvbnN0IHNvdXJjZSA9IHNvdXJjZVNlbGVjdG9yKGUudGFyZ2V0KTtcbiAgICAgICAgICBpZiAoY2hlY2twb2ludCA9PT0gJ3ZpZXdtZWRpYScpIHtcbiAgICAgICAgICAgIGNvbnN0IGtleSA9IGAke3NvdXJjZX1cXDAke3RhcmdldH1gO1xuICAgICAgICAgICAgaWYgKHZtRGVkdXBlLmhhcyhrZXkpKSB7XG4gICAgICAgICAgICAgIHJldHVybjtcbiAgICAgICAgICAgIH1cbiAgICAgICAgICAgIGlmICh2bURlZHVwZS5zaXplIDwgTUFYX0VWKSB7XG4gICAgICAgICAgICAgIHZtRGVkdXBlLmFkZChrZXkpO1xuICAgICAgICAgICAgfVxuICAgICAgICAgIH1cbiAgICAgICAgICBzYW1wbGVSVU0oY2hlY2twb2ludCwgeyB0YXJnZXQsIHNvdXJjZSB9KTtcbiAgICAgICAgfSk7XG4gICAgICAvKiBjOCBpZ25vcmUgbmV4dCAzICovXG4gICAgfSBjYXRjaCAoZXJyb3IpIHtcbiAgICAgIC8vIHNvbWV0aGluZyB3ZW50IHdyb25nXG4gICAgfVxuICB9KTtcbiAgcmV0dXJuIG9icztcbn1cblxuY29uc3QgUExVR0lOX1BBUkFNUyA9IHtcbiAgY29udGV4dDogZG9jdW1lbnQuYm9keSxcbiAgZmZsYWdzLFxuICBzYW1wbGVSVU0sXG4gIHNvdXJjZVNlbGVjdG9yLFxuICB0YXJnZXRTZWxlY3RvcixcbiAgdW50cnVzdGVkQ2xpY2tQYXlsb2FkLFxuICBnZXRJbnRlcnNlY3Rpb25PYnNlcnZlcixcbiAgY3JlYXRlTU8sXG59O1xuXG5jb25zdCBwbHVnaW5DYWNoZSA9IG5ldyBNYXAoKTtcblxuZnVuY3Rpb24gbG9hZFBsdWdpbihrZXksIHBhcmFtcykge1xuICBjb25zdCBwbHVnaW4gPSBQTFVHSU5TW2tleV07XG4gIGNvbnN0IHVzcCA9IG5ldyBVUkxTZWFyY2hQYXJhbXMod2luZG93LmxvY2F0aW9uLnNlYXJjaCk7XG4gIGlmICghcGx1Z2luQ2FjaGUuaGFzKGtleSkgJiYgcGx1Z2luLndoZW4gJiYgIXBsdWdpbi53aGVuKHsgLi4ucGFyYW1zLCB1cmxQYXJhbWV0ZXJzOiB1c3AgfSkpIHtcbiAgICBpZiAocGx1Z2luLm1vUGFyYW1zICYmICFwbHVnaW4uaXNCZWluZ09ic2VydmVkKSB7XG4gICAgICAvLyBlc2xpbnQtZGlzYWJsZS1uZXh0LWxpbmUgbm8tdXNlLWJlZm9yZS1kZWZpbmVcbiAgICAgIGNyZWF0ZVBsdWdpbk1PKGtleSwgcGFyYW1zLCB1c3ApO1xuICAgIH1cbiAgICByZXR1cm4gbnVsbDtcbiAgfVxuICBpZiAoa2V5ID09PSAnY29uc2VudCcpIHtcbiAgICBwbHVnaW4udXJsID0gYCR7cGx1Z2luQmFzZX0vJHtnZXRDb25zZW50KCkubmFtZX0uanNgO1xuICB9XG5cbiAgaWYgKCFwbHVnaW5DYWNoZS5oYXMoa2V5KSkge1xuICAgIHBsdWdpbkNhY2hlLnNldChrZXksIGltcG9ydChgJHtwbHVnaW4udXJsIHx8IHBsdWdpbn1gKSk7XG4gIH1cblxuICByZXR1cm4gcGx1Z2luQ2FjaGUuZ2V0KGtleSlcbiAgICAudGhlbigocCkgPT4gKHAuZGVmYXVsdCAmJiBwLmRlZmF1bHQocGFyYW1zKSkgfHwgKHR5cGVvZiBwID09PSAnZnVuY3Rpb24nICYmIHAocGFyYW1zKSkpXG4gICAgLmNhdGNoKCgpID0+IHsgLyogc2lsZW50IHBsdWdpbiBlcnJvciBjYXRjaGluZyAqLyB9KTtcbn1cblxuZnVuY3Rpb24gbG9hZFBsdWdpbnMoZmlsdGVyID0gKCkgPT4gdHJ1ZSwgcGFyYW1zID0gUExVR0lOX1BBUkFNUykge1xuICBPYmplY3QuZW50cmllcyhQTFVHSU5TKVxuICAgIC5maWx0ZXIoKFssIHBsdWdpbl0pID0+IGZpbHRlcihwbHVnaW4pKVxuICAgIC5tYXAoKFtrZXldKSA9PiBsb2FkUGx1Z2luKGtleSwgcGFyYW1zKSk7XG59XG5cbmZ1bmN0aW9uIGNyZWF0ZVBsdWdpbk1PKGtleSwgcGFyYW1zLCB1c3ApIHtcbiAgY29uc3QgcGx1Z2luID0gUExVR0lOU1trZXldO1xuICBjb25zdCBvYnMgPSBjcmVhdGVNTygobXV0YXRpb25zKSA9PiB7XG4gICAgY29uc3QgYWRkZWQgPSBtdXRhdGlvbnMuZmxhdE1hcCgobSkgPT4gWy4uLm0uYWRkZWROb2Rlc10pO1xuICAgIGlmIChwbHVnaW4ud2hlbih7IHVybFBhcmFtZXRlcnM6IHVzcCwgYWRkZWQgfSkpIHtcbiAgICAgIHBsdWdpbi5pc0JlaW5nT2JzZXJ2ZWQgPSBmYWxzZTtcbiAgICAgIG9icy5kaXNjb25uZWN0KCk7XG4gICAgICBsb2FkUGx1Z2luKGtleSwgcGFyYW1zKTtcbiAgICB9XG4gIH0pO1xuXG4gIGlmIChvYnMgaW5zdGFuY2VvZiBNdXRhdGlvbk9ic2VydmVyKSB7XG4gICAgcGx1Z2luLmlzQmVpbmdPYnNlcnZlZCA9IHRydWU7XG4gICAgb2JzLm9ic2VydmUoXG4gICAgICBwbHVnaW4ubW9QYXJhbXMudGFyZ2V0LFxuICAgICAgcGx1Z2luLm1vUGFyYW1zLm9wdGlvbnMsXG4gICAgKTtcbiAgfVxufVxuXG4vKipcbiAqIE1heGltdW0gbnVtYmVyIG9mIGV2ZW50cy4gVGhlIGZpcnN0IGNhbGwgd2lsbCBiZSBtYWRlIGJ5IHJ1bS1qcyxcbiAqIGxlYXZpbmcgTUFYX0VWIGZvciB0aGUgZW5oYW5jZXIgdG8gdHJhY2tcbiAqL1xubGV0IG1heEV2ZW50cyA9IE1BWF9FVjtcblxuZnVuY3Rpb24gdHJhY2tDaGVja3BvaW50KGNoZWNrcG9pbnQsIGRhdGEsIHQpIHtcbiAgY29uc3QgeyB3ZWlnaHQsIGlkIH0gPSB3aW5kb3cuaGx4LnJ1bTtcbiAgaWYgKGlzU2VsZWN0ZWQgJiYgbWF4RXZlbnRzKSB7XG4gICAgbWF4RXZlbnRzIC09IDE7XG4gICAgLy8gZXNsaW50LWRpc2FibGUtbmV4dC1saW5lIG9iamVjdC1jdXJseS1uZXdsaW5lLCBtYXgtbGVuXG4gICAgY29uc3QgYm9keSA9IEpTT04uc3RyaW5naWZ5KHsgd2VpZ2h0LCBpZCwgcmVmZXJlcjogdXJsU2FuaXRpemVyc1t3aW5kb3cuaGx4LlJVTV9NQVNLX1VSTCB8fCAncGF0aCddKCksIGNoZWNrcG9pbnQsIHQsIC4uLmRhdGEgfSwgS05PV05fUFJPUEVSVElFUyk7XG4gICAgY29uc3QgdXJsUGFyYW1zID0gd2luZG93LlJVTV9QQVJBTVMgPyBgPyR7bmV3IFVSTFNlYXJjaFBhcmFtcyh3aW5kb3cuUlVNX1BBUkFNUykudG9TdHJpbmcoKX1gIDogJyc7XG4gICAgY29uc3QgeyBocmVmOiB1cmwsIG9yaWdpbiB9ID0gbmV3IFVSTChgLnJ1bS8ke3dlaWdodH0ke3VybFBhcmFtcy5sZW5ndGggPiAxID8gdXJsUGFyYW1zIDogJyd9YCwgc2FtcGxlUlVNLmNvbGxlY3RCYXNlVVJMKTtcbiAgICBpZiAod2luZG93LmxvY2F0aW9uLm9yaWdpbiA9PT0gb3JpZ2luKSB7XG4gICAgICBjb25zdCBoZWFkZXJzID0geyB0eXBlOiAnYXBwbGljYXRpb24vanNvbicgfTtcbiAgICAgIG5hdmlnYXRvci5zZW5kQmVhY29uKHVybCwgbmV3IEJsb2IoW2JvZHldLCBoZWFkZXJzKSk7XG4gICAgICAvKiBjOCBpZ25vcmUgbmV4dCAzICovXG4gICAgfSBlbHNlIHtcbiAgICAgIG5hdmlnYXRvci5zZW5kQmVhY29uKHVybCwgYm9keSk7XG4gICAgfVxuICAgIC8vIGVzbGludC1kaXNhYmxlLW5leHQtbGluZSBuby1jb25zb2xlXG4gICAgY29uc29sZS5kZWJ1ZyhgcGluZzoke2NoZWNrcG9pbnR9YCwgZGF0YSk7XG4gIH1cbn1cblxuZnVuY3Rpb24gcHJvY2Vzc1F1ZXVlKCkge1xuICB3aGlsZSAocXVldWUgJiYgcXVldWUubGVuZ3RoKSB7XG4gICAgY29uc3QgY2sgPSBxdWV1ZS5zaGlmdCgpO1xuICAgIHRyYWNrQ2hlY2twb2ludCguLi5jayk7XG4gIH1cbn1cblxuZnVuY3Rpb24gYWRkTmF2aWdhdGlvblRyYWNraW5nKCkge1xuICAvLyBlbnRlciBjaGVja3BvaW50IHdoZW4gcmVmZXJyZXIgaXMgbm90IHRoZSBjdXJyZW50IHBhZ2UgdXJsXG4gIGNvbnN0IG5hdmlnYXRlID0gKHNvdXJjZSwgdHlwZSwgcGVyZkVudHJ5KSA9PiB7XG4gICAgLy8gZXNsaW50LWRpc2FibGUtbmV4dC1saW5lIG9iamVjdC1jdXJseS1uZXdsaW5lLCBtYXgtbGVuXG4gICAgY29uc3QgcGF5bG9hZCA9IHsgc291cmNlOiBzb3VyY2UgJiYgdXJsU2FuaXRpemVycy5wYXRoKHNvdXJjZSksIHRhcmdldDogZG9jdW1lbnQudmlzaWJpbGl0eVN0YXRlIH07XG4gICAgLyogYzggaWdub3JlIG5leHQgMTMgKi9cbiAgICAvLyBwcmVyZW5kZXJpbmcgY2Fubm90IGJlIHRlc3RlZCB5ZXQgd2l0aCBoZWFkbGVzcyBicm93c2Vyc1xuICAgIGlmIChkb2N1bWVudC5wcmVyZW5kZXJpbmcpIHtcbiAgICAgIC8vIGxpc3RlbiBmb3IgXCJhY3RpdmF0aW9uXCIgb2YgdGhlIGN1cnJlbnQgcHJlLXJlbmRlcmVkIHBhZ2VcbiAgICAgIGRvY3VtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ3ByZXJlbmRlcmluZ2NoYW5nZScsICgpID0+IHtcbiAgICAgICAgLy8gcHJlLXJlbmRlcmVkIHBhZ2UgaXMgbm93IFwiYWN0aXZhdGVkXCJcbiAgICAgICAgcGF5bG9hZC50YXJnZXQgPSAncHJlcmVuZGVyZWQnO1xuICAgICAgICBzYW1wbGVSVU0oJ25hdmlnYXRlJywgcGF5bG9hZCk7IC8vIHByZXJlbmRlcmVkIG5hdmlnYXRpb25cbiAgICAgIH0sIHtcbiAgICAgICAgb25jZTogdHJ1ZSxcbiAgICAgIH0pO1xuICAgICAgaWYgKHR5cGUgPT09ICduYXZpZ2F0ZScpIHtcbiAgICAgICAgc2FtcGxlUlVNKCdwcmVyZW5kZXInLCBwYXlsb2FkKTsgLy8gcHJlcmVuZGVyaW5nIHBhZ2VcbiAgICAgIH1cbiAgICB9IGVsc2UgaWYgKHR5cGUgPT09ICdyZWxvYWQnIHx8IHNvdXJjZSA9PT0gd2luZG93LmxvY2F0aW9uLmhyZWYpIHtcbiAgICAgIHNhbXBsZVJVTSgncmVsb2FkJywgcGF5bG9hZCk7XG4gICAgfSBlbHNlIGlmICh0eXBlICYmIHR5cGUgIT09ICduYXZpZ2F0ZScpIHtcbiAgICAgIHNhbXBsZVJVTSh0eXBlLCBwYXlsb2FkKTsgLy8gYmFjaywgZm9yd2FyZCwgcHJlcmVuZGVyLCBldGMuXG4gICAgfSBlbHNlIGlmIChzb3VyY2UgJiYgd2luZG93LmxvY2F0aW9uLm9yaWdpbiA9PT0gbmV3IFVSTChzb3VyY2UpLm9yaWdpbikge1xuICAgICAgc2FtcGxlUlVNKCduYXZpZ2F0ZScsIHBheWxvYWQpOyAvLyBpbnRlcm5hbCBuYXZpZ2F0aW9uXG4gICAgfSBlbHNlIHtcbiAgICAgIHNhbXBsZVJVTSgnZW50ZXInLCBwYXlsb2FkKTsgLy8gZW50ZXIgc2l0ZVxuICAgIH1cbiAgICBsb2FkUGx1Z2luKCdyZWRpcmVjdCcsIHsgLi4uUExVR0lOX1BBUkFNUywgcGVyZkVudHJ5IH0pO1xuICB9O1xuICBjb25zdCBwcm9jZXNzZWQgPSBuZXcgU2V0KCk7IC8vIGF2b2lkIHByb2Nlc3NpbmcgZHVwbGljYXRlIHR5cGVzXG4gIG5ldyBQZXJmb3JtYW5jZU9ic2VydmVyKChsaXN0KSA9PiBsaXN0XG4gICAgLmdldEVudHJpZXMoKVxuICAgIC8vIG1hcmsgdGhlIHR5cGUgcmlnaHQgaGVyZSwgYXMgb25lIGJhdGNoIGNhbiBjb250YWluIHRoZSBzYW1lIG5hdmlnYXRpb24gdHdpY2VcbiAgICAuZmlsdGVyKCh7IHR5cGUgfSkgPT4gIXByb2Nlc3NlZC5oYXModHlwZSkgJiYgcHJvY2Vzc2VkLmFkZCh0eXBlKSlcbiAgICAubWFwKChlKSA9PiBuYXZpZ2F0ZShcbiAgICAgIHdpbmRvdy5obHgucmVmZXJyZXIgfHwgZG9jdW1lbnQucmVmZXJyZXIsXG4gICAgICBlLnR5cGUsXG4gICAgICBlLFxuICAgICkpKS5vYnNlcnZlKHsgdHlwZTogJ25hdmlnYXRpb24nLCBidWZmZXJlZDogdHJ1ZSB9KTtcbn1cblxuZnVuY3Rpb24gYWRkTG9hZFJlc291cmNlVHJhY2tpbmcoKSB7XG4gIGNvbnN0IG9icyA9IG5ldyBQZXJmb3JtYW5jZU9ic2VydmVyKChsaXN0KSA9PiB7XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IGVudHJpZXMgPSBsaXN0LmdldEVudHJpZXMoKTtcbiAgICAgIGVudHJpZXNcbiAgICAgICAgLmZpbHRlcigoZSkgPT4gIWUucmVzcG9uc2VTdGF0dXMgfHwgZS5yZXNwb25zZVN0YXR1cyA8IDQwMClcbiAgICAgICAgLmZpbHRlcigoZSkgPT4gd2luZG93LmxvY2F0aW9uLmhvc3RuYW1lID09PSBuZXcgVVJMKGUubmFtZSkuaG9zdG5hbWUgfHwgZmZsYWdzLmhhcygnYWxscmVzb3VyY2VzJykpXG4gICAgICAgIC5maWx0ZXIoKGUpID0+IHtcbiAgICAgICAgICBjb25zdCB7IHBhdGhuYW1lLCBob3N0bmFtZSB9ID0gbmV3IFVSTChlLm5hbWUpO1xuICAgICAgICAgIGNvbnN0IGV4dE1hdGNoID0gcGF0aG5hbWUubWF0Y2goXG4gICAgICAgICAgICBob3N0bmFtZSAhPT0gd2luZG93LmxvY2F0aW9uLmhvc3RuYW1lXG4gICAgICAgICAgICAgID8gJy4qKFxcXFwuaHRtbCR8XFxcXC5qc29ufFxcXFwuanN8Z3JhcGhxbHxhcGkpJ1xuICAgICAgICAgICAgICA6ICcuKihcXFxcLnBsYWluXFxcXC5odG1sJHxcXFxcLmpzb258Z3JhcGhxbHxhcGkpJyxcbiAgICAgICAgICApO1xuICAgICAgICAgIGNvbnN0IGlzRHJvcEluID0gZmZsYWdzLmhhcygnYWxscmVzb3VyY2VzJykgJiYgKHBhdGhuYW1lLmluY2x1ZGVzKCdfX2Ryb3BpbnNfXy9zdG9yZWZyb250LScpIHx8IHBhdGhuYW1lLmluY2x1ZGVzKCdzY3JpcHRzL2Ryb3BpbnMvc3RvcmVmcm9udC0nKSk7XG4gICAgICAgICAgY29uc3QgaXNJbWFnZSA9IGZmbGFncy5oYXMoJ2FsbHJlc291cmNlcycpICYmIHBhdGhuYW1lLm1hdGNoKC9cXC4ocG5nfGpwZT9nfHN2ZykkL2kpO1xuICAgICAgICAgIHJldHVybiBleHRNYXRjaCB8fCBpc0Ryb3BJbiB8fCBpc0ltYWdlO1xuICAgICAgICB9KVxuICAgICAgICAuZm9yRWFjaCgoZSkgPT4ge1xuICAgICAgICAgIHNhbXBsZVJVTSgnbG9hZHJlc291cmNlJywgeyBzb3VyY2U6IGUubmFtZSwgdGFyZ2V0OiBNYXRoLnJvdW5kKGUuZHVyYXRpb24pIH0pO1xuICAgICAgICB9KTtcbiAgICAgIGVudHJpZXNcbiAgICAgICAgLmZpbHRlcigoZSkgPT4gZS5yZXNwb25zZVN0YXR1cyA+PSA0MDApXG4gICAgICAgIC5maWx0ZXIoKGUpID0+ICEobmV3IFVSTChlLm5hbWUpLnBhdGhuYW1lLm1hdGNoKCcuKigvXFxcXC5ydW0vMVswLTldezAsM30pJykpKVxuICAgICAgICAuZm9yRWFjaCgoZSkgPT4ge1xuICAgICAgICAgIHNhbXBsZVJVTSgnbWlzc2luZ3Jlc291cmNlJywgeyBzb3VyY2U6IGUubmFtZSwgdGFyZ2V0OiBlLnJlc3BvbnNlU3RhdHVzIH0pO1xuICAgICAgICB9KTtcbiAgICAgIC8qIGM4IGlnbm9yZSBuZXh0IDMgKi9cbiAgICB9IGNhdGNoIChlcnJvcikge1xuICAgICAgLy8gc29tZXRoaW5nIHdlbnQgd3JvbmdcbiAgICB9XG4gIH0pO1xuICBvYnMub2JzZXJ2ZSh7IHR5cGU6ICdyZXNvdXJjZScsIGJ1ZmZlcmVkOiB0cnVlIH0pO1xufVxuXG4vLyBhY3RpdmF0ZSBibG9ja3MgbXV0YXRpb24gb2JzZXJ2ZXJcbmZ1bmN0aW9uIGFjdGl2YXRlQmxvY2tzTU8oKSB7XG4gIGlmICghYmxvY2tzTU8gfHwgYmxvY2tzTU8uYWN0aXZlKSB7XG4gICAgcmV0dXJuO1xuICB9XG4gIGJsb2Nrc01PLmFjdGl2ZSA9IHRydWU7XG4gIGJsb2Nrc01PLm9ic2VydmUoXG4gICAgZG9jdW1lbnQuYm9keSxcbiAgICAvLyBlc2xpbnQtZGlzYWJsZS1uZXh0LWxpbmUgb2JqZWN0LWN1cmx5LW5ld2xpbmVcbiAgICB7IHN1YnRyZWU6IHRydWUsIGF0dHJpYnV0ZXM6IHRydWUsIGF0dHJpYnV0ZUZpbHRlcjogWydkYXRhLWJsb2NrLXN0YXR1cyddIH0sXG4gICk7XG59XG5cbi8vIGFjdGl2YXRlIG1lZGlhIG11dGF0aW9uIG9ic2VydmVyXG5mdW5jdGlvbiBhY3RpdmF0ZU1lZGlhTU8oKSB7XG4gIGlmICghbWVkaWFNTyB8fCBtZWRpYU1PLmFjdGl2ZSkge1xuICAgIHJldHVybjtcbiAgfVxuICBtZWRpYU1PLmFjdGl2ZSA9IHRydWU7XG4gIG1lZGlhTU8ub2JzZXJ2ZShcbiAgICBkb2N1bWVudC5ib2R5LFxuICAgIC8vIGVzbGludC1kaXNhYmxlLW5leHQtbGluZSBvYmplY3QtY3VybHktbmV3bGluZVxuICAgIHsgc3VidHJlZTogdHJ1ZSwgYXR0cmlidXRlczogZmFsc2UsIGNoaWxkTGlzdDogdHJ1ZSB9LFxuICApO1xufVxuXG5mdW5jdGlvbiBhZGRWaWV3QmxvY2tUcmFja2luZyhlbCkge1xuICBjb25zdCBibG9ja09icyA9IGdldEludGVyc2VjdGlvbk9ic2VydmVyKCd2aWV3YmxvY2snKTtcbiAgaWYgKGJsb2NrT2JzKSB7XG4gICAgY29uc3QgYmxvY2tzID0gZWwuZ2V0QXR0cmlidXRlKCdkYXRhLWJsb2NrLXN0YXR1cycpID8gW2VsXSA6IGVsLnF1ZXJ5U2VsZWN0b3JBbGwoJ2RpdltkYXRhLWJsb2NrLXN0YXR1cz1cImxvYWRlZFwiXScpO1xuICAgIGJsb2Nrcy5mb3JFYWNoKChiKSA9PiBibG9ja09icy5vYnNlcnZlKGIpKTtcbiAgfVxufVxuXG5jb25zdCBvYnNlcnZlZE1lZGlhID0gbmV3IFNldCgpO1xuZnVuY3Rpb24gYWRkVmlld01lZGlhVHJhY2tpbmcocGFyZW50KSB7XG4gIGNvbnN0IG1lZGlhT2JzID0gZ2V0SW50ZXJzZWN0aW9uT2JzZXJ2ZXIoJ3ZpZXdtZWRpYScpO1xuICBpZiAobWVkaWFPYnMpIHtcbiAgICBwYXJlbnQucXVlcnlTZWxlY3RvckFsbCgnaW1nLCB2aWRlbywgYXVkaW8sIGlmcmFtZScpLmZvckVhY2goKG0pID0+IHtcbiAgICAgIGlmICghb2JzZXJ2ZWRNZWRpYS5oYXMobSkpIHtcbiAgICAgICAgb2JzZXJ2ZWRNZWRpYS5hZGQobSk7XG4gICAgICAgIG1lZGlhT2JzLm9ic2VydmUobSk7XG4gICAgICB9XG4gICAgfSk7XG4gIH1cbn1cblxuZnVuY3Rpb24gYWRkT2JzZXJ2ZXIoY2ssIGZuLCBibG9jaykge1xuICByZXR1cm4gREVGQVVMVF9UUkFDS0lOR19FVkVOVFMuaW5jbHVkZXMoY2spICYmIGZuKGJsb2NrKTtcbn1cblxuLy8gYmxvY2tzIG11dGF0aW9uIG9ic2VydmVyIGNhbGxiYWNrXG5mdW5jdGlvbiBibG9ja3NNQ0IobXV0YXRpb25zKSB7XG4gIC8vIGJsb2NrIHNwZWNpZmljIG11dGF0aW9uc1xuICBtdXRhdGlvbnNcbiAgICAuZmlsdGVyKChtKSA9PiBtLnR5cGUgPT09ICdhdHRyaWJ1dGVzJyAmJiBtLmF0dHJpYnV0ZU5hbWUgPT09ICdkYXRhLWJsb2NrLXN0YXR1cycpXG4gICAgLmZpbHRlcigobSkgPT4gbS50YXJnZXQuZGF0YXNldC5ibG9ja1N0YXR1cyA9PT0gJ2xvYWRlZCcpXG4gICAgLmZvckVhY2goKG0pID0+IHtcbiAgICAgIGFkZE9ic2VydmVyKCdmb3JtJywgKGVsKSA9PiBsb2FkUGx1Z2lucygocCkgPT4gcC5pc0Jsb2NrRGVwZW5kZW50LCB7IC4uLlBMVUdJTl9QQVJBTVMsIGNvbnRleHQ6IGVsIH0pLCBtLnRhcmdldCk7XG4gICAgICBhZGRPYnNlcnZlcigndmlld2Jsb2NrJywgYWRkVmlld0Jsb2NrVHJhY2tpbmcsIG0udGFyZ2V0KTtcbiAgICB9KTtcbn1cblxuLy8gbWVkaWEgbXV0YXRpb24gb2JzZXJ2ZXIgY2FsbGJhY2tcbmZ1bmN0aW9uIG1lZGlhTUNCKG11dGF0aW9ucykge1xuICAvLyBtZWRpYSBtdXRhdGlvbnNcbiAgbXV0YXRpb25zXG4gICAgLmZvckVhY2goKG0pID0+IHtcbiAgICAgIGFkZE9ic2VydmVyKCd2aWV3bWVkaWEnLCBhZGRWaWV3TWVkaWFUcmFja2luZywgbS50YXJnZXQpO1xuICAgIH0pO1xufVxuXG5mdW5jdGlvbiBhZGRUcmFja2luZ0Zyb21Db25maWcoKSB7XG4gIGFjdGl2YXRlQmxvY2tzTU8oKTtcbiAgYWN0aXZhdGVNZWRpYU1PKCk7XG5cbiAgZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoZXZlbnQpID0+IHtcbiAgICBpZiAoZXZlbnQub3B0ZWxIYW5kbGVkKSB7XG4gICAgICByZXR1cm47XG4gICAgfVxuICAgIC8vIGVzbGludC1kaXNhYmxlLW5leHQtbGluZSBtYXgtbGVuXG4gICAgc2FtcGxlUlVNKCdjbGljaycsIHsgdGFyZ2V0OiB0YXJnZXRTZWxlY3RvcihldmVudC50YXJnZXQpLCBzb3VyY2U6IHNvdXJjZVNlbGVjdG9yKGV2ZW50LnRhcmdldCksIC4uLnVudHJ1c3RlZENsaWNrUGF5bG9hZChldmVudCkgfSk7XG4gIH0pO1xuXG4gIC8vIENvcmUgdHJhY2tpbmdcbiAgYWRkTmF2aWdhdGlvblRyYWNraW5nKCk7XG4gIGFkZExvYWRSZXNvdXJjZVRyYWNraW5nKCk7XG4gIGFkZFZpZXdCbG9ja1RyYWNraW5nKGRvY3VtZW50LmJvZHkpO1xuICBhZGRWaWV3TWVkaWFUcmFja2luZyhkb2N1bWVudC5ib2R5KTtcblxuICAvLyBUcmFja2luZyBleHRlbnNpb25zXG4gIGxvYWRQbHVnaW5zKCk7XG5cbiAgY29uc3QgdGFyZ2V0ID0gbmF2aWdhdG9yLmxhbmd1YWdlO1xuICBjb25zdCBzb3VyY2UgPSBkb2N1bWVudC5kb2N1bWVudEVsZW1lbnQubGFuZztcbiAgc2FtcGxlUlVNKCdsYW5ndWFnZScsIHsgc291cmNlLCB0YXJnZXQgfSk7XG59XG5cbmZ1bmN0aW9uIGluaXRFbmhhbmNlcigpIHtcbiAgdHJ5IHtcbiAgICBpZiAoc2FtcGxlUlVNKSB7XG4gICAgICBhZGRUcmFja2luZ0Zyb21Db25maWcoKTtcbiAgICAgIHdpbmRvdy5obHgucnVtLmNvbGxlY3RvciA9IHRyYWNrQ2hlY2twb2ludDtcbiAgICAgIHByb2Nlc3NRdWV1ZSgpO1xuICAgIH1cbiAgLyogYzggaWdub3JlIG5leHQgMyAqL1xuICB9IGNhdGNoIChlcnJvcikge1xuICAgIC8vIHNvbWV0aGluZyB3ZW50IHdyb25nXG4gIH1cbn1cblxuaW5pdEVuaGFuY2VyKCk7XG4iXSwibmFtZXMiOlsiaCIsInMiLCJhIiwicmVkdWNlIiwicCIsImMiLCJjaGFyQ29kZUF0IiwiZmZsYWdzIiwiaGFzIiwiZiIsImluY2x1ZGVzIiwid2luZG93Iiwib3JpZ2luIiwidGVzdCIsImVuYWJsZWQiLCJkaXNhYmxlZCIsImVhZ2VyY3d2IiwiZXhhbXBsZSIsImFsbHJlc291cmNlcyIsImExMXkiLCJzb2Z0bmF2IiwiS05PV05fUFJPUEVSVElFUyIsIkRFRkFVTFRfVFJBQ0tJTkdfRVZFTlRTIiwicHVzaCIsImhyZWYiLCJsb2NhdGlvbiIsInVybFNhbml0aXplcnMiLCJmdWxsIiwidXJsIiwiVVJMIiwidG9TdHJpbmciLCJwYXRoIiwidSIsInBhdGhuYW1lIiwiZ2V0VGFyZ2V0VmFsdWUiLCJlbCIsImdldEF0dHJpYnV0ZSIsImN1cnJlbnRTcmMiLCJkYXRhc2V0IiwiYWN0aW9uIiwidGFyZ2V0U2VsZWN0b3IiLCJ1bmRlZmluZWQiLCJ2IiwidGFnTmFtZSIsImNsb3Nlc3QiLCJzdGFydHNXaXRoIiwiZXJyb3IiLCJ1bnRydXN0ZWRDbGlja1BheWxvYWQiLCJldmVudCIsImlzVHJ1c3RlZCIsInVhIiwibmF2aWdhdG9yIiwidXNlckFnZW50Iiwid2FsayIsImNoZWNrIiwiZG9jdW1lbnQiLCJib2R5IiwiZG9jdW1lbnRFbGVtZW50IiwicGFyZW50RWxlbWVudCIsInBhcmVudE5vZGUiLCJob3N0IiwiaXNEaWFsb2ciLCJjcyIsImdldENvbXB1dGVkU3R5bGUiLCJmaW5kIiwiciIsInBvc2l0aW9uIiwiekluZGV4IiwiaXNCdXR0b24iLCJBcnJheSIsImZyb20iLCJjbGFzc0xpc3QiLCJzb21lIiwiY2xzIiwibWF0Y2giLCJzcmNDb250ZXh0IiwiZm9ybSIsImlkIiwiQ1NTIiwiZXNjYXBlIiwibGVuZ3RoIiwiYmxvY2siLCJlIiwidG9Mb3dlckNhc2UiLCJ0Iiwic3JjRWxlbWVudCIsImVsZW1lbnRzIiwic3JjSWQiLCJzb3VyY2VTZWxlY3RvciIsImN0eCIsIm5hbWUiLCJ0cmltIiwidGV4dENvbnRlbnQiLCJzdWJzdHJpbmciLCJnZXRDb29raWUiLCJtYXRjaGVzIiwiY29va2llIiwic3BsaXQiLCJtYXAiLCJmaWx0ZXIiLCJzbGljZSIsImdldExvY2FsU3RvcmFnZSIsImxvY2FsU3RvcmFnZSIsImdldEl0ZW0iLCJzYW1wbGVSVU0iLCJxdWV1ZSIsImlzU2VsZWN0ZWQiLCJobHgiLCJydW0iLCJjcmVhdGVNTyIsImNiIiwiTXV0YXRpb25PYnNlcnZlciIsImJsb2Nrc01PIiwibWVkaWFNTyIsImJsb2Nrc01DQiIsIm1lZGlhTUNCIiwiaGFzQ29va2llIiwia2V5IiwicGx1Z2luQmFzZSIsImN1cnJlbnRTY3JpcHQiLCJzcmMiLCJyZXBsYWNlIiwiQ09OU0VOVF9QUk9WSURFUlMiLCJkZXRlY3QiLCJxdWVyeVNlbGVjdG9yIiwiZ2V0Q29uc2VudCIsImJvZHlDaGlsZE1PIiwidGFyZ2V0Iiwib3B0aW9ucyIsImF0dHJpYnV0ZXMiLCJjaGlsZExpc3QiLCJzdWJ0cmVlIiwiUExVR0lOUyIsImN3diIsIndoZW4iLCJhZGRlZCIsIm4iLCJtb1BhcmFtcyIsInJlZGlyZWN0IiwicGVyZkVudHJ5IiwicGUiLCJ1cmxQYXJhbWV0ZXJzIiwidXNwIiwiZ2V0IiwicmVkaXJlY3RDb3VudCIsImZldGNoU3RhcnQiLCJ2aWRlbyIsImlzQmxvY2tEZXBlbmRlbnQiLCJ3ZWJjb21wb25lbnQiLCJxdWVyeVNlbGVjdG9yQWxsIiwibWFydGVjaCIsInNpemUiLCJjb25zZW50IiwiTUFYX0VWIiwidm1EZWR1cGUiLCJTZXQiLCJnZXRJbnRlcnNlY3Rpb25PYnNlcnZlciIsImNoZWNrcG9pbnQiLCJJbnRlcnNlY3Rpb25PYnNlcnZlciIsIm9icyIsImVudHJpZXMiLCJpc0ludGVyc2VjdGluZyIsImZvckVhY2giLCJ1bm9ic2VydmUiLCJzb3VyY2UiLCJhZGQiLCJQTFVHSU5fUEFSQU1TIiwiY29udGV4dCIsInBsdWdpbkNhY2hlIiwiTWFwIiwibG9hZFBsdWdpbiIsInBhcmFtcyIsInBsdWdpbiIsIlVSTFNlYXJjaFBhcmFtcyIsInNlYXJjaCIsImlzQmVpbmdPYnNlcnZlZCIsImNyZWF0ZVBsdWdpbk1PIiwic2V0IiwidGhlbiIsImRlZmF1bHQiLCJjYXRjaCIsImxvYWRQbHVnaW5zIiwiT2JqZWN0IiwibXV0YXRpb25zIiwiZmxhdE1hcCIsIm0iLCJhZGRlZE5vZGVzIiwiZGlzY29ubmVjdCIsIm9ic2VydmUiLCJtYXhFdmVudHMiLCJ0cmFja0NoZWNrcG9pbnQiLCJkYXRhIiwid2VpZ2h0IiwiSlNPTiIsInN0cmluZ2lmeSIsInJlZmVyZXIiLCJSVU1fTUFTS19VUkwiLCJ1cmxQYXJhbXMiLCJSVU1fUEFSQU1TIiwiY29sbGVjdEJhc2VVUkwiLCJoZWFkZXJzIiwidHlwZSIsInNlbmRCZWFjb24iLCJCbG9iIiwiY29uc29sZSIsImRlYnVnIiwicHJvY2Vzc1F1ZXVlIiwiY2siLCJzaGlmdCIsImFkZE5hdmlnYXRpb25UcmFja2luZyIsIm5hdmlnYXRlIiwicGF5bG9hZCIsInZpc2liaWxpdHlTdGF0ZSIsInByZXJlbmRlcmluZyIsImFkZEV2ZW50TGlzdGVuZXIiLCJvbmNlIiwicHJvY2Vzc2VkIiwiUGVyZm9ybWFuY2VPYnNlcnZlciIsImxpc3QiLCJnZXRFbnRyaWVzIiwicmVmZXJyZXIiLCJidWZmZXJlZCIsImFkZExvYWRSZXNvdXJjZVRyYWNraW5nIiwicmVzcG9uc2VTdGF0dXMiLCJob3N0bmFtZSIsImV4dE1hdGNoIiwiaXNEcm9wSW4iLCJpc0ltYWdlIiwiTWF0aCIsInJvdW5kIiwiZHVyYXRpb24iLCJhY3RpdmF0ZUJsb2Nrc01PIiwiYWN0aXZlIiwiYXR0cmlidXRlRmlsdGVyIiwiYWN0aXZhdGVNZWRpYU1PIiwiYWRkVmlld0Jsb2NrVHJhY2tpbmciLCJibG9ja09icyIsImJsb2NrcyIsImIiLCJvYnNlcnZlZE1lZGlhIiwiYWRkVmlld01lZGlhVHJhY2tpbmciLCJwYXJlbnQiLCJtZWRpYU9icyIsImFkZE9ic2VydmVyIiwiZm4iLCJhdHRyaWJ1dGVOYW1lIiwiYmxvY2tTdGF0dXMiLCJhZGRUcmFja2luZ0Zyb21Db25maWciLCJvcHRlbEhhbmRsZWQiLCJsYW5ndWFnZSIsImxhbmciLCJpbml0RW5oYW5jZXIiLCJjb2xsZWN0b3IiXSwibWFwcGluZ3MiOiI7Ozs7Ozs7Ozs7Ozs7O0VBV0EsTUFBTUEsQ0FBQyxHQUFHQSxDQUFDQyxDQUFDLEVBQUVDLENBQUMsS0FBSyxDQUFDLEdBQUdELENBQUMsQ0FBQyxDQUFDRSxNQUFNLENBQUMsQ0FBQ0MsQ0FBQyxFQUFFQyxDQUFDLEtBQUtELENBQUMsR0FBR0MsQ0FBQyxDQUFDQyxVQUFVLENBQUMsQ0FBQyxDQUFDLEVBQUVKLENBQUMsQ0FBQyxHQUFHLElBQUk7RUFFbkUsTUFBTUssTUFBTSxHQUFHO0lBQ3BCQyxHQUFHLEVBQUdDLENBQUMsSUFBS0YsTUFBTSxDQUFDRSxDQUFDLENBQUMsQ0FBQ0MsUUFBUSxDQUFDVixDQUFDLENBQUNXLE1BQU0sQ0FBQ0MsTUFBTSxFQUFFLENBQUMsQ0FBQyxDQUFDLElBQUksV0FBVyxDQUFDQyxJQUFJLENBQUNGLE1BQU0sQ0FBQ0MsTUFBTSxDQUFDO0VBQ3RGRSxFQUFBQSxPQUFPLEVBQUVBLENBQUNMLENBQUMsRUFBRUosQ0FBQyxLQUFLRSxNQUFNLENBQUNDLEdBQUcsQ0FBQ0MsQ0FBQyxDQUFDLElBQUlKLENBQUMsRUFBRTtFQUN2Q1UsRUFBQUEsUUFBUSxFQUFFQSxDQUFDTixDQUFDLEVBQUVKLENBQUMsS0FBSyxDQUFDRSxNQUFNLENBQUNDLEdBQUcsQ0FBQ0MsQ0FBQyxDQUFDLElBQUlKLENBQUMsRUFBRTtJQUN6Q1csUUFBUSxFQUFFLENBQUMsR0FBRyxDQUFDO0VBQ2ZDLEVBQUFBLE9BQU8sRUFBRSxDQUFDLEdBQUcsRUFBRSxHQUFHLEVBQUUsSUFBSSxDQUFDO0VBQ3pCQyxFQUFBQSxZQUFZLEVBQUUsQ0FBQyxHQUFHLEVBQUUsSUFBSSxFQUFFLEdBQUcsQ0FBQztJQUM5QkMsSUFBSSxFQUFFLENBQUMsR0FBRyxFQUFFLEdBQUcsRUFBRSxHQUFHLEVBQUUsR0FBRyxFQUFFLEdBQUcsQ0FBQztJQUMvQkMsT0FBTyxFQUFFLENBQUMsR0FBRztFQUNmLENBQUM7O0VDVE0sTUFBTUMsZ0JBQWdCLEdBQUcsQ0FBQyxRQUFRLEVBQUUsSUFBSSxFQUFFLFNBQVMsRUFBRSxZQUFZLEVBQUUsR0FBRyxFQUFFLFFBQVEsRUFBRSxRQUFRLEVBQUUsS0FBSyxFQUFFLEtBQUssRUFBRSxLQUFLLEVBQUUsS0FBSyxFQUFFLEtBQUssRUFBRSxNQUFNLEVBQUUsSUFBSSxDQUFDO0VBQzVJLE1BQU1DLHVCQUF1QixHQUFHLENBQUMsT0FBTyxFQUFFLEtBQUssRUFBRSxNQUFNLEVBQUUsV0FBVyxFQUFFLFdBQVcsRUFBRSxjQUFjLEVBQUUsS0FBSyxFQUFFLE1BQU0sRUFBRSxPQUFPLEVBQUUsU0FBUyxDQUFDO0VBQzVJZixNQUFNLENBQUNPLE9BQU8sQ0FBQyxTQUFTLEVBQUUsTUFBTVEsdUJBQXVCLENBQUNDLElBQUksQ0FBQyxTQUFTLENBQUMsQ0FBQzs7RUNIeEUsTUFBTTtFQUFFQyxFQUFBQTtFQUFLLENBQUMsR0FBR2IsTUFBTSxDQUFDYyxRQUFRO0VBRXpCLE1BQU1DLGFBQWEsR0FBRztFQU8zQkMsRUFBQUEsSUFBSSxFQUFFQSxDQUFDQyxHQUFHLEdBQUdKLElBQUksS0FBSyxJQUFJSyxHQUFHLENBQUNELEdBQUcsQ0FBQyxDQUFDRSxRQUFRLEVBQUU7RUFPN0NsQixFQUFBQSxNQUFNLEVBQUVBLENBQUNnQixHQUFHLEdBQUdKLElBQUksS0FBSyxJQUFJSyxHQUFHLENBQUNELEdBQUcsQ0FBQyxDQUFDaEIsTUFBTTtFQU8zQ21CLEVBQUFBLElBQUksRUFBRUEsQ0FBQ0gsR0FBRyxHQUFHSixJQUFJLEtBQUs7RUFDcEIsSUFBQSxNQUFNUSxDQUFDLEdBQUcsSUFBSUgsR0FBRyxDQUFDRCxHQUFHLENBQUM7TUFDdEIsT0FBTyxDQUFBLEVBQUdJLENBQUMsQ0FBQ3BCLE1BQU0sR0FBR29CLENBQUMsQ0FBQ0MsUUFBUSxDQUFBLENBQUU7RUFDbkMsRUFBQTtFQUNGLENBQUM7O0VDNUJNLE1BQU1DLGNBQWMsR0FBSUMsRUFBRSxJQUFLQSxFQUFFLENBQUNDLFlBQVksQ0FBQyxpQkFBaUIsQ0FBQyxJQUFJRCxFQUFFLENBQUNDLFlBQVksQ0FBQyxNQUFNLENBQUMsSUFDOUZELEVBQUUsQ0FBQ0UsVUFBVSxJQUFJRixFQUFFLENBQUNDLFlBQVksQ0FBQyxLQUFLLENBQUMsSUFBSUQsRUFBRSxDQUFDRyxPQUFPLENBQUNDLE1BQU0sSUFBSUosRUFBRSxDQUFDSSxNQUFNO0VBRXZFLE1BQU1DLGNBQWMsR0FBSUwsRUFBRSxJQUFLO0lBQ3BDLElBQUk7TUFDRixJQUFJLENBQUNBLEVBQUUsRUFBRTtFQUNQLE1BQUEsT0FBT00sU0FBUztFQUNsQixJQUFBO0VBQ0EsSUFBQSxJQUFJQyxDQUFDLEdBQUdSLGNBQWMsQ0FBQ0MsRUFBRSxDQUFDO0VBQzFCLElBQUEsSUFBSSxDQUFDTyxDQUFDLElBQUlQLEVBQUUsQ0FBQ1EsT0FBTyxLQUFLLEdBQUcsSUFBSVIsRUFBRSxDQUFDUyxPQUFPLENBQUMsR0FBRyxDQUFDLEVBQUU7UUFDL0NGLENBQUMsR0FBR1IsY0FBYyxDQUFDQyxFQUFFLENBQUNTLE9BQU8sQ0FBQyxHQUFHLENBQUMsQ0FBQztFQUNyQyxJQUFBO01BQ0EsSUFBSUYsQ0FBQyxJQUFJLENBQUNBLENBQUMsQ0FBQ0csVUFBVSxDQUFDLFVBQVUsQ0FBQyxFQUFFO1FBRWxDSCxDQUFDLEdBQUcsSUFBSWIsR0FBRyxDQUFDYSxDQUFDLEVBQUUvQixNQUFNLENBQUNjLFFBQVEsQ0FBQyxDQUFDRCxJQUFJO0VBQ3RDLElBQUE7RUFDQSxJQUFBLE9BQU9rQixDQUFDO0lBRVYsQ0FBQyxDQUFDLE9BQU9JLEtBQUssRUFBRTtFQUNkLElBQUEsT0FBTyxJQUFJO0VBQ2IsRUFBQTtFQUNGLENBQUM7RUFFTSxNQUFNQyxxQkFBcUIsR0FBSUMsS0FBSyxJQUFLO0VBQzlDLEVBQUEsSUFBSUEsS0FBSyxJQUFJQSxLQUFLLENBQUNDLFNBQVMsS0FBSyxLQUFLLEVBQUU7RUFDdEMsSUFBQSxNQUFNQyxFQUFFLEdBQUdDLFNBQVMsQ0FBQ0MsU0FBUztNQUM5QixPQUFPO1FBQUVGLEVBQUUsRUFBRUEsRUFBRSxDQUFDeEMsUUFBUSxDQUFDLE9BQU8sQ0FBQyxHQUFHd0MsRUFBRSxHQUFHLENBQUEsRUFBR0EsRUFBRSxDQUFBLHdCQUFBO09BQTRCO0VBQzVFLEVBQUE7RUFDQSxFQUFBLE9BQU8sRUFBRTtFQUNYLENBQUM7RUFFRCxTQUFTRyxJQUFJQSxDQUFDbEIsRUFBRSxFQUFFbUIsS0FBSyxFQUFFO0VBQ3ZCLEVBQUEsSUFBSSxDQUFDbkIsRUFBRSxJQUFJQSxFQUFFLEtBQUtvQixRQUFRLENBQUNDLElBQUksSUFBSXJCLEVBQUUsS0FBS29CLFFBQVEsQ0FBQ0UsZUFBZSxFQUFFO0VBQ2xFLElBQUEsT0FBT2hCLFNBQVM7RUFDbEIsRUFBQTtJQUVBLE9BQU9hLEtBQUssQ0FBQ25CLEVBQUUsQ0FBQyxJQUFJa0IsSUFBSSxDQUFDbEIsRUFBRSxDQUFDdUIsYUFBYSxJQUFLdkIsRUFBRSxDQUFDd0IsVUFBVSxJQUFJeEIsRUFBRSxDQUFDd0IsVUFBVSxDQUFDQyxJQUFLLEVBQUVOLEtBQUssQ0FBQztFQUM1RjtFQUVBLFNBQVNPLFFBQVFBLENBQUMxQixFQUFFLEVBQUU7RUFDcEIsRUFBQSxNQUFNMkIsRUFBRSxHQUFHbkQsTUFBTSxDQUFDb0QsZ0JBQWdCLENBQUM1QixFQUFFLENBQUM7SUFDdEMsT0FBT0EsRUFBRSxDQUFDUSxPQUFPLEtBQUssUUFBUSxJQUN6QixDQUFDLFFBQVEsRUFBRSxhQUFhLENBQUMsQ0FBQ3FCLElBQUksQ0FBRUMsQ0FBQyxJQUFLOUIsRUFBRSxDQUFDQyxZQUFZLENBQUMsTUFBTSxDQUFDLEtBQUs2QixDQUFDLENBQUMsSUFDcEU5QixFQUFFLENBQUNDLFlBQVksQ0FBQyxZQUFZLENBQUMsS0FBSyxNQUFNLElBQ3ZDMEIsRUFBRSxJQUFJQSxFQUFFLENBQUNJLFFBQVEsS0FBSyxPQUFPLElBQUlKLEVBQUUsQ0FBQ0ssTUFBTSxHQUFHLEdBQUk7RUFDekQ7RUFFQSxTQUFTQyxRQUFRQSxDQUFDakMsRUFBRSxFQUFFO0lBQ3BCLElBQUlBLEVBQUUsQ0FBQ1EsT0FBTyxLQUFLLFFBQVEsSUFBS1IsRUFBRSxDQUFDUSxPQUFPLEtBQUssT0FBTyxJQUFJUixFQUFFLENBQUNDLFlBQVksQ0FBQyxNQUFNLENBQUMsS0FBSyxRQUFTLEVBQUU7RUFDL0YsSUFBQSxPQUFPLElBQUk7RUFDYixFQUFBO0VBQ0EsRUFBQSxJQUFJRCxFQUFFLENBQUNRLE9BQU8sS0FBSyxHQUFHLEVBQUU7RUFDdEIsSUFBQSxPQUFPMEIsS0FBSyxDQUFDQyxJQUFJLENBQUNuQyxFQUFFLENBQUNvQyxTQUFTLENBQUMsQ0FBQ0MsSUFBSSxDQUFFQyxHQUFHLElBQUtBLEdBQUcsQ0FBQ0MsS0FBSyxDQUFDLFlBQVksQ0FBQyxDQUFDO0VBQ3hFLEVBQUE7RUFDQSxFQUFBLE9BQU92QyxFQUFFLENBQUNDLFlBQVksQ0FBQyxNQUFNLENBQUMsS0FBSyxRQUFRO0VBQzdDO0VBRUEsU0FBU3VDLFVBQVVBLENBQUN4QyxFQUFFLEVBQUU7RUFDdEIsRUFBQSxNQUFNeUMsSUFBSSxHQUFHekMsRUFBRSxDQUFDUyxPQUFPLENBQUMsTUFBTSxDQUFDO0VBQy9CLEVBQUEsSUFBSWdDLElBQUksRUFBRTtFQUNSLElBQUEsTUFBTUMsRUFBRSxHQUFHRCxJQUFJLENBQUN4QyxZQUFZLENBQUMsSUFBSSxDQUFDO0VBQ2xDLElBQUEsSUFBSXlDLEVBQUUsRUFBRTtFQUNOLE1BQUEsT0FBTyxRQUFRQyxHQUFHLENBQUNDLE1BQU0sQ0FBQ0YsRUFBRSxDQUFDLENBQUEsQ0FBRTtFQUNqQyxJQUFBO01BQ0EsT0FBTyxDQUFBLElBQUEsRUFBT0QsSUFBSSxDQUFDTCxTQUFTLENBQUNTLE1BQU0sR0FBRyxDQUFDLEdBQUcsQ0FBQSxDQUFBLEVBQUlGLEdBQUcsQ0FBQ0MsTUFBTSxDQUFDSCxJQUFJLENBQUNMLFNBQVMsQ0FBQyxDQUFDLENBQUMsQ0FBQyxDQUFBLENBQUUsR0FBRyxFQUFFLENBQUEsQ0FBRTtFQUN0RixFQUFBO0VBQ0EsRUFBQSxNQUFNVSxLQUFLLEdBQUc5QyxFQUFFLENBQUNTLE9BQU8sQ0FBQyx5QkFBeUIsQ0FBQztFQUNuRCxFQUFBLE9BQVNxQyxLQUFLLElBQUksQ0FBQSxDQUFBLEVBQUlBLEtBQUssQ0FBQzdDLFlBQVksQ0FBQyxpQkFBaUIsQ0FBQyxFQUFFLElBQ3ZEaUIsSUFBSSxDQUFDbEIsRUFBRSxFQUFFMEIsUUFBUSxDQUFDLElBQUksUUFBUyxJQUMvQlIsSUFBSSxDQUFDbEIsRUFBRSxFQUFHK0MsQ0FBQyxJQUFLQSxDQUFDLENBQUN2QyxPQUFPLElBQUl1QyxDQUFDLENBQUN2QyxPQUFPLENBQUNqQyxRQUFRLENBQUMsR0FBRyxDQUFDLElBQUl3RSxDQUFDLENBQUN2QyxPQUFPLENBQUN3QyxXQUFXLEVBQUUsQ0FBRSxJQUNsRixDQUFDLEtBQUssRUFBRSxRQUFRLEVBQUUsUUFBUSxFQUFFLE9BQU8sQ0FBQyxDQUFDbkIsSUFBSSxDQUFFb0IsQ0FBQyxJQUFLakQsRUFBRSxDQUFDUyxPQUFPLENBQUN3QyxDQUFDLENBQUMsQ0FBQyxJQUMvRC9CLElBQUksQ0FBQ2xCLEVBQUUsRUFBRytDLENBQUMsSUFBS0EsQ0FBQyxDQUFDTCxFQUFFLElBQUksSUFBSUMsR0FBRyxDQUFDQyxNQUFNLENBQUNHLENBQUMsQ0FBQ0wsRUFBRSxDQUFDLEVBQUUsQ0FBQztFQUN0RDtFQUVBLFNBQVNRLFVBQVVBLENBQUNsRCxFQUFFLEVBQUU7RUFDdEIsRUFBQSxNQUFNMUIsQ0FBQyxHQUFHMEIsRUFBRSxDQUFDUyxPQUFPLENBQUMsTUFBTSxDQUFDO0VBQzVCLEVBQUEsSUFBSW5DLENBQUMsSUFBSTRELEtBQUssQ0FBQ0MsSUFBSSxDQUFDN0QsQ0FBQyxDQUFDNkUsUUFBUSxDQUFDLENBQUM1RSxRQUFRLENBQUN5QixFQUFFLENBQUMsRUFBRTtFQUM1QyxJQUFBLE9BQVFBLEVBQUUsQ0FBQ1EsT0FBTyxDQUFDd0MsV0FBVyxFQUFFLElBQzNCLENBQUMsT0FBTyxFQUFFLFFBQVEsQ0FBQyxDQUFDekUsUUFBUSxDQUFDeUIsRUFBRSxDQUFDUSxPQUFPLENBQUMsR0FDdkMsQ0FBQSxPQUFBLEVBQVVSLEVBQUUsQ0FBQ0MsWUFBWSxDQUFDLE1BQU0sQ0FBQyxJQUFJLEVBQUUsQ0FBQSxFQUFBLENBQUksR0FDM0MsRUFBRSxDQUFDO0VBQ1gsRUFBQTtFQUNBLEVBQUEsT0FBUWlCLElBQUksQ0FBQ2xCLEVBQUUsRUFBRWlDLFFBQVEsQ0FBQyxJQUFJLFFBQVEsSUFDaENqQyxFQUFFLENBQUNRLE9BQU8sQ0FBQ3dDLFdBQVcsRUFBRSxDQUFDVCxLQUFLLENBQUMsc0JBQXNCLENBQUMsSUFBSXZDLEVBQUUsQ0FBQ1EsT0FBTyxDQUFDd0MsV0FBVyxFQUFHO0VBQzNGO0VBRUEsU0FBU0ksS0FBS0EsQ0FBQ3BELEVBQUUsRUFBRTtJQUNqQixPQUFRQSxFQUFFLENBQUMwQyxFQUFFLElBQUksSUFBSUMsR0FBRyxDQUFDQyxNQUFNLENBQUM1QyxFQUFFLENBQUMwQyxFQUFFLENBQUMsQ0FBQSxDQUFFLElBQ2xDMUMsRUFBRSxDQUFDQyxZQUFZLENBQUMsaUJBQWlCLENBQUMsSUFBSSxDQUFBLENBQUEsRUFBSUQsRUFBRSxDQUFDQyxZQUFZLENBQUMsaUJBQWlCLENBQUMsQ0FBQSxDQUFHLElBQy9FRCxFQUFFLENBQUNvQyxTQUFTLENBQUNTLE1BQU0sR0FBRyxDQUFDLElBQUksSUFBSUYsR0FBRyxDQUFDQyxNQUFNLENBQUM1QyxFQUFFLENBQUNvQyxTQUFTLENBQUMsQ0FBQyxDQUFDLENBQUMsQ0FBQSxDQUFHO0VBQ3JFO0VBRU8sTUFBTWlCLGNBQWMsR0FBSXJELEVBQUUsSUFBSztJQUNwQyxJQUFJO0VBQ0YsSUFBQSxJQUFJLENBQUNBLEVBQUUsSUFBSUEsRUFBRSxLQUFLb0IsUUFBUSxDQUFDQyxJQUFJLElBQUlyQixFQUFFLEtBQUtvQixRQUFRLENBQUNFLGVBQWUsRUFBRTtFQUNsRSxNQUFBLE9BQU9oQixTQUFTO0VBQ2xCLElBQUE7RUFDQSxJQUFBLElBQUlOLEVBQUUsQ0FBQ0MsWUFBWSxDQUFDLGlCQUFpQixDQUFDLEVBQUU7RUFDdEMsTUFBQSxPQUFPRCxFQUFFLENBQUNDLFlBQVksQ0FBQyxpQkFBaUIsQ0FBQztFQUMzQyxJQUFBO01BQ0EsTUFBTXFELEdBQUcsR0FBR2QsVUFBVSxDQUFDeEMsRUFBRSxDQUFDdUIsYUFBYSxDQUFDLElBQUksRUFBRTtFQUM5QyxJQUFBLE1BQU1nQyxJQUFJLEdBQUdMLFVBQVUsQ0FBQ2xELEVBQUUsQ0FBQyxJQUFJLEVBQUU7RUFDakMsSUFBQSxNQUFNMEMsRUFBRSxHQUFHVSxLQUFLLENBQUNwRCxFQUFFLENBQUMsSUFBSSxFQUFFO01BQzFCLE9BQU8sQ0FBQSxFQUFHc0QsR0FBRyxDQUFBLENBQUEsRUFBSUMsSUFBSSxHQUFHYixFQUFFLENBQUEsQ0FBRSxDQUFDYyxJQUFJLEVBQUUsSUFBSSxDQUFBLENBQUEsRUFBSXhELEVBQUUsQ0FBQ3lELFdBQVcsQ0FBQ0MsU0FBUyxDQUFDLENBQUMsRUFBRSxFQUFFLENBQUMsQ0FBQSxDQUFBLENBQUc7SUFFL0UsQ0FBQyxDQUFDLE9BQU8vQyxLQUFLLEVBQUU7RUFDZCxJQUFBLE9BQU8sSUFBSTtFQUNiLEVBQUE7RUFDRixDQUFDOztFQzFHTSxTQUFTZ0QsU0FBU0EsQ0FBQ0osSUFBSSxFQUFFO0lBQzlCLElBQUk7RUFDRixJQUFBLE1BQU1LLE9BQU8sR0FBR3hDLFFBQVEsQ0FBQ3lDLE1BQU0sQ0FBQ0MsS0FBSyxDQUFDLEdBQUcsQ0FBQyxDQUFDQyxHQUFHLENBQUU3RixDQUFDLElBQUtBLENBQUMsQ0FBQ3NGLElBQUksRUFBRSxDQUFDLENBQzVEUSxNQUFNLENBQUU5RixDQUFDLElBQUtBLENBQUMsQ0FBQ3dDLFVBQVUsQ0FBQyxDQUFBLEVBQUc2QyxJQUFJLENBQUEsQ0FBQSxDQUFHLENBQUMsQ0FBQztFQUMxQyxJQUFBLElBQUksQ0FBQ0ssT0FBTyxDQUFDZixNQUFNLEVBQUU7RUFDbkIsTUFBQSxPQUFPdkMsU0FBUztFQUNsQixJQUFBO01BRUEsT0FBT3NELE9BQU8sQ0FBQ2YsTUFBTSxLQUFLLENBQUMsR0FBR2UsT0FBTyxDQUFDLENBQUMsQ0FBQyxDQUFDSyxLQUFLLENBQUNWLElBQUksQ0FBQ1YsTUFBTSxHQUFHLENBQUMsQ0FBQyxHQUFHLElBQUk7RUFDeEUsRUFBQSxDQUFDLENBQUMsTUFBTTtFQUNOLElBQUEsT0FBT3ZDLFNBQVM7RUFDbEIsRUFBQTtFQUNGO0VBRU8sU0FBUzRELGVBQWVBLENBQUNYLElBQUksRUFBRTtJQUNwQyxJQUFJO0VBQ0YsSUFBQSxPQUFPL0UsTUFBTSxDQUFDMkYsWUFBWSxDQUFDQyxPQUFPLENBQUNiLElBQUksQ0FBQztFQUMxQyxFQUFBLENBQUMsQ0FBQyxNQUFNO0VBQ04sSUFBQSxPQUFPLElBQUk7RUFDYixFQUFBO0VBQ0Y7O0VDZEEsTUFBTTtJQUFFYyxTQUFTO0lBQUVDLEtBQUs7RUFBRUMsRUFBQUE7RUFBVyxDQUFDLEdBQUkvRixNQUFNLENBQUNnRyxHQUFHLElBQUloRyxNQUFNLENBQUNnRyxHQUFHLENBQUNDLEdBQUcsR0FBSWpHLE1BQU0sQ0FBQ2dHLEdBQUcsQ0FBQ0MsR0FBRyxHQUMvRCxFQUFFO0VBRTNCLE1BQU1DLFFBQVEsR0FBSUMsRUFBRSxJQUFNbkcsTUFBTSxDQUFDb0csZ0JBQWdCLEdBQUcsSUFBSUEsZ0JBQWdCLENBQUNELEVBQUUsQ0FBQyxHQUNyRCxFQUFHO0VBSTFCLE1BQU0sQ0FBQ0UsUUFBUSxFQUFFQyxPQUFPLENBQUMsR0FBRyxDQUFDQyxTQUFTLEVBQUVDLFFBQVEsQ0FBQyxDQUFDakIsR0FBRyxDQUFDVyxRQUFRLENBQUM7RUFHL0QsTUFBTU8sU0FBUyxHQUFJQyxHQUFHLElBQUt2QixTQUFTLENBQUN1QixHQUFHLENBQUMsS0FBSzVFLFNBQVM7RUFHdkQsTUFBTTZFLFVBQVUsR0FBRyxJQUFJekYsR0FBRyxDQUFDMEIsUUFBUSxDQUFDZ0UsYUFBYSxDQUFDQyxHQUFHLENBQUMsQ0FBQ2hHLElBQUksQ0FBQ2lHLE9BQU8sQ0FBQyxtQkFBbUIsRUFBRSxTQUFTLENBQUM7RUFFbkcsTUFBTUMsaUJBQWlCLEdBQUcsQ0FDeEI7RUFDRWhDLEVBQUFBLElBQUksRUFBRSxVQUFVO0VBQ2hCaUMsRUFBQUEsTUFBTSxFQUFFQSxNQUFNLENBQUMsdUJBQXVCLEVBQUUsZ0JBQWdCLENBQUMsQ0FBQ25ELElBQUksQ0FBQzRDLFNBQVMsQ0FBQyxJQUFJN0QsUUFBUSxDQUFDcUUsYUFBYSxDQUFDLHdDQUF3QztFQUM5SSxDQUFDLEVBQ0Q7RUFDRWxDLEVBQUFBLElBQUksRUFBRSxVQUFVO0VBQ2hCaUMsRUFBQUEsTUFBTSxFQUFFQSxNQUFNLENBQUMsbUJBQW1CLEVBQUUsb0JBQW9CLENBQUMsQ0FBQ25ELElBQUksQ0FBQzRDLFNBQVMsQ0FBQyxJQUFJN0QsUUFBUSxDQUFDcUUsYUFBYSxDQUFDLHVCQUF1QjtFQUM3SCxDQUFDLEVBQ0Q7RUFDRWxDLEVBQUFBLElBQUksRUFBRSxjQUFjO0VBQ3BCaUMsRUFBQUEsTUFBTSxFQUFFQSxNQUFNdEIsZUFBZSxDQUFDLFFBQVEsQ0FBQyxJQUFJZSxTQUFTLENBQUMsNkJBQTZCLENBQUMsSUFBSTdELFFBQVEsQ0FBQ3FFLGFBQWEsQ0FBQyxvQkFBb0I7RUFDcEksQ0FBQyxDQUNGO0VBRUQsTUFBTUMsVUFBVSxHQUFHQSxNQUFNSCxpQkFBaUIsQ0FBQzFELElBQUksQ0FBQyxDQUFDO0VBQUUyRCxFQUFBQTtFQUFPLENBQUMsS0FBS0EsTUFBTSxFQUFFLENBQUM7RUFDekUsTUFBTUcsV0FBVyxHQUFHO0lBQ2xCQyxNQUFNLEVBQUV4RSxRQUFRLENBQUNDLElBQUk7RUFDckJ3RSxFQUFBQSxPQUFPLEVBQUU7RUFBRUMsSUFBQUEsVUFBVSxFQUFFLEtBQUs7RUFBRUMsSUFBQUEsU0FBUyxFQUFFLElBQUk7RUFBRUMsSUFBQUEsT0FBTyxFQUFFO0VBQU07RUFDaEUsQ0FBQztFQUVELE1BQU1DLE9BQU8sR0FBRztJQUNkQyxHQUFHLEVBQUUsQ0FBQSxFQUFHZixVQUFVLENBQUEsT0FBQSxDQUFTO0lBQzNCbkcsSUFBSSxFQUFFLENBQUEsRUFBR21HLFVBQVUsQ0FBQSxRQUFBLENBQVU7RUFFN0IxQyxFQUFBQSxJQUFJLEVBQUU7TUFDSmhELEdBQUcsRUFBRSxDQUFBLEVBQUcwRixVQUFVLENBQUEsUUFBQSxDQUFVO0VBRTVCZ0IsSUFBQUEsSUFBSSxFQUFFQSxDQUFDO0VBQUVDLE1BQUFBLEtBQUssR0FBRyxDQUFDaEYsUUFBUSxDQUFDQyxJQUFJO09BQUcsS0FBSytFLEtBQUssQ0FDekMvRCxJQUFJLENBQUVnRSxDQUFDLElBQUtBLENBQUMsQ0FBQ3pDLE9BQU8sS0FBS3lDLENBQUMsQ0FBQ3pDLE9BQU8sQ0FBQyxNQUFNLENBQUMsSUFBSXlDLENBQUMsQ0FBQ1osYUFBYSxDQUFDLE1BQU0sQ0FBQyxDQUFDLENBQUM7RUFFM0VhLElBQUFBLFFBQVEsRUFBRTtRQUFFVixNQUFNLEVBQUV4RSxRQUFRLENBQUNDLElBQUk7RUFBRXdFLE1BQUFBLE9BQU8sRUFBRTtFQUFFRSxRQUFBQSxTQUFTLEVBQUUsSUFBSTtFQUFFQyxRQUFBQSxPQUFPLEVBQUU7RUFBSztFQUFFO0tBQ2hGO0VBQ0RPLEVBQUFBLFFBQVEsRUFBRTtNQUNSOUcsR0FBRyxFQUFFLENBQUEsRUFBRzBGLFVBQVUsQ0FBQSxZQUFBLENBQWM7RUFDaENnQixJQUFBQSxJQUFJLEVBQUVBLENBQUM7RUFBRUssTUFBQUEsU0FBUyxFQUFFQyxFQUFFO0VBQUVDLE1BQUFBLGFBQWEsRUFBRUM7T0FBSyxLQUMxQ0YsRUFBRSxLQUFLRSxHQUFHLENBQUNDLEdBQUcsQ0FBQyxlQUFlLENBQUMsSUFBSUgsRUFBRSxDQUFDSSxhQUFhLEdBQUcsQ0FBQyxJQUFJSixFQUFFLENBQUNLLFVBQVUsR0FBRyxFQUFFO0tBRWhGO0VBQ0RDLEVBQUFBLEtBQUssRUFBRTtNQUFFdEgsR0FBRyxFQUFFLENBQUEsRUFBRzBGLFVBQVUsQ0FBQSxTQUFBLENBQVc7TUFBRWdCLElBQUksRUFBRUEsTUFBTS9FLFFBQVEsQ0FBQ3FFLGFBQWEsQ0FBQyxPQUFPLENBQUM7RUFBRXVCLElBQUFBLGdCQUFnQixFQUFFO0tBQU07RUFDN0dDLEVBQUFBLFlBQVksRUFBRTtNQUNaeEgsR0FBRyxFQUFFLENBQUEsRUFBRzBGLFVBQVUsQ0FBQSxnQkFBQSxDQUFrQjtFQUNwQ2dCLElBQUFBLElBQUksRUFBRUEsTUFBTSxDQUFDLEdBQUcvRSxRQUFRLENBQUM4RixnQkFBZ0IsQ0FBQyxHQUFHLENBQUMsQ0FBQyxDQUFDN0UsSUFBSSxDQUFFckMsRUFBRSxJQUFLQSxFQUFFLENBQUNRLE9BQU8sSUFBSVIsRUFBRSxDQUFDUSxPQUFPLENBQUNqQyxRQUFRLENBQUMsR0FBRyxDQUFDLENBQUM7RUFDcEd5SSxJQUFBQSxnQkFBZ0IsRUFBRTtLQUNuQjtFQUNEL0gsRUFBQUEsT0FBTyxFQUFFO01BQUVRLEdBQUcsRUFBRSxDQUFBLEVBQUcwRixVQUFVLENBQUEsV0FBQSxDQUFhO0VBQUVnQixJQUFBQSxJQUFJLEVBQUVBLENBQUM7RUFBRS9ILE1BQUFBLE1BQU0sRUFBRUU7RUFBRSxLQUFDLEtBQUtBLENBQUMsQ0FBQ0QsR0FBRyxDQUFDLFNBQVM7S0FBRztFQUV2RjhJLEVBQUFBLE9BQU8sRUFBRTtNQUFFMUgsR0FBRyxFQUFFLENBQUEsRUFBRzBGLFVBQVUsQ0FBQSxXQUFBLENBQWE7RUFBRWdCLElBQUFBLElBQUksRUFBRUEsQ0FBQztFQUFFTyxNQUFBQTtFQUFjLEtBQUMsS0FBS0EsYUFBYSxDQUFDVSxJQUFJLEdBQUc7S0FBRztFQUNqR0MsRUFBQUEsT0FBTyxFQUFFO0VBQ1BsQixJQUFBQSxJQUFJLEVBQUVBLE1BQU1ULFVBQVUsRUFBRTtFQUN4QnNCLElBQUFBLGdCQUFnQixFQUFFLElBQUk7RUFDdEJWLElBQUFBLFFBQVEsRUFBRVg7RUFDWjtFQUVGLENBQUM7RUFFRCxNQUFNMkIsTUFBTSxHQUFHLElBQUk7RUFFbkIsTUFBTUMsUUFBUSxHQUFHLElBQUlDLEdBQUcsRUFBRTtFQUUxQixTQUFTQyx1QkFBdUJBLENBQUNDLFVBQVUsRUFBRTtFQUUzQyxFQUFBLElBQUksQ0FBQ2xKLE1BQU0sQ0FBQ21KLG9CQUFvQixFQUFFO0VBQ2hDLElBQUEsT0FBTyxJQUFJO0VBQ2IsRUFBQTtFQUNBLEVBQUEsTUFBTUMsR0FBRyxHQUFHLElBQUlELG9CQUFvQixDQUFFRSxPQUFPLElBQUs7TUFDaEQsSUFBSTtFQUNGQSxNQUFBQSxPQUFPLENBQ0o3RCxNQUFNLENBQUVqQixDQUFDLElBQUtBLENBQUMsQ0FBQytFLGNBQWMsQ0FBQyxDQUMvQkMsT0FBTyxDQUFFaEYsQ0FBQyxJQUFLO0VBQ2Q2RSxRQUFBQSxHQUFHLENBQUNJLFNBQVMsQ0FBQ2pGLENBQUMsQ0FBQzZDLE1BQU0sQ0FBQztFQUN2QixRQUFBLE1BQU1BLE1BQU0sR0FBR3ZGLGNBQWMsQ0FBQzBDLENBQUMsQ0FBQzZDLE1BQU0sQ0FBQztFQUN2QyxRQUFBLE1BQU1xQyxNQUFNLEdBQUc1RSxjQUFjLENBQUNOLENBQUMsQ0FBQzZDLE1BQU0sQ0FBQztVQUN2QyxJQUFJOEIsVUFBVSxLQUFLLFdBQVcsRUFBRTtFQUM5QixVQUFBLE1BQU14QyxHQUFHLEdBQUcsQ0FBQSxFQUFHK0MsTUFBTSxDQUFBLEVBQUEsRUFBS3JDLE1BQU0sQ0FBQSxDQUFFO0VBQ2xDLFVBQUEsSUFBSTJCLFFBQVEsQ0FBQ2xKLEdBQUcsQ0FBQzZHLEdBQUcsQ0FBQyxFQUFFO0VBQ3JCLFlBQUE7RUFDRixVQUFBO0VBQ0EsVUFBQSxJQUFJcUMsUUFBUSxDQUFDSCxJQUFJLEdBQUdFLE1BQU0sRUFBRTtFQUMxQkMsWUFBQUEsUUFBUSxDQUFDVyxHQUFHLENBQUNoRCxHQUFHLENBQUM7RUFDbkIsVUFBQTtFQUNGLFFBQUE7VUFDQWIsU0FBUyxDQUFDcUQsVUFBVSxFQUFFO1lBQUU5QixNQUFNO0VBQUVxQyxVQUFBQTtFQUFPLFNBQUMsQ0FBQztFQUMzQyxNQUFBLENBQUMsQ0FBQztFQUVOLElBQUEsQ0FBQyxDQUFDLE9BQU90SCxLQUFLLEVBQUUsQ0FFaEI7RUFDRixFQUFBLENBQUMsQ0FBQztFQUNGLEVBQUEsT0FBT2lILEdBQUc7RUFDWjtFQUVBLE1BQU1PLGFBQWEsR0FBRztJQUNwQkMsT0FBTyxFQUFFaEgsUUFBUSxDQUFDQyxJQUFJO0lBQ3RCakQsTUFBTTtJQUNOaUcsU0FBUztJQUNUaEIsY0FBYztJQUNkaEQsY0FBYztJQUNkTyxxQkFBcUI7SUFDckI2Ryx1QkFBdUI7RUFDdkIvQyxFQUFBQTtFQUNGLENBQUM7RUFFRCxNQUFNMkQsV0FBVyxHQUFHLElBQUlDLEdBQUcsRUFBRTtFQUU3QixTQUFTQyxVQUFVQSxDQUFDckQsR0FBRyxFQUFFc0QsTUFBTSxFQUFFO0VBQy9CLEVBQUEsTUFBTUMsTUFBTSxHQUFHeEMsT0FBTyxDQUFDZixHQUFHLENBQUM7SUFDM0IsTUFBTXlCLEdBQUcsR0FBRyxJQUFJK0IsZUFBZSxDQUFDbEssTUFBTSxDQUFDYyxRQUFRLENBQUNxSixNQUFNLENBQUM7RUFDdkQsRUFBQSxJQUFJLENBQUNOLFdBQVcsQ0FBQ2hLLEdBQUcsQ0FBQzZHLEdBQUcsQ0FBQyxJQUFJdUQsTUFBTSxDQUFDdEMsSUFBSSxJQUFJLENBQUNzQyxNQUFNLENBQUN0QyxJQUFJLENBQUM7RUFBRSxJQUFBLEdBQUdxQyxNQUFNO0VBQUU5QixJQUFBQSxhQUFhLEVBQUVDO0VBQUksR0FBQyxDQUFDLEVBQUU7TUFDM0YsSUFBSThCLE1BQU0sQ0FBQ25DLFFBQVEsSUFBSSxDQUFDbUMsTUFBTSxDQUFDRyxlQUFlLEVBQUU7RUFFOUNDLE1BQUFBLGNBQWMsQ0FBQzNELEdBQUcsRUFBRXNELE1BQU0sRUFBRTdCLEdBQUcsQ0FBQztFQUNsQyxJQUFBO0VBQ0EsSUFBQSxPQUFPLElBQUk7RUFDYixFQUFBO0lBQ0EsSUFBSXpCLEdBQUcsS0FBSyxTQUFTLEVBQUU7TUFDckJ1RCxNQUFNLENBQUNoSixHQUFHLEdBQUcsQ0FBQSxFQUFHMEYsVUFBVSxDQUFBLENBQUEsRUFBSU8sVUFBVSxFQUFFLENBQUNuQyxJQUFJLENBQUEsR0FBQSxDQUFLO0VBQ3RELEVBQUE7RUFFQSxFQUFBLElBQUksQ0FBQzhFLFdBQVcsQ0FBQ2hLLEdBQUcsQ0FBQzZHLEdBQUcsQ0FBQyxFQUFFO0VBQ3pCbUQsSUFBQUEsV0FBVyxDQUFDUyxHQUFHLENBQUM1RCxHQUFHLEVBQUUsT0FBTyxDQUFBLEVBQUd1RCxNQUFNLENBQUNoSixHQUFHLElBQUlnSixNQUFNLENBQUEsQ0FBRSxDQUFDLENBQUM7RUFDekQsRUFBQTtFQUVBLEVBQUEsT0FBT0osV0FBVyxDQUFDekIsR0FBRyxDQUFDMUIsR0FBRyxDQUFDLENBQ3hCNkQsSUFBSSxDQUFFOUssQ0FBQyxJQUFNQSxDQUFDLENBQUMrSyxPQUFPLElBQUkvSyxDQUFDLENBQUMrSyxPQUFPLENBQUNSLE1BQU0sQ0FBQyxJQUFNLE9BQU92SyxDQUFDLEtBQUssVUFBVSxJQUFJQSxDQUFDLENBQUN1SyxNQUFNLENBQUUsQ0FBQyxDQUN2RlMsS0FBSyxDQUFDLE1BQU0sQ0FBcUMsQ0FBQyxDQUFDO0VBQ3hEO0VBRUEsU0FBU0MsV0FBV0EsQ0FBQ2xGLE1BQU0sR0FBR0EsTUFBTSxJQUFJLEVBQUV3RSxNQUFNLEdBQUdMLGFBQWEsRUFBRTtFQUNoRWdCLEVBQUFBLE1BQU0sQ0FBQ3RCLE9BQU8sQ0FBQzVCLE9BQU8sQ0FBQyxDQUNwQmpDLE1BQU0sQ0FBQyxDQUFDLEdBQUd5RSxNQUFNLENBQUMsS0FBS3pFLE1BQU0sQ0FBQ3lFLE1BQU0sQ0FBQyxDQUFDLENBQ3RDMUUsR0FBRyxDQUFDLENBQUMsQ0FBQ21CLEdBQUcsQ0FBQyxLQUFLcUQsVUFBVSxDQUFDckQsR0FBRyxFQUFFc0QsTUFBTSxDQUFDLENBQUM7RUFDNUM7RUFFQSxTQUFTSyxjQUFjQSxDQUFDM0QsR0FBRyxFQUFFc0QsTUFBTSxFQUFFN0IsR0FBRyxFQUFFO0VBQ3hDLEVBQUEsTUFBTThCLE1BQU0sR0FBR3hDLE9BQU8sQ0FBQ2YsR0FBRyxDQUFDO0VBQzNCLEVBQUEsTUFBTTBDLEdBQUcsR0FBR2xELFFBQVEsQ0FBRTBFLFNBQVMsSUFBSztFQUNsQyxJQUFBLE1BQU1oRCxLQUFLLEdBQUdnRCxTQUFTLENBQUNDLE9BQU8sQ0FBRUMsQ0FBQyxJQUFLLENBQUMsR0FBR0EsQ0FBQyxDQUFDQyxVQUFVLENBQUMsQ0FBQztNQUN6RCxJQUFJZCxNQUFNLENBQUN0QyxJQUFJLENBQUM7RUFBRU8sTUFBQUEsYUFBYSxFQUFFQyxHQUFHO0VBQUVQLE1BQUFBO0VBQU0sS0FBQyxDQUFDLEVBQUU7UUFDOUNxQyxNQUFNLENBQUNHLGVBQWUsR0FBRyxLQUFLO1FBQzlCaEIsR0FBRyxDQUFDNEIsVUFBVSxFQUFFO0VBQ2hCakIsTUFBQUEsVUFBVSxDQUFDckQsR0FBRyxFQUFFc0QsTUFBTSxDQUFDO0VBQ3pCLElBQUE7RUFDRixFQUFBLENBQUMsQ0FBQztJQUVGLElBQUlaLEdBQUcsWUFBWWhELGdCQUFnQixFQUFFO01BQ25DNkQsTUFBTSxDQUFDRyxlQUFlLEdBQUcsSUFBSTtFQUM3QmhCLElBQUFBLEdBQUcsQ0FBQzZCLE9BQU8sQ0FDVGhCLE1BQU0sQ0FBQ25DLFFBQVEsQ0FBQ1YsTUFBTSxFQUN0QjZDLE1BQU0sQ0FBQ25DLFFBQVEsQ0FBQ1QsT0FDbEIsQ0FBQztFQUNILEVBQUE7RUFDRjtFQU1BLElBQUk2RCxTQUFTLEdBQUdwQyxNQUFNO0VBRXRCLFNBQVNxQyxlQUFlQSxDQUFDakMsVUFBVSxFQUFFa0MsSUFBSSxFQUFFM0csQ0FBQyxFQUFFO0lBQzVDLE1BQU07TUFBRTRHLE1BQU07RUFBRW5ILElBQUFBO0VBQUcsR0FBQyxHQUFHbEUsTUFBTSxDQUFDZ0csR0FBRyxDQUFDQyxHQUFHO0lBQ3JDLElBQUlGLFVBQVUsSUFBSW1GLFNBQVMsRUFBRTtFQUMzQkEsSUFBQUEsU0FBUyxJQUFJLENBQUM7RUFFZCxJQUFBLE1BQU1ySSxJQUFJLEdBQUd5SSxJQUFJLENBQUNDLFNBQVMsQ0FBQztRQUFFRixNQUFNO1FBQUVuSCxFQUFFO0VBQUVzSCxNQUFBQSxPQUFPLEVBQUV6SyxhQUFhLENBQUNmLE1BQU0sQ0FBQ2dHLEdBQUcsQ0FBQ3lGLFlBQVksSUFBSSxNQUFNLENBQUMsRUFBRTtRQUFFdkMsVUFBVTtRQUFFekUsQ0FBQztRQUFFLEdBQUcyRztPQUFNLEVBQUUxSyxnQkFBZ0IsQ0FBQztNQUNsSixNQUFNZ0wsU0FBUyxHQUFHMUwsTUFBTSxDQUFDMkwsVUFBVSxHQUFHLENBQUEsQ0FBQSxFQUFJLElBQUl6QixlQUFlLENBQUNsSyxNQUFNLENBQUMyTCxVQUFVLENBQUMsQ0FBQ3hLLFFBQVEsRUFBRSxDQUFBLENBQUUsR0FBRyxFQUFFO01BQ2xHLE1BQU07RUFBRU4sTUFBQUEsSUFBSSxFQUFFSSxHQUFHO0VBQUVoQixNQUFBQTtPQUFRLEdBQUcsSUFBSWlCLEdBQUcsQ0FBQyxRQUFRbUssTUFBTSxDQUFBLEVBQUdLLFNBQVMsQ0FBQ3JILE1BQU0sR0FBRyxDQUFDLEdBQUdxSCxTQUFTLEdBQUcsRUFBRSxFQUFFLEVBQUU3RixTQUFTLENBQUMrRixjQUFjLENBQUM7RUFDekgsSUFBQSxJQUFJNUwsTUFBTSxDQUFDYyxRQUFRLENBQUNiLE1BQU0sS0FBS0EsTUFBTSxFQUFFO0VBQ3JDLE1BQUEsTUFBTTRMLE9BQU8sR0FBRztFQUFFQyxRQUFBQSxJQUFJLEVBQUU7U0FBb0I7RUFDNUN0SixNQUFBQSxTQUFTLENBQUN1SixVQUFVLENBQUM5SyxHQUFHLEVBQUUsSUFBSStLLElBQUksQ0FBQyxDQUFDbkosSUFBSSxDQUFDLEVBQUVnSixPQUFPLENBQUMsQ0FBQztFQUV0RCxJQUFBLENBQUMsTUFBTTtFQUNMckosTUFBQUEsU0FBUyxDQUFDdUosVUFBVSxDQUFDOUssR0FBRyxFQUFFNEIsSUFBSSxDQUFDO0VBQ2pDLElBQUE7TUFFQW9KLE9BQU8sQ0FBQ0MsS0FBSyxDQUFDLENBQUEsS0FBQSxFQUFRaEQsVUFBVSxDQUFBLENBQUUsRUFBRWtDLElBQUksQ0FBQztFQUMzQyxFQUFBO0VBQ0Y7RUFFQSxTQUFTZSxZQUFZQSxHQUFHO0VBQ3RCLEVBQUEsT0FBT3JHLEtBQUssSUFBSUEsS0FBSyxDQUFDekIsTUFBTSxFQUFFO0VBQzVCLElBQUEsTUFBTStILEVBQUUsR0FBR3RHLEtBQUssQ0FBQ3VHLEtBQUssRUFBRTtNQUN4QmxCLGVBQWUsQ0FBQyxHQUFHaUIsRUFBRSxDQUFDO0VBQ3hCLEVBQUE7RUFDRjtFQUVBLFNBQVNFLHFCQUFxQkEsR0FBRztJQUUvQixNQUFNQyxRQUFRLEdBQUdBLENBQUM5QyxNQUFNLEVBQUVxQyxJQUFJLEVBQUU5RCxTQUFTLEtBQUs7RUFFNUMsSUFBQSxNQUFNd0UsT0FBTyxHQUFHO1FBQUUvQyxNQUFNLEVBQUVBLE1BQU0sSUFBSTFJLGFBQWEsQ0FBQ0ssSUFBSSxDQUFDcUksTUFBTSxDQUFDO1FBQUVyQyxNQUFNLEVBQUV4RSxRQUFRLENBQUM2SjtPQUFpQjtNQUdsRyxJQUFJN0osUUFBUSxDQUFDOEosWUFBWSxFQUFFO0VBRXpCOUosTUFBQUEsUUFBUSxDQUFDK0osZ0JBQWdCLENBQUMsb0JBQW9CLEVBQUUsTUFBTTtVQUVwREgsT0FBTyxDQUFDcEYsTUFBTSxHQUFHLGFBQWE7RUFDOUJ2QixRQUFBQSxTQUFTLENBQUMsVUFBVSxFQUFFMkcsT0FBTyxDQUFDO0VBQ2hDLE1BQUEsQ0FBQyxFQUFFO0VBQ0RJLFFBQUFBLElBQUksRUFBRTtFQUNSLE9BQUMsQ0FBQztRQUNGLElBQUlkLElBQUksS0FBSyxVQUFVLEVBQUU7RUFDdkJqRyxRQUFBQSxTQUFTLENBQUMsV0FBVyxFQUFFMkcsT0FBTyxDQUFDO0VBQ2pDLE1BQUE7RUFDRixJQUFBLENBQUMsTUFBTSxJQUFJVixJQUFJLEtBQUssUUFBUSxJQUFJckMsTUFBTSxLQUFLekosTUFBTSxDQUFDYyxRQUFRLENBQUNELElBQUksRUFBRTtFQUMvRGdGLE1BQUFBLFNBQVMsQ0FBQyxRQUFRLEVBQUUyRyxPQUFPLENBQUM7RUFDOUIsSUFBQSxDQUFDLE1BQU0sSUFBSVYsSUFBSSxJQUFJQSxJQUFJLEtBQUssVUFBVSxFQUFFO0VBQ3RDakcsTUFBQUEsU0FBUyxDQUFDaUcsSUFBSSxFQUFFVSxPQUFPLENBQUM7RUFDMUIsSUFBQSxDQUFDLE1BQU0sSUFBSS9DLE1BQU0sSUFBSXpKLE1BQU0sQ0FBQ2MsUUFBUSxDQUFDYixNQUFNLEtBQUssSUFBSWlCLEdBQUcsQ0FBQ3VJLE1BQU0sQ0FBQyxDQUFDeEosTUFBTSxFQUFFO0VBQ3RFNEYsTUFBQUEsU0FBUyxDQUFDLFVBQVUsRUFBRTJHLE9BQU8sQ0FBQztFQUNoQyxJQUFBLENBQUMsTUFBTTtFQUNMM0csTUFBQUEsU0FBUyxDQUFDLE9BQU8sRUFBRTJHLE9BQU8sQ0FBQztFQUM3QixJQUFBO01BQ0F6QyxVQUFVLENBQUMsVUFBVSxFQUFFO0VBQUUsTUFBQSxHQUFHSixhQUFhO0VBQUUzQixNQUFBQTtFQUFVLEtBQUMsQ0FBQztJQUN6RCxDQUFDO0VBQ0QsRUFBQSxNQUFNNkUsU0FBUyxHQUFHLElBQUk3RCxHQUFHLEVBQUU7RUFDM0IsRUFBQSxJQUFJOEQsbUJBQW1CLENBQUVDLElBQUksSUFBS0EsSUFBSSxDQUNuQ0MsVUFBVSxFQUFFLENBRVp4SCxNQUFNLENBQUMsQ0FBQztFQUFFc0csSUFBQUE7RUFBSyxHQUFDLEtBQUssQ0FBQ2UsU0FBUyxDQUFDaE4sR0FBRyxDQUFDaU0sSUFBSSxDQUFDLElBQUllLFNBQVMsQ0FBQ25ELEdBQUcsQ0FBQ29DLElBQUksQ0FBQyxDQUFDLENBQ2pFdkcsR0FBRyxDQUFFaEIsQ0FBQyxJQUFLZ0ksUUFBUSxDQUNsQnZNLE1BQU0sQ0FBQ2dHLEdBQUcsQ0FBQ2lILFFBQVEsSUFBSXJLLFFBQVEsQ0FBQ3FLLFFBQVEsRUFDeEMxSSxDQUFDLENBQUN1SCxJQUFJLEVBQ052SCxDQUNGLENBQUMsQ0FBQyxDQUFDLENBQUMwRyxPQUFPLENBQUM7RUFBRWEsSUFBQUEsSUFBSSxFQUFFLFlBQVk7RUFBRW9CLElBQUFBLFFBQVEsRUFBRTtFQUFLLEdBQUMsQ0FBQztFQUN2RDtFQUVBLFNBQVNDLHVCQUF1QkEsR0FBRztFQUNqQyxFQUFBLE1BQU0vRCxHQUFHLEdBQUcsSUFBSTBELG1CQUFtQixDQUFFQyxJQUFJLElBQUs7TUFDNUMsSUFBSTtFQUNGLE1BQUEsTUFBTTFELE9BQU8sR0FBRzBELElBQUksQ0FBQ0MsVUFBVSxFQUFFO1FBQ2pDM0QsT0FBTyxDQUNKN0QsTUFBTSxDQUFFakIsQ0FBQyxJQUFLLENBQUNBLENBQUMsQ0FBQzZJLGNBQWMsSUFBSTdJLENBQUMsQ0FBQzZJLGNBQWMsR0FBRyxHQUFHLENBQUMsQ0FDMUQ1SCxNQUFNLENBQUVqQixDQUFDLElBQUt2RSxNQUFNLENBQUNjLFFBQVEsQ0FBQ3VNLFFBQVEsS0FBSyxJQUFJbk0sR0FBRyxDQUFDcUQsQ0FBQyxDQUFDUSxJQUFJLENBQUMsQ0FBQ3NJLFFBQVEsSUFBSXpOLE1BQU0sQ0FBQ0MsR0FBRyxDQUFDLGNBQWMsQ0FBQyxDQUFDLENBQ2xHMkYsTUFBTSxDQUFFakIsQ0FBQyxJQUFLO1VBQ2IsTUFBTTtZQUFFakQsUUFBUTtFQUFFK0wsVUFBQUE7RUFBUyxTQUFDLEdBQUcsSUFBSW5NLEdBQUcsQ0FBQ3FELENBQUMsQ0FBQ1EsSUFBSSxDQUFDO0VBQzlDLFFBQUEsTUFBTXVJLFFBQVEsR0FBR2hNLFFBQVEsQ0FBQ3lDLEtBQUssQ0FDN0JzSixRQUFRLEtBQUtyTixNQUFNLENBQUNjLFFBQVEsQ0FBQ3VNLFFBQVEsR0FDakMsd0NBQXdDLEdBQ3hDLDBDQUNOLENBQUM7VUFDRCxNQUFNRSxRQUFRLEdBQUczTixNQUFNLENBQUNDLEdBQUcsQ0FBQyxjQUFjLENBQUMsS0FBS3lCLFFBQVEsQ0FBQ3ZCLFFBQVEsQ0FBQyx5QkFBeUIsQ0FBQyxJQUFJdUIsUUFBUSxDQUFDdkIsUUFBUSxDQUFDLDZCQUE2QixDQUFDLENBQUM7RUFDakosUUFBQSxNQUFNeU4sT0FBTyxHQUFHNU4sTUFBTSxDQUFDQyxHQUFHLENBQUMsY0FBYyxDQUFDLElBQUl5QixRQUFRLENBQUN5QyxLQUFLLENBQUMscUJBQXFCLENBQUM7RUFDbkYsUUFBQSxPQUFPdUosUUFBUSxJQUFJQyxRQUFRLElBQUlDLE9BQU87RUFDeEMsTUFBQSxDQUFDLENBQUMsQ0FDRGpFLE9BQU8sQ0FBRWhGLENBQUMsSUFBSztVQUNkc0IsU0FBUyxDQUFDLGNBQWMsRUFBRTtZQUFFNEQsTUFBTSxFQUFFbEYsQ0FBQyxDQUFDUSxJQUFJO0VBQUVxQyxVQUFBQSxNQUFNLEVBQUVxRyxJQUFJLENBQUNDLEtBQUssQ0FBQ25KLENBQUMsQ0FBQ29KLFFBQVE7RUFBRSxTQUFDLENBQUM7RUFDL0UsTUFBQSxDQUFDLENBQUM7RUFDSnRFLE1BQUFBLE9BQU8sQ0FDSjdELE1BQU0sQ0FBRWpCLENBQUMsSUFBS0EsQ0FBQyxDQUFDNkksY0FBYyxJQUFJLEdBQUcsQ0FBQyxDQUN0QzVILE1BQU0sQ0FBRWpCLENBQUMsSUFBSyxDQUFFLElBQUlyRCxHQUFHLENBQUNxRCxDQUFDLENBQUNRLElBQUksQ0FBQyxDQUFDekQsUUFBUSxDQUFDeUMsS0FBSyxDQUFDLHlCQUF5QixDQUFFLENBQUMsQ0FDM0V3RixPQUFPLENBQUVoRixDQUFDLElBQUs7VUFDZHNCLFNBQVMsQ0FBQyxpQkFBaUIsRUFBRTtZQUFFNEQsTUFBTSxFQUFFbEYsQ0FBQyxDQUFDUSxJQUFJO1lBQUVxQyxNQUFNLEVBQUU3QyxDQUFDLENBQUM2STtFQUFlLFNBQUMsQ0FBQztFQUM1RSxNQUFBLENBQUMsQ0FBQztFQUVOLElBQUEsQ0FBQyxDQUFDLE9BQU9qTCxLQUFLLEVBQUUsQ0FFaEI7RUFDRixFQUFBLENBQUMsQ0FBQztJQUNGaUgsR0FBRyxDQUFDNkIsT0FBTyxDQUFDO0VBQUVhLElBQUFBLElBQUksRUFBRSxVQUFVO0VBQUVvQixJQUFBQSxRQUFRLEVBQUU7RUFBSyxHQUFDLENBQUM7RUFDbkQ7RUFHQSxTQUFTVSxnQkFBZ0JBLEdBQUc7RUFDMUIsRUFBQSxJQUFJLENBQUN2SCxRQUFRLElBQUlBLFFBQVEsQ0FBQ3dILE1BQU0sRUFBRTtFQUNoQyxJQUFBO0VBQ0YsRUFBQTtJQUNBeEgsUUFBUSxDQUFDd0gsTUFBTSxHQUFHLElBQUk7RUFDdEJ4SCxFQUFBQSxRQUFRLENBQUM0RSxPQUFPLENBQ2RySSxRQUFRLENBQUNDLElBQUksRUFFYjtFQUFFMkUsSUFBQUEsT0FBTyxFQUFFLElBQUk7RUFBRUYsSUFBQUEsVUFBVSxFQUFFLElBQUk7TUFBRXdHLGVBQWUsRUFBRSxDQUFDLG1CQUFtQjtFQUFFLEdBQzVFLENBQUM7RUFDSDtFQUdBLFNBQVNDLGVBQWVBLEdBQUc7RUFDekIsRUFBQSxJQUFJLENBQUN6SCxPQUFPLElBQUlBLE9BQU8sQ0FBQ3VILE1BQU0sRUFBRTtFQUM5QixJQUFBO0VBQ0YsRUFBQTtJQUNBdkgsT0FBTyxDQUFDdUgsTUFBTSxHQUFHLElBQUk7RUFDckJ2SCxFQUFBQSxPQUFPLENBQUMyRSxPQUFPLENBQ2JySSxRQUFRLENBQUNDLElBQUksRUFFYjtFQUFFMkUsSUFBQUEsT0FBTyxFQUFFLElBQUk7RUFBRUYsSUFBQUEsVUFBVSxFQUFFLEtBQUs7RUFBRUMsSUFBQUEsU0FBUyxFQUFFO0VBQUssR0FDdEQsQ0FBQztFQUNIO0VBRUEsU0FBU3lHLG9CQUFvQkEsQ0FBQ3hNLEVBQUUsRUFBRTtFQUNoQyxFQUFBLE1BQU15TSxRQUFRLEdBQUdoRix1QkFBdUIsQ0FBQyxXQUFXLENBQUM7RUFDckQsRUFBQSxJQUFJZ0YsUUFBUSxFQUFFO0VBQ1osSUFBQSxNQUFNQyxNQUFNLEdBQUcxTSxFQUFFLENBQUNDLFlBQVksQ0FBQyxtQkFBbUIsQ0FBQyxHQUFHLENBQUNELEVBQUUsQ0FBQyxHQUFHQSxFQUFFLENBQUNrSCxnQkFBZ0IsQ0FBQyxpQ0FBaUMsQ0FBQztNQUNuSHdGLE1BQU0sQ0FBQzNFLE9BQU8sQ0FBRTRFLENBQUMsSUFBS0YsUUFBUSxDQUFDaEQsT0FBTyxDQUFDa0QsQ0FBQyxDQUFDLENBQUM7RUFDNUMsRUFBQTtFQUNGO0VBRUEsTUFBTUMsYUFBYSxHQUFHLElBQUlwRixHQUFHLEVBQUU7RUFDL0IsU0FBU3FGLG9CQUFvQkEsQ0FBQ0MsTUFBTSxFQUFFO0VBQ3BDLEVBQUEsTUFBTUMsUUFBUSxHQUFHdEYsdUJBQXVCLENBQUMsV0FBVyxDQUFDO0VBQ3JELEVBQUEsSUFBSXNGLFFBQVEsRUFBRTtNQUNaRCxNQUFNLENBQUM1RixnQkFBZ0IsQ0FBQywyQkFBMkIsQ0FBQyxDQUFDYSxPQUFPLENBQUV1QixDQUFDLElBQUs7RUFDbEUsTUFBQSxJQUFJLENBQUNzRCxhQUFhLENBQUN2TyxHQUFHLENBQUNpTCxDQUFDLENBQUMsRUFBRTtFQUN6QnNELFFBQUFBLGFBQWEsQ0FBQzFFLEdBQUcsQ0FBQ29CLENBQUMsQ0FBQztFQUNwQnlELFFBQUFBLFFBQVEsQ0FBQ3RELE9BQU8sQ0FBQ0gsQ0FBQyxDQUFDO0VBQ3JCLE1BQUE7RUFDRixJQUFBLENBQUMsQ0FBQztFQUNKLEVBQUE7RUFDRjtFQUVBLFNBQVMwRCxXQUFXQSxDQUFDcEMsRUFBRSxFQUFFcUMsRUFBRSxFQUFFbkssS0FBSyxFQUFFO0lBQ2xDLE9BQU8zRCx1QkFBdUIsQ0FBQ1osUUFBUSxDQUFDcU0sRUFBRSxDQUFDLElBQUlxQyxFQUFFLENBQUNuSyxLQUFLLENBQUM7RUFDMUQ7RUFHQSxTQUFTaUMsU0FBU0EsQ0FBQ3FFLFNBQVMsRUFBRTtFQUU1QkEsRUFBQUEsU0FBUyxDQUNOcEYsTUFBTSxDQUFFc0YsQ0FBQyxJQUFLQSxDQUFDLENBQUNnQixJQUFJLEtBQUssWUFBWSxJQUFJaEIsQ0FBQyxDQUFDNEQsYUFBYSxLQUFLLG1CQUFtQixDQUFDLENBQ2pGbEosTUFBTSxDQUFFc0YsQ0FBQyxJQUFLQSxDQUFDLENBQUMxRCxNQUFNLENBQUN6RixPQUFPLENBQUNnTixXQUFXLEtBQUssUUFBUSxDQUFDLENBQ3hEcEYsT0FBTyxDQUFFdUIsQ0FBQyxJQUFLO0VBQ2QwRCxJQUFBQSxXQUFXLENBQUMsTUFBTSxFQUFHaE4sRUFBRSxJQUFLa0osV0FBVyxDQUFFakwsQ0FBQyxJQUFLQSxDQUFDLENBQUMrSSxnQkFBZ0IsRUFBRTtFQUFFLE1BQUEsR0FBR21CLGFBQWE7RUFBRUMsTUFBQUEsT0FBTyxFQUFFcEk7RUFBRyxLQUFDLENBQUMsRUFBRXNKLENBQUMsQ0FBQzFELE1BQU0sQ0FBQztNQUNoSG9ILFdBQVcsQ0FBQyxXQUFXLEVBQUVSLG9CQUFvQixFQUFFbEQsQ0FBQyxDQUFDMUQsTUFBTSxDQUFDO0VBQzFELEVBQUEsQ0FBQyxDQUFDO0VBQ047RUFHQSxTQUFTWixRQUFRQSxDQUFDb0UsU0FBUyxFQUFFO0VBRTNCQSxFQUFBQSxTQUFTLENBQ05yQixPQUFPLENBQUV1QixDQUFDLElBQUs7TUFDZDBELFdBQVcsQ0FBQyxXQUFXLEVBQUVILG9CQUFvQixFQUFFdkQsQ0FBQyxDQUFDMUQsTUFBTSxDQUFDO0VBQzFELEVBQUEsQ0FBQyxDQUFDO0VBQ047RUFFQSxTQUFTd0gscUJBQXFCQSxHQUFHO0VBQy9CaEIsRUFBQUEsZ0JBQWdCLEVBQUU7RUFDbEJHLEVBQUFBLGVBQWUsRUFBRTtFQUVqQm5MLEVBQUFBLFFBQVEsQ0FBQytKLGdCQUFnQixDQUFDLE9BQU8sRUFBR3RLLEtBQUssSUFBSztNQUM1QyxJQUFJQSxLQUFLLENBQUN3TSxZQUFZLEVBQUU7RUFDdEIsTUFBQTtFQUNGLElBQUE7TUFFQWhKLFNBQVMsQ0FBQyxPQUFPLEVBQUU7RUFBRXVCLE1BQUFBLE1BQU0sRUFBRXZGLGNBQWMsQ0FBQ1EsS0FBSyxDQUFDK0UsTUFBTSxDQUFDO0VBQUVxQyxNQUFBQSxNQUFNLEVBQUU1RSxjQUFjLENBQUN4QyxLQUFLLENBQUMrRSxNQUFNLENBQUM7UUFBRSxHQUFHaEYscUJBQXFCLENBQUNDLEtBQUs7RUFBRSxLQUFDLENBQUM7RUFDckksRUFBQSxDQUFDLENBQUM7RUFHRmlLLEVBQUFBLHFCQUFxQixFQUFFO0VBQ3ZCYSxFQUFBQSx1QkFBdUIsRUFBRTtFQUN6QmEsRUFBQUEsb0JBQW9CLENBQUNwTCxRQUFRLENBQUNDLElBQUksQ0FBQztFQUNuQ3dMLEVBQUFBLG9CQUFvQixDQUFDekwsUUFBUSxDQUFDQyxJQUFJLENBQUM7RUFHbkM2SCxFQUFBQSxXQUFXLEVBQUU7RUFFYixFQUFBLE1BQU10RCxNQUFNLEdBQUc1RSxTQUFTLENBQUNzTSxRQUFRO0VBQ2pDLEVBQUEsTUFBTXJGLE1BQU0sR0FBRzdHLFFBQVEsQ0FBQ0UsZUFBZSxDQUFDaU0sSUFBSTtJQUM1Q2xKLFNBQVMsQ0FBQyxVQUFVLEVBQUU7TUFBRTRELE1BQU07RUFBRXJDLElBQUFBO0VBQU8sR0FBQyxDQUFDO0VBQzNDO0VBRUEsU0FBUzRILFlBQVlBLEdBQUc7SUFDdEIsSUFBSTtFQUNGLElBQUEsSUFBSW5KLFNBQVMsRUFBRTtFQUNiK0ksTUFBQUEscUJBQXFCLEVBQUU7RUFDdkI1TyxNQUFBQSxNQUFNLENBQUNnRyxHQUFHLENBQUNDLEdBQUcsQ0FBQ2dKLFNBQVMsR0FBRzlELGVBQWU7RUFDMUNnQixNQUFBQSxZQUFZLEVBQUU7RUFDaEIsSUFBQTtFQUVGLEVBQUEsQ0FBQyxDQUFDLE9BQU9oSyxLQUFLLEVBQUUsQ0FFaEI7RUFDRjtFQUVBNk0sWUFBWSxFQUFFOzsifQ==
