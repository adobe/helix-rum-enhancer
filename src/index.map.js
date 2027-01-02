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
    }) => !processed.has(type)).map(e => [e, processed.add(e.type)]).map(([e]) => navigate(window.hlx.referrer || document.referrer, e.type, e))).observe({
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
//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiaW5kZXgubWFwLmpzIiwic291cmNlcyI6WyIuLi9tb2R1bGVzL2ZmbGFncy5qcyIsIi4uL21vZHVsZXMvZGVmYXVsdHMuanMiLCIuLi9tb2R1bGVzL3V0aWxzLmpzIiwiLi4vbW9kdWxlcy9kb20uanMiLCIuLi9tb2R1bGVzL2NvbnNlbnQuanMiLCIuLi9tb2R1bGVzL2luZGV4LmpzIl0sInNvdXJjZXNDb250ZW50IjpbIi8qXG4gKiBDb3B5cmlnaHQgMjAyNCBBZG9iZS4gQWxsIHJpZ2h0cyByZXNlcnZlZC5cbiAqIFRoaXMgZmlsZSBpcyBsaWNlbnNlZCB0byB5b3UgdW5kZXIgdGhlIEFwYWNoZSBMaWNlbnNlLCBWZXJzaW9uIDIuMCAodGhlIFwiTGljZW5zZVwiKTtcbiAqIHlvdSBtYXkgbm90IHVzZSB0aGlzIGZpbGUgZXhjZXB0IGluIGNvbXBsaWFuY2Ugd2l0aCB0aGUgTGljZW5zZS4gWW91IG1heSBvYnRhaW4gYSBjb3B5XG4gKiBvZiB0aGUgTGljZW5zZSBhdCBodHRwOi8vd3d3LmFwYWNoZS5vcmcvbGljZW5zZXMvTElDRU5TRS0yLjBcbiAqXG4gKiBVbmxlc3MgcmVxdWlyZWQgYnkgYXBwbGljYWJsZSBsYXcgb3IgYWdyZWVkIHRvIGluIHdyaXRpbmcsIHNvZnR3YXJlIGRpc3RyaWJ1dGVkIHVuZGVyXG4gKiB0aGUgTGljZW5zZSBpcyBkaXN0cmlidXRlZCBvbiBhbiBcIkFTIElTXCIgQkFTSVMsIFdJVEhPVVQgV0FSUkFOVElFUyBPUiBSRVBSRVNFTlRBVElPTlNcbiAqIE9GIEFOWSBLSU5ELCBlaXRoZXIgZXhwcmVzcyBvciBpbXBsaWVkLiBTZWUgdGhlIExpY2Vuc2UgZm9yIHRoZSBzcGVjaWZpYyBsYW5ndWFnZVxuICogZ292ZXJuaW5nIHBlcm1pc3Npb25zIGFuZCBsaW1pdGF0aW9ucyB1bmRlciB0aGUgTGljZW5zZS5cbiAqL1xuY29uc3QgaCA9IChzLCBhKSA9PiBbLi4uc10ucmVkdWNlKChwLCBjKSA9PiBwICsgYy5jaGFyQ29kZUF0KDApLCBhKSAlIDEzNzE7XG5cbmV4cG9ydCBjb25zdCBmZmxhZ3MgPSB7XG4gIGhhczogKGYpID0+IGZmbGFnc1tmXS5pbmNsdWRlcyhoKHdpbmRvdy5vcmlnaW4sIDEpKSB8fCAvbG9jYWxob3N0Ly50ZXN0KHdpbmRvdy5vcmlnaW4pLFxuICBlbmFibGVkOiAoZiwgYykgPT4gZmZsYWdzLmhhcyhmKSAmJiBjKCksXG4gIGRpc2FibGVkOiAoZiwgYykgPT4gIWZmbGFncy5oYXMoZikgJiYgYygpLFxuICBlYWdlcmN3djogWzY4M10sXG4gIGV4YW1wbGU6IFs1NDMsIDc3MCwgMTEzNl0sXG4gIGFsbHJlc291cmNlczogWzU0MywgMTEzOSwgMzM5XSxcbiAgYTExeTogWzU1NywgNzgxLCA4OTcsIDk1NSwgOTU5XSxcbiAgc29mdG5hdjogWzI3M10sXG59O1xuIiwiLypcbiAqIENvcHlyaWdodCAyMDI0IEFkb2JlLiBBbGwgcmlnaHRzIHJlc2VydmVkLlxuICogVGhpcyBmaWxlIGlzIGxpY2Vuc2VkIHRvIHlvdSB1bmRlciB0aGUgQXBhY2hlIExpY2Vuc2UsIFZlcnNpb24gMi4wICh0aGUgXCJMaWNlbnNlXCIpO1xuICogeW91IG1heSBub3QgdXNlIHRoaXMgZmlsZSBleGNlcHQgaW4gY29tcGxpYW5jZSB3aXRoIHRoZSBMaWNlbnNlLiBZb3UgbWF5IG9idGFpbiBhIGNvcHlcbiAqIG9mIHRoZSBMaWNlbnNlIGF0IGh0dHA6Ly93d3cuYXBhY2hlLm9yZy9saWNlbnNlcy9MSUNFTlNFLTIuMFxuICpcbiAqIFVubGVzcyByZXF1aXJlZCBieSBhcHBsaWNhYmxlIGxhdyBvciBhZ3JlZWQgdG8gaW4gd3JpdGluZywgc29mdHdhcmUgZGlzdHJpYnV0ZWQgdW5kZXJcbiAqIHRoZSBMaWNlbnNlIGlzIGRpc3RyaWJ1dGVkIG9uIGFuIFwiQVMgSVNcIiBCQVNJUywgV0lUSE9VVCBXQVJSQU5USUVTIE9SIFJFUFJFU0VOVEFUSU9OU1xuICogT0YgQU5ZIEtJTkQsIGVpdGhlciBleHByZXNzIG9yIGltcGxpZWQuIFNlZSB0aGUgTGljZW5zZSBmb3IgdGhlIHNwZWNpZmljIGxhbmd1YWdlXG4gKiBnb3Zlcm5pbmcgcGVybWlzc2lvbnMgYW5kIGxpbWl0YXRpb25zIHVuZGVyIHRoZSBMaWNlbnNlLlxuICovXG5pbXBvcnQgeyBmZmxhZ3MgfSBmcm9tICcuL2ZmbGFncy5qcyc7XG5cbmV4cG9ydCBjb25zdCBLTk9XTl9QUk9QRVJUSUVTID0gWyd3ZWlnaHQnLCAnaWQnLCAncmVmZXJlcicsICdjaGVja3BvaW50JywgJ3QnLCAnc291cmNlJywgJ3RhcmdldCcsICdjd3YnLCAnQ0xTJywgJ0ZJRCcsICdMQ1AnLCAnSU5QJywgJ1RURkInLCAndWEnXTtcbmV4cG9ydCBjb25zdCBERUZBVUxUX1RSQUNLSU5HX0VWRU5UUyA9IFsnY2xpY2snLCAnY3d2JywgJ2Zvcm0nLCAndmlld2Jsb2NrJywgJ3ZpZXdtZWRpYScsICdsb2FkcmVzb3VyY2UnLCAndXRtJywgJ3BhaWQnLCAnZW1haWwnLCAnY29uc2VudCddO1xuZmZsYWdzLmVuYWJsZWQoJ2V4YW1wbGUnLCAoKSA9PiBERUZBVUxUX1RSQUNLSU5HX0VWRU5UUy5wdXNoKCdleGFtcGxlJykpO1xuIiwiLypcbiAqIENvcHlyaWdodCAyMDI0IEFkb2JlLiBBbGwgcmlnaHRzIHJlc2VydmVkLlxuICogVGhpcyBmaWxlIGlzIGxpY2Vuc2VkIHRvIHlvdSB1bmRlciB0aGUgQXBhY2hlIExpY2Vuc2UsIFZlcnNpb24gMi4wICh0aGUgXCJMaWNlbnNlXCIpO1xuICogeW91IG1heSBub3QgdXNlIHRoaXMgZmlsZSBleGNlcHQgaW4gY29tcGxpYW5jZSB3aXRoIHRoZSBMaWNlbnNlLiBZb3UgbWF5IG9idGFpbiBhIGNvcHlcbiAqIG9mIHRoZSBMaWNlbnNlIGF0IGh0dHA6Ly93d3cuYXBhY2hlLm9yZy9saWNlbnNlcy9MSUNFTlNFLTIuMFxuICpcbiAqIFVubGVzcyByZXF1aXJlZCBieSBhcHBsaWNhYmxlIGxhdyBvciBhZ3JlZWQgdG8gaW4gd3JpdGluZywgc29mdHdhcmUgZGlzdHJpYnV0ZWQgdW5kZXJcbiAqIHRoZSBMaWNlbnNlIGlzIGRpc3RyaWJ1dGVkIG9uIGFuIFwiQVMgSVNcIiBCQVNJUywgV0lUSE9VVCBXQVJSQU5USUVTIE9SIFJFUFJFU0VOVEFUSU9OU1xuICogT0YgQU5ZIEtJTkQsIGVpdGhlciBleHByZXNzIG9yIGltcGxpZWQuIFNlZSB0aGUgTGljZW5zZSBmb3IgdGhlIHNwZWNpZmljIGxhbmd1YWdlXG4gKiBnb3Zlcm5pbmcgcGVybWlzc2lvbnMgYW5kIGxpbWl0YXRpb25zIHVuZGVyIHRoZSBMaWNlbnNlLlxuICovXG5cbmNvbnN0IHsgaHJlZiB9ID0gd2luZG93LmxvY2F0aW9uO1xuXG5leHBvcnQgY29uc3QgdXJsU2FuaXRpemVycyA9IHtcbiAgLyoqXG4gICAqIFJldHVybnMgdGhlIGZ1bGwgdXJsLlxuICAgKiBJZiBubyB1cmwgaXMgcHJvdmlkZWQsIGl0IGRlZmF1bHRzIHRvIHdpbmRvdy5sb2NhdGlvbi5ocmVmLlxuICAgKiBAcGFyYW0ge3N0cmluZ30gdXJsIChkZWZhdWx0OiB3aW5kb3cubG9jYXRpb24uaHJlZikgVGhlIHVybCB0byBzYW5pdGl6ZVxuICAgKiBAcmV0dXJucyB7c3RyaW5nfSBUaGUgc2FuaXRpemVkIHVybFxuICAgKi9cbiAgZnVsbDogKHVybCA9IGhyZWYpID0+IG5ldyBVUkwodXJsKS50b1N0cmluZygpLFxuICAvKipcbiAgICogUmV0dXJucyB0aGUgb3JpZ2luIG9mIHRoZSBwcm92aWRlZCB1cmwuXG4gICAqIElmIG5vIHVybCBpcyBwcm92aWRlZCwgaXQgZGVmYXVsdHMgdG8gd2luZG93LmxvY2F0aW9uLmhyZWYuXG4gICAqIEBwYXJhbSB7c3RyaW5nfSB1cmwgKGRlZmF1bHQ6IHdpbmRvdy5sb2NhdGlvbi5ocmVmKSBUaGUgdXJsIHRvIHNhbml0aXplXG4gICAqIEByZXR1cm5zIHtzdHJpbmd9IFRoZSBzYW5pdGl6ZWQgdXJsXG4gICAqL1xuICBvcmlnaW46ICh1cmwgPSBocmVmKSA9PiBuZXcgVVJMKHVybCkub3JpZ2luLFxuICAvKipcbiAgICogUmV0dXJucyB0aGUgc2FuaXRpemVkIHVybDogdGhlIG9yaWdpbiBhbmQgdGhlIHBhdGggKG5vIHF1ZXJ5IHBhcmFtcyBvciBoYXNoKVxuICAgKiBJZiBubyB1cmwgaXMgcHJvdmlkZWQsIGl0IGRlZmF1bHRzIHRvIHdpbmRvdy5sb2NhdGlvbi5ocmVmLlxuICAgKiBAcGFyYW0ge3N0cmluZ30gdXJsIChkZWZhdWx0OiB3aW5kb3cubG9jYXRpb24uaHJlZikgVGhlIHVybCB0byBzYW5pdGl6ZVxuICAgKiBAcmV0dXJucyB7c3RyaW5nfSBUaGUgc2FuaXRpemVkIHVybFxuICAgKi9cbiAgcGF0aDogKHVybCA9IGhyZWYpID0+IHtcbiAgICBjb25zdCB1ID0gbmV3IFVSTCh1cmwpO1xuICAgIHJldHVybiBgJHt1Lm9yaWdpbn0ke3UucGF0aG5hbWV9YDtcbiAgfSxcbn07XG4iLCIvKlxuICogQ29weXJpZ2h0IDIwMjQgQWRvYmUuIEFsbCByaWdodHMgcmVzZXJ2ZWQuXG4gKiBUaGlzIGZpbGUgaXMgbGljZW5zZWQgdG8geW91IHVuZGVyIHRoZSBBcGFjaGUgTGljZW5zZSwgVmVyc2lvbiAyLjAgKHRoZSBcIkxpY2Vuc2VcIik7XG4gKiB5b3UgbWF5IG5vdCB1c2UgdGhpcyBmaWxlIGV4Y2VwdCBpbiBjb21wbGlhbmNlIHdpdGggdGhlIExpY2Vuc2UuIFlvdSBtYXkgb2J0YWluIGEgY29weVxuICogb2YgdGhlIExpY2Vuc2UgYXQgaHR0cDovL3d3dy5hcGFjaGUub3JnL2xpY2Vuc2VzL0xJQ0VOU0UtMi4wXG4gKlxuICogVW5sZXNzIHJlcXVpcmVkIGJ5IGFwcGxpY2FibGUgbGF3IG9yIGFncmVlZCB0byBpbiB3cml0aW5nLCBzb2Z0d2FyZSBkaXN0cmlidXRlZCB1bmRlclxuICogdGhlIExpY2Vuc2UgaXMgZGlzdHJpYnV0ZWQgb24gYW4gXCJBUyBJU1wiIEJBU0lTLCBXSVRIT1VUIFdBUlJBTlRJRVMgT1IgUkVQUkVTRU5UQVRJT05TXG4gKiBPRiBBTlkgS0lORCwgZWl0aGVyIGV4cHJlc3Mgb3IgaW1wbGllZC4gU2VlIHRoZSBMaWNlbnNlIGZvciB0aGUgc3BlY2lmaWMgbGFuZ3VhZ2VcbiAqIGdvdmVybmluZyBwZXJtaXNzaW9ucyBhbmQgbGltaXRhdGlvbnMgdW5kZXIgdGhlIExpY2Vuc2UuXG4gKi9cbmV4cG9ydCBjb25zdCBnZXRUYXJnZXRWYWx1ZSA9IChlbCkgPT4gZWwuZ2V0QXR0cmlidXRlKCdkYXRhLXJ1bS10YXJnZXQnKSB8fCBlbC5nZXRBdHRyaWJ1dGUoJ2hyZWYnKVxuICB8fCBlbC5jdXJyZW50U3JjIHx8IGVsLmdldEF0dHJpYnV0ZSgnc3JjJykgfHwgZWwuZGF0YXNldC5hY3Rpb24gfHwgZWwuYWN0aW9uO1xuXG5leHBvcnQgY29uc3QgdGFyZ2V0U2VsZWN0b3IgPSAoZWwpID0+IHtcbiAgdHJ5IHtcbiAgICBpZiAoIWVsKSB7XG4gICAgICByZXR1cm4gdW5kZWZpbmVkO1xuICAgIH1cbiAgICBsZXQgdiA9IGdldFRhcmdldFZhbHVlKGVsKTtcbiAgICBpZiAoIXYgJiYgZWwudGFnTmFtZSAhPT0gJ0EnICYmIGVsLmNsb3Nlc3QoJ2EnKSkge1xuICAgICAgdiA9IGdldFRhcmdldFZhbHVlKGVsLmNsb3Nlc3QoJ2EnKSk7XG4gICAgfVxuICAgIGlmICh2ICYmICF2LnN0YXJ0c1dpdGgoJ2h0dHBzOi8vJykpIHtcbiAgICAgIC8vIHJlc29sdmUgcmVsYXRpdmUgbGlua3NcbiAgICAgIHYgPSBuZXcgVVJMKHYsIHdpbmRvdy5sb2NhdGlvbikuaHJlZjtcbiAgICB9XG4gICAgcmV0dXJuIHY7XG4gICAgLyogYzggaWdub3JlIG5leHQgMyAqL1xuICB9IGNhdGNoIChlcnJvcikge1xuICAgIHJldHVybiBudWxsO1xuICB9XG59O1xuXG5leHBvcnQgY29uc3QgdW50cnVzdGVkQ2xpY2tQYXlsb2FkID0gKGV2ZW50KSA9PiB7XG4gIGlmIChldmVudCAmJiBldmVudC5pc1RydXN0ZWQgPT09IGZhbHNlKSB7XG4gICAgY29uc3QgdWEgPSBuYXZpZ2F0b3IudXNlckFnZW50O1xuICAgIHJldHVybiB7IHVhOiB1YS5pbmNsdWRlcygnK2h0dHAnKSA/IHVhIDogYCR7dWF9ICtodHRwOi8vZXZlbnQudW50cnVzdGVkYCB9O1xuICB9XG4gIHJldHVybiB7fTtcbn07XG5cbmZ1bmN0aW9uIHdhbGsoZWwsIGNoZWNrKSB7XG4gIGlmICghZWwgfHwgZWwgPT09IGRvY3VtZW50LmJvZHkgfHwgZWwgPT09IGRvY3VtZW50LmRvY3VtZW50RWxlbWVudCkge1xuICAgIHJldHVybiB1bmRlZmluZWQ7XG4gIH1cblxuICByZXR1cm4gY2hlY2soZWwpIHx8IHdhbGsoZWwucGFyZW50RWxlbWVudCB8fCAoZWwucGFyZW50Tm9kZSAmJiBlbC5wYXJlbnROb2RlLmhvc3QpLCBjaGVjayk7XG59XG5cbmZ1bmN0aW9uIGlzRGlhbG9nKGVsKSB7XG4gIGNvbnN0IGNzID0gd2luZG93LmdldENvbXB1dGVkU3R5bGUoZWwpO1xuICByZXR1cm4gZWwudGFnTmFtZSA9PT0gJ0RJQUxPRydcbiAgICB8fCBbJ2RpYWxvZycsICdhbGVydGRpYWxvZyddLmZpbmQoKHIpID0+IGVsLmdldEF0dHJpYnV0ZSgncm9sZScpID09PSByKVxuICAgIHx8IGVsLmdldEF0dHJpYnV0ZSgnYXJpYS1tb2RhbCcpID09PSAndHJ1ZSdcbiAgICB8fCAoY3MgJiYgY3MucG9zaXRpb24gPT09ICdmaXhlZCcgJiYgY3MuekluZGV4ID4gMTAwKTtcbn1cblxuZnVuY3Rpb24gaXNCdXR0b24oZWwpIHtcbiAgaWYgKGVsLnRhZ05hbWUgPT09ICdCVVRUT04nIHx8IChlbC50YWdOYW1lID09PSAnSU5QVVQnICYmIGVsLmdldEF0dHJpYnV0ZSgndHlwZScpID09PSAnYnV0dG9uJykpIHtcbiAgICByZXR1cm4gdHJ1ZTtcbiAgfVxuICBpZiAoZWwudGFnTmFtZSA9PT0gJ0EnKSB7XG4gICAgcmV0dXJuIEFycmF5LmZyb20oZWwuY2xhc3NMaXN0KS5zb21lKChjbHMpID0+IGNscy5tYXRjaCgvYnV0dG9ufGN0YS8pKTtcbiAgfVxuICByZXR1cm4gZWwuZ2V0QXR0cmlidXRlKCdyb2xlJykgPT09ICdidXR0b24nO1xufVxuXG5mdW5jdGlvbiBzcmNDb250ZXh0KGVsKSB7XG4gIGNvbnN0IGZvcm0gPSBlbC5jbG9zZXN0KCdmb3JtJyk7XG4gIGlmIChmb3JtKSB7XG4gICAgY29uc3QgaWQgPSBmb3JtLmdldEF0dHJpYnV0ZSgnaWQnKTtcbiAgICBpZiAoaWQpIHtcbiAgICAgIHJldHVybiBgZm9ybSMke0NTUy5lc2NhcGUoaWQpfWA7XG4gICAgfVxuICAgIHJldHVybiBgZm9ybSR7Zm9ybS5jbGFzc0xpc3QubGVuZ3RoID4gMCA/IGAuJHtDU1MuZXNjYXBlKGZvcm0uY2xhc3NMaXN0WzBdKX1gIDogJyd9YDtcbiAgfVxuICBjb25zdCBibG9jayA9IGVsLmNsb3Nlc3QoJy5ibG9ja1tkYXRhLWJsb2NrLW5hbWVdJyk7XG4gIHJldHVybiAoKGJsb2NrICYmIGAuJHtibG9jay5nZXRBdHRyaWJ1dGUoJ2RhdGEtYmxvY2stbmFtZScpfWApXG4gICAgfHwgKHdhbGsoZWwsIGlzRGlhbG9nKSAmJiAnZGlhbG9nJylcbiAgICB8fCAod2FsayhlbCwgKGUpID0+IGUudGFnTmFtZSAmJiBlLnRhZ05hbWUuaW5jbHVkZXMoJy0nKSAmJiBlLnRhZ05hbWUudG9Mb3dlckNhc2UoKSkpXG4gICAgfHwgWyduYXYnLCAnaGVhZGVyJywgJ2Zvb3RlcicsICdhc2lkZSddLmZpbmQoKHQpID0+IGVsLmNsb3Nlc3QodCkpXG4gICAgfHwgd2FsayhlbCwgKGUpID0+IGUuaWQgJiYgYCMke0NTUy5lc2NhcGUoZS5pZCl9YCkpO1xufVxuXG5mdW5jdGlvbiBzcmNFbGVtZW50KGVsKSB7XG4gIGNvbnN0IGYgPSBlbC5jbG9zZXN0KCdmb3JtJyk7XG4gIGlmIChmICYmIEFycmF5LmZyb20oZi5lbGVtZW50cykuaW5jbHVkZXMoZWwpKSB7XG4gICAgcmV0dXJuIChlbC50YWdOYW1lLnRvTG93ZXJDYXNlKClcbiAgICAgICsgKFsnSU5QVVQnLCAnQlVUVE9OJ10uaW5jbHVkZXMoZWwudGFnTmFtZSlcbiAgICAgICAgPyBgW3R5cGU9JyR7ZWwuZ2V0QXR0cmlidXRlKCd0eXBlJykgfHwgJyd9J11gXG4gICAgICAgIDogJycpKTtcbiAgfVxuICByZXR1cm4gKHdhbGsoZWwsIGlzQnV0dG9uKSAmJiAnYnV0dG9uJylcbiAgICB8fCAoZWwudGFnTmFtZS50b0xvd2VyQ2FzZSgpLm1hdGNoKC9eKGF8aW1nfHZpZGVvfGZvcm0pJC8pICYmIGVsLnRhZ05hbWUudG9Mb3dlckNhc2UoKSk7XG59XG5cbmZ1bmN0aW9uIHNyY0lkKGVsKSB7XG4gIHJldHVybiAoZWwuaWQgJiYgYCMke0NTUy5lc2NhcGUoZWwuaWQpfWApXG4gICAgfHwgKGVsLmdldEF0dHJpYnV0ZSgnZGF0YS1ibG9jay1uYW1lJykgJiYgYC4ke2VsLmdldEF0dHJpYnV0ZSgnZGF0YS1ibG9jay1uYW1lJyl9YClcbiAgICB8fCAoZWwuY2xhc3NMaXN0Lmxlbmd0aCA+IDAgJiYgYC4ke0NTUy5lc2NhcGUoZWwuY2xhc3NMaXN0WzBdKX1gKTtcbn1cblxuZXhwb3J0IGNvbnN0IHNvdXJjZVNlbGVjdG9yID0gKGVsKSA9PiB7XG4gIHRyeSB7XG4gICAgaWYgKCFlbCB8fCBlbCA9PT0gZG9jdW1lbnQuYm9keSB8fCBlbCA9PT0gZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50KSB7XG4gICAgICByZXR1cm4gdW5kZWZpbmVkO1xuICAgIH1cbiAgICBpZiAoZWwuZ2V0QXR0cmlidXRlKCdkYXRhLXJ1bS1zb3VyY2UnKSkge1xuICAgICAgcmV0dXJuIGVsLmdldEF0dHJpYnV0ZSgnZGF0YS1ydW0tc291cmNlJyk7XG4gICAgfVxuICAgIGNvbnN0IGN0eCA9IHNyY0NvbnRleHQoZWwucGFyZW50RWxlbWVudCkgfHwgJyc7XG4gICAgY29uc3QgbmFtZSA9IHNyY0VsZW1lbnQoZWwpIHx8ICcnO1xuICAgIGNvbnN0IGlkID0gc3JjSWQoZWwpIHx8ICcnO1xuICAgIHJldHVybiBgJHtjdHh9ICR7bmFtZX0ke2lkfWAudHJpbSgpIHx8IGBcIiR7ZWwudGV4dENvbnRlbnQuc3Vic3RyaW5nKDAsIDEwKX1cImA7XG4gICAgLyogYzggaWdub3JlIG5leHQgMyAqL1xuICB9IGNhdGNoIChlcnJvcikge1xuICAgIHJldHVybiBudWxsO1xuICB9XG59O1xuIiwiLypcbiAqIENvcHlyaWdodCAyMDI2IEFkb2JlLiBBbGwgcmlnaHRzIHJlc2VydmVkLlxuICogVGhpcyBmaWxlIGlzIGxpY2Vuc2VkIHRvIHlvdSB1bmRlciB0aGUgQXBhY2hlIExpY2Vuc2UsIFZlcnNpb24gMi4wICh0aGUgXCJMaWNlbnNlXCIpO1xuICogeW91IG1heSBub3QgdXNlIHRoaXMgZmlsZSBleGNlcHQgaW4gY29tcGxpYW5jZSB3aXRoIHRoZSBMaWNlbnNlLiBZb3UgbWF5IG9idGFpbiBhIGNvcHlcbiAqIG9mIHRoZSBMaWNlbnNlIGF0IGh0dHA6Ly93d3cuYXBhY2hlLm9yZy9saWNlbnNlcy9MSUNFTlNFLTIuMFxuICpcbiAqIFVubGVzcyByZXF1aXJlZCBieSBhcHBsaWNhYmxlIGxhdyBvciBhZ3JlZWQgdG8gaW4gd3JpdGluZywgc29mdHdhcmUgZGlzdHJpYnV0ZWQgdW5kZXJcbiAqIHRoZSBMaWNlbnNlIGlzIGRpc3RyaWJ1dGVkIG9uIGFuIFwiQVMgSVNcIiBCQVNJUywgV0lUSE9VVCBXQVJSQU5USUVTIE9SIFJFUFJFU0VOVEFUSU9OU1xuICogT0YgQU5ZIEtJTkQsIGVpdGhlciBleHByZXNzIG9yIGltcGxpZWQuIFNlZSB0aGUgTGljZW5zZSBmb3IgdGhlIHNwZWNpZmljIGxhbmd1YWdlXG4gKiBnb3Zlcm5pbmcgcGVybWlzc2lvbnMgYW5kIGxpbWl0YXRpb25zIHVuZGVyIHRoZSBMaWNlbnNlLlxuICovXG5cbi8vIFJlYWQgb25seSB0aGUgcmVxdWVzdGVkIHZhbHVlLiBTdG9yYWdlIGNhbiBiZSB1bmF2YWlsYWJsZSBpbiBzYW5kYm94ZWQgZG9jdW1lbnRzLlxuZXhwb3J0IGZ1bmN0aW9uIGdldENvb2tpZShuYW1lKSB7XG4gIHRyeSB7XG4gICAgY29uc3QgbWF0Y2hlcyA9IGRvY3VtZW50LmNvb2tpZS5zcGxpdCgnOycpLm1hcCgoYykgPT4gYy50cmltKCkpXG4gICAgICAuZmlsdGVyKChjKSA9PiBjLnN0YXJ0c1dpdGgoYCR7bmFtZX09YCkpO1xuICAgIGlmICghbWF0Y2hlcy5sZW5ndGgpIHtcbiAgICAgIHJldHVybiB1bmRlZmluZWQ7XG4gICAgfVxuICAgIC8vIG51bGwgZGlzdGluZ3Vpc2hlcyBhbiBhbWJpZ3VvdXMgY29va2llIGZyb20gYW4gYWJzZW50IG9uZSAodW5kZWZpbmVkKS5cbiAgICByZXR1cm4gbWF0Y2hlcy5sZW5ndGggPT09IDEgPyBtYXRjaGVzWzBdLnNsaWNlKG5hbWUubGVuZ3RoICsgMSkgOiBudWxsO1xuICB9IGNhdGNoIHtcbiAgICByZXR1cm4gdW5kZWZpbmVkO1xuICB9XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBnZXRMb2NhbFN0b3JhZ2UobmFtZSkge1xuICB0cnkge1xuICAgIHJldHVybiB3aW5kb3cubG9jYWxTdG9yYWdlLmdldEl0ZW0obmFtZSk7XG4gIH0gY2F0Y2gge1xuICAgIHJldHVybiBudWxsO1xuICB9XG59XG5cbi8vIFJlcXVpcmVkIGNhdGVnb3JpZXMgbXVzdCBiZSByZW1vdmVkIGJ5IHRoZSBwcm92aWRlciBiZWZvcmUgY2FsbGluZyB0aGlzIGhlbHBlci5cbi8vIEluY29tcGxldGUsIGFtYmlndW91cyBvciBlbXB0eSBzZXRzIG11c3Qgbm90IGJlY29tZSBhIGdyYW50IG9yIGEgcmVqZWN0aW9uLlxuZXhwb3J0IGZ1bmN0aW9uIGNsYXNzaWZ5Q29uc2VudChjaG9pY2VzKSB7XG4gIGlmICghY2hvaWNlcy5sZW5ndGggfHwgY2hvaWNlcy5sZW5ndGggPiA2NCB8fCBjaG9pY2VzLnNvbWUoKHYpID0+IHR5cGVvZiB2ICE9PSAnYm9vbGVhbicpKSB7XG4gICAgcmV0dXJuIHVuZGVmaW5lZDtcbiAgfVxuICBpZiAoY2hvaWNlcy5ldmVyeShCb29sZWFuKSkge1xuICAgIHJldHVybiAnZ3JhbnRlZCc7XG4gIH1cbiAgaWYgKGNob2ljZXMuc29tZShCb29sZWFuKSkge1xuICAgIHJldHVybiAnY3VzdG9taXplZCc7XG4gIH1cbiAgcmV0dXJuICdyZWplY3RlZCc7XG59XG4iLCIvKlxuICogQ29weXJpZ2h0IDIwMjQgQWRvYmUuIEFsbCByaWdodHMgcmVzZXJ2ZWQuXG4gKiBUaGlzIGZpbGUgaXMgbGljZW5zZWQgdG8geW91IHVuZGVyIHRoZSBBcGFjaGUgTGljZW5zZSwgVmVyc2lvbiAyLjAgKHRoZSBcIkxpY2Vuc2VcIik7XG4gKiB5b3UgbWF5IG5vdCB1c2UgdGhpcyBmaWxlIGV4Y2VwdCBpbiBjb21wbGlhbmNlIHdpdGggdGhlIExpY2Vuc2UuIFlvdSBtYXkgb2J0YWluIGEgY29weVxuICogb2YgdGhlIExpY2Vuc2UgYXQgaHR0cDovL3d3dy5hcGFjaGUub3JnL2xpY2Vuc2VzL0xJQ0VOU0UtMi4wXG4gKlxuICogVW5sZXNzIHJlcXVpcmVkIGJ5IGFwcGxpY2FibGUgbGF3IG9yIGFncmVlZCB0byBpbiB3cml0aW5nLCBzb2Z0d2FyZSBkaXN0cmlidXRlZCB1bmRlclxuICogdGhlIExpY2Vuc2UgaXMgZGlzdHJpYnV0ZWQgb24gYW4gXCJBUyBJU1wiIEJBU0lTLCBXSVRIT1VUIFdBUlJBTlRJRVMgT1IgUkVQUkVTRU5UQVRJT05TXG4gKiBPRiBBTlkgS0lORCwgZWl0aGVyIGV4cHJlc3Mgb3IgaW1wbGllZC4gU2VlIHRoZSBMaWNlbnNlIGZvciB0aGUgc3BlY2lmaWMgbGFuZ3VhZ2VcbiAqIGdvdmVybmluZyBwZXJtaXNzaW9ucyBhbmQgbGltaXRhdGlvbnMgdW5kZXIgdGhlIExpY2Vuc2UuXG4gKi9cbi8qIGVzbGludC1lbnYgYnJvd3NlciAqL1xuXG5pbXBvcnQgeyBLTk9XTl9QUk9QRVJUSUVTLCBERUZBVUxUX1RSQUNLSU5HX0VWRU5UUyB9IGZyb20gJy4vZGVmYXVsdHMuanMnO1xuaW1wb3J0IHsgdXJsU2FuaXRpemVycyB9IGZyb20gJy4vdXRpbHMuanMnO1xuaW1wb3J0IHsgdGFyZ2V0U2VsZWN0b3IsIHNvdXJjZVNlbGVjdG9yLCB1bnRydXN0ZWRDbGlja1BheWxvYWQgfSBmcm9tICcuL2RvbS5qcyc7XG5pbXBvcnQgeyBmZmxhZ3MgfSBmcm9tICcuL2ZmbGFncy5qcyc7XG5pbXBvcnQgeyBnZXRDb29raWUsIGdldExvY2FsU3RvcmFnZSB9IGZyb20gJy4vY29uc2VudC5qcyc7XG5cbmNvbnN0IHsgc2FtcGxlUlVNLCBxdWV1ZSwgaXNTZWxlY3RlZCB9ID0gKHdpbmRvdy5obHggJiYgd2luZG93LmhseC5ydW0pID8gd2luZG93LmhseC5ydW1cbiAgLyogYzggaWdub3JlIG5leHQgKi8gOiB7fTtcblxuY29uc3QgY3JlYXRlTU8gPSAoY2IpID0+ICh3aW5kb3cuTXV0YXRpb25PYnNlcnZlciA/IG5ldyBNdXRhdGlvbk9ic2VydmVyKGNiKVxuLyogYzggaWdub3JlIG5leHQgKi8gOiB7fSk7XG5cbi8vIGJsb2NrcyAmIG1lZGlhIG11dGF0aW9uIG9ic2VydmVyc1xuLy8gZXNsaW50LWRpc2FibGUtbmV4dC1saW5lIG5vLXVzZS1iZWZvcmUtZGVmaW5lXG5jb25zdCBbYmxvY2tzTU8sIG1lZGlhTU9dID0gW2Jsb2Nrc01DQiwgbWVkaWFNQ0JdLm1hcChjcmVhdGVNTyk7XG5cbi8vIENoZWNrIGZvciB0aGUgcHJlc2VuY2Ugb2YgYSBnaXZlbiBjb29raWVcbmNvbnN0IGhhc0Nvb2tpZSA9IChrZXkpID0+IGdldENvb2tpZShrZXkpICE9PSB1bmRlZmluZWQ7XG5cbi8vIFNldCB0aGUgYmFzZSBwYXRoIGZvciB0aGUgcGx1Z2luc1xuY29uc3QgcGx1Z2luQmFzZSA9IG5ldyBVUkwoZG9jdW1lbnQuY3VycmVudFNjcmlwdC5zcmMpLmhyZWYucmVwbGFjZSgvaW5kZXgoXFwubWFwKT9cXC5qcy8sICdwbHVnaW5zJyk7XG5cbmNvbnN0IENPTlNFTlRfUFJPVklERVJTID0gW1xuICB7XG4gICAgbmFtZTogJ29uZXRydXN0JyxcbiAgICBkZXRlY3Q6ICgpID0+IFsnT3B0YW5vbkFsZXJ0Qm94Q2xvc2VkJywgJ09wdGFub25Db25zZW50J10uc29tZShoYXNDb29raWUpIHx8IGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3IoJyNvbmV0cnVzdC1iYW5uZXItc2RrLCAjb25ldHJ1c3QtcGMtc2RrJyksXG4gIH0sXG4gIHtcbiAgICBuYW1lOiAndHJ1c3RhcmMnLFxuICAgIGRldGVjdDogKCkgPT4gWydub3RpY2VfZ2Rwcl9wcmVmcycsICdub3RpY2VfcHJlZmVyZW5jZXMnXS5zb21lKGhhc0Nvb2tpZSkgfHwgZG9jdW1lbnQucXVlcnlTZWxlY3RvcignI3RydXN0ZS1jb25zZW50LXRyYWNrJyksXG4gIH0sXG4gIHtcbiAgICBuYW1lOiAndXNlcmNlbnRyaWNzJyxcbiAgICBkZXRlY3Q6ICgpID0+IGdldExvY2FsU3RvcmFnZSgndWNfZ2NtJykgfHwgaGFzQ29va2llKCd1Y19jb25zZW50X3N0YXR1c19lc3NlbnRpYWwnKSB8fCBkb2N1bWVudC5xdWVyeVNlbGVjdG9yKCcjdXNlcmNlbnRyaWNzLXJvb3QnKSxcbiAgfSxcbl07XG5cbmNvbnN0IGdldENvbnNlbnQgPSAoKSA9PiBDT05TRU5UX1BST1ZJREVSUy5maW5kKCh7IGRldGVjdCB9KSA9PiBkZXRlY3QoKSk7XG5jb25zdCBib2R5Q2hpbGRNTyA9IHtcbiAgdGFyZ2V0OiBkb2N1bWVudC5ib2R5LFxuICBvcHRpb25zOiB7IGF0dHJpYnV0ZXM6IGZhbHNlLCBjaGlsZExpc3Q6IHRydWUsIHN1YnRyZWU6IGZhbHNlIH0sXG59O1xuXG5jb25zdCBQTFVHSU5TID0ge1xuICBjd3Y6IGAke3BsdWdpbkJhc2V9L2N3di5qc2AsXG4gIGExMXk6IGAke3BsdWdpbkJhc2V9L2ExMXkuanNgLFxuICAvLyBJbnRlcmFjdGl2ZSBlbGVtZW50c1xuICBmb3JtOiB7XG4gICAgdXJsOiBgJHtwbHVnaW5CYXNlfS9mb3JtLmpzYCxcbiAgICAvLyBsb29rcyBvbmx5IGF0IHRoZSBhZGRlZCBub2RlcywgaWYgdGhlcmUgYXJlIGFueTogdGhpcyBydW5zIG9uIGV2ZXJ5IGNoYW5nZSBvZiB0aGUgcGFnZVxuICAgIHdoZW46ICh7IGFkZGVkID0gW2RvY3VtZW50LmJvZHldIH0pID0+IGFkZGVkXG4gICAgICAuc29tZSgobikgPT4gbi5tYXRjaGVzICYmIChuLm1hdGNoZXMoJ2Zvcm0nKSB8fCBuLnF1ZXJ5U2VsZWN0b3IoJ2Zvcm0nKSkpLFxuICAgIC8vIHdhdGNoZXMgdGhlIHdob2xlIHBhZ2UgdW50aWwgdGhlIGZpcnN0IGZvcm0gaXMgYWRkZWQsIHNvIGl0IGlzbid0IGJsb2NrIGRlcGVuZGVudFxuICAgIG1vUGFyYW1zOiB7IHRhcmdldDogZG9jdW1lbnQuYm9keSwgb3B0aW9uczogeyBjaGlsZExpc3Q6IHRydWUsIHN1YnRyZWU6IHRydWUgfSB9LFxuICB9LFxuICByZWRpcmVjdDoge1xuICAgIHVybDogYCR7cGx1Z2luQmFzZX0vcmVkaXJlY3QuanNgLFxuICAgIHdoZW46ICh7IHBlcmZFbnRyeTogcGUsIHVybFBhcmFtZXRlcnM6IHVzcCB9KSA9PiAoXG4gICAgICBwZSAmJiAodXNwLmdldCgncmVkaXJlY3RfZnJvbScpIHx8IHBlLnJlZGlyZWN0Q291bnQgPiAwIHx8IHBlLmZldGNoU3RhcnQgPiA1MClcbiAgICApLFxuICB9LFxuICB2aWRlbzogeyB1cmw6IGAke3BsdWdpbkJhc2V9L3ZpZGVvLmpzYCwgd2hlbjogKCkgPT4gZG9jdW1lbnQucXVlcnlTZWxlY3RvcigndmlkZW8nKSwgaXNCbG9ja0RlcGVuZGVudDogdHJ1ZSB9LFxuICB3ZWJjb21wb25lbnQ6IHtcbiAgICB1cmw6IGAke3BsdWdpbkJhc2V9L3dlYmNvbXBvbmVudC5qc2AsXG4gICAgd2hlbjogKCkgPT4gWy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoJyonKV0uc29tZSgoZWwpID0+IGVsLnRhZ05hbWUgJiYgZWwudGFnTmFtZS5pbmNsdWRlcygnLScpKSxcbiAgICBpc0Jsb2NrRGVwZW5kZW50OiB0cnVlLFxuICB9LFxuICBzb2Z0bmF2OiB7IHVybDogYCR7cGx1Z2luQmFzZX0vc29mdG5hdi5qc2AsIHdoZW46ICh7IGZmbGFnczogZiB9KSA9PiBmLmhhcygnc29mdG5hdicpIH0sXG4gIC8vIE1hcnRlY2hcbiAgbWFydGVjaDogeyB1cmw6IGAke3BsdWdpbkJhc2V9L21hcnRlY2guanNgLCB3aGVuOiAoeyB1cmxQYXJhbWV0ZXJzIH0pID0+IHVybFBhcmFtZXRlcnMuc2l6ZSA+IDAgfSxcbiAgY29uc2VudDoge1xuICAgIHdoZW46ICgpID0+IGdldENvbnNlbnQoKSxcbiAgICBpc0Jsb2NrRGVwZW5kZW50OiB0cnVlLFxuICAgIG1vUGFyYW1zOiBib2R5Q2hpbGRNTyxcbiAgfSxcbiAgLy8gdGVzdDogYnJva2VuLXBsdWdpblxufTtcblxuY29uc3QgTUFYX0VWID0gMTAyMztcblxuY29uc3Qgdm1EZWR1cGUgPSBuZXcgU2V0KCk7XG5cbmZ1bmN0aW9uIGdldEludGVyc2VjdGlvbk9ic2VydmVyKGNoZWNrcG9pbnQpIHtcbiAgLyogYzggaWdub3JlIG5leHQgMyAqL1xuICBpZiAoIXdpbmRvdy5JbnRlcnNlY3Rpb25PYnNlcnZlcikge1xuICAgIHJldHVybiBudWxsO1xuICB9XG4gIGNvbnN0IG9icyA9IG5ldyBJbnRlcnNlY3Rpb25PYnNlcnZlcigoZW50cmllcykgPT4ge1xuICAgIHRyeSB7XG4gICAgICBlbnRyaWVzXG4gICAgICAgIC5maWx0ZXIoKGUpID0+IGUuaXNJbnRlcnNlY3RpbmcpXG4gICAgICAgIC5mb3JFYWNoKChlKSA9PiB7XG4gICAgICAgICAgb2JzLnVub2JzZXJ2ZShlLnRhcmdldCk7IC8vIG9ic2VydmUgb25seSBvbmNlXG4gICAgICAgICAgY29uc3QgdGFyZ2V0ID0gdGFyZ2V0U2VsZWN0b3IoZS50YXJnZXQpO1xuICAgICAgICAgIGNvbnN0IHNvdXJjZSA9IHNvdXJjZVNlbGVjdG9yKGUudGFyZ2V0KTtcbiAgICAgICAgICBpZiAoY2hlY2twb2ludCA9PT0gJ3ZpZXdtZWRpYScpIHtcbiAgICAgICAgICAgIGNvbnN0IGtleSA9IGAke3NvdXJjZX1cXDAke3RhcmdldH1gO1xuICAgICAgICAgICAgaWYgKHZtRGVkdXBlLmhhcyhrZXkpKSB7XG4gICAgICAgICAgICAgIHJldHVybjtcbiAgICAgICAgICAgIH1cbiAgICAgICAgICAgIGlmICh2bURlZHVwZS5zaXplIDwgTUFYX0VWKSB7XG4gICAgICAgICAgICAgIHZtRGVkdXBlLmFkZChrZXkpO1xuICAgICAgICAgICAgfVxuICAgICAgICAgIH1cbiAgICAgICAgICBzYW1wbGVSVU0oY2hlY2twb2ludCwgeyB0YXJnZXQsIHNvdXJjZSB9KTtcbiAgICAgICAgfSk7XG4gICAgICAvKiBjOCBpZ25vcmUgbmV4dCAzICovXG4gICAgfSBjYXRjaCAoZXJyb3IpIHtcbiAgICAgIC8vIHNvbWV0aGluZyB3ZW50IHdyb25nXG4gICAgfVxuICB9KTtcbiAgcmV0dXJuIG9icztcbn1cblxuY29uc3QgUExVR0lOX1BBUkFNUyA9IHtcbiAgY29udGV4dDogZG9jdW1lbnQuYm9keSxcbiAgZmZsYWdzLFxuICBzYW1wbGVSVU0sXG4gIHNvdXJjZVNlbGVjdG9yLFxuICB0YXJnZXRTZWxlY3RvcixcbiAgdW50cnVzdGVkQ2xpY2tQYXlsb2FkLFxuICBnZXRJbnRlcnNlY3Rpb25PYnNlcnZlcixcbiAgY3JlYXRlTU8sXG59O1xuXG5jb25zdCBwbHVnaW5DYWNoZSA9IG5ldyBNYXAoKTtcblxuZnVuY3Rpb24gbG9hZFBsdWdpbihrZXksIHBhcmFtcykge1xuICBjb25zdCBwbHVnaW4gPSBQTFVHSU5TW2tleV07XG4gIGNvbnN0IHVzcCA9IG5ldyBVUkxTZWFyY2hQYXJhbXMod2luZG93LmxvY2F0aW9uLnNlYXJjaCk7XG4gIGlmICghcGx1Z2luQ2FjaGUuaGFzKGtleSkgJiYgcGx1Z2luLndoZW4gJiYgIXBsdWdpbi53aGVuKHsgLi4ucGFyYW1zLCB1cmxQYXJhbWV0ZXJzOiB1c3AgfSkpIHtcbiAgICBpZiAocGx1Z2luLm1vUGFyYW1zICYmICFwbHVnaW4uaXNCZWluZ09ic2VydmVkKSB7XG4gICAgICAvLyBlc2xpbnQtZGlzYWJsZS1uZXh0LWxpbmUgbm8tdXNlLWJlZm9yZS1kZWZpbmVcbiAgICAgIGNyZWF0ZVBsdWdpbk1PKGtleSwgcGFyYW1zLCB1c3ApO1xuICAgIH1cbiAgICByZXR1cm4gbnVsbDtcbiAgfVxuICBpZiAoa2V5ID09PSAnY29uc2VudCcpIHtcbiAgICBwbHVnaW4udXJsID0gYCR7cGx1Z2luQmFzZX0vJHtnZXRDb25zZW50KCkubmFtZX0uanNgO1xuICB9XG5cbiAgaWYgKCFwbHVnaW5DYWNoZS5oYXMoa2V5KSkge1xuICAgIHBsdWdpbkNhY2hlLnNldChrZXksIGltcG9ydChgJHtwbHVnaW4udXJsIHx8IHBsdWdpbn1gKSk7XG4gIH1cblxuICByZXR1cm4gcGx1Z2luQ2FjaGUuZ2V0KGtleSlcbiAgICAudGhlbigocCkgPT4gKHAuZGVmYXVsdCAmJiBwLmRlZmF1bHQocGFyYW1zKSkgfHwgKHR5cGVvZiBwID09PSAnZnVuY3Rpb24nICYmIHAocGFyYW1zKSkpXG4gICAgLmNhdGNoKCgpID0+IHsgLyogc2lsZW50IHBsdWdpbiBlcnJvciBjYXRjaGluZyAqLyB9KTtcbn1cblxuZnVuY3Rpb24gbG9hZFBsdWdpbnMoZmlsdGVyID0gKCkgPT4gdHJ1ZSwgcGFyYW1zID0gUExVR0lOX1BBUkFNUykge1xuICBPYmplY3QuZW50cmllcyhQTFVHSU5TKVxuICAgIC5maWx0ZXIoKFssIHBsdWdpbl0pID0+IGZpbHRlcihwbHVnaW4pKVxuICAgIC5tYXAoKFtrZXldKSA9PiBsb2FkUGx1Z2luKGtleSwgcGFyYW1zKSk7XG59XG5cbmZ1bmN0aW9uIGNyZWF0ZVBsdWdpbk1PKGtleSwgcGFyYW1zLCB1c3ApIHtcbiAgY29uc3QgcGx1Z2luID0gUExVR0lOU1trZXldO1xuICBjb25zdCBvYnMgPSBjcmVhdGVNTygobXV0YXRpb25zKSA9PiB7XG4gICAgY29uc3QgYWRkZWQgPSBtdXRhdGlvbnMuZmxhdE1hcCgobSkgPT4gWy4uLm0uYWRkZWROb2Rlc10pO1xuICAgIGlmIChwbHVnaW4ud2hlbih7IHVybFBhcmFtZXRlcnM6IHVzcCwgYWRkZWQgfSkpIHtcbiAgICAgIHBsdWdpbi5pc0JlaW5nT2JzZXJ2ZWQgPSBmYWxzZTtcbiAgICAgIG9icy5kaXNjb25uZWN0KCk7XG4gICAgICBsb2FkUGx1Z2luKGtleSwgcGFyYW1zKTtcbiAgICB9XG4gIH0pO1xuXG4gIGlmIChvYnMgaW5zdGFuY2VvZiBNdXRhdGlvbk9ic2VydmVyKSB7XG4gICAgcGx1Z2luLmlzQmVpbmdPYnNlcnZlZCA9IHRydWU7XG4gICAgb2JzLm9ic2VydmUoXG4gICAgICBwbHVnaW4ubW9QYXJhbXMudGFyZ2V0LFxuICAgICAgcGx1Z2luLm1vUGFyYW1zLm9wdGlvbnMsXG4gICAgKTtcbiAgfVxufVxuXG4vKipcbiAqIE1heGltdW0gbnVtYmVyIG9mIGV2ZW50cy4gVGhlIGZpcnN0IGNhbGwgd2lsbCBiZSBtYWRlIGJ5IHJ1bS1qcyxcbiAqIGxlYXZpbmcgTUFYX0VWIGZvciB0aGUgZW5oYW5jZXIgdG8gdHJhY2tcbiAqL1xubGV0IG1heEV2ZW50cyA9IE1BWF9FVjtcblxuZnVuY3Rpb24gdHJhY2tDaGVja3BvaW50KGNoZWNrcG9pbnQsIGRhdGEsIHQpIHtcbiAgY29uc3QgeyB3ZWlnaHQsIGlkIH0gPSB3aW5kb3cuaGx4LnJ1bTtcbiAgaWYgKGlzU2VsZWN0ZWQgJiYgbWF4RXZlbnRzKSB7XG4gICAgbWF4RXZlbnRzIC09IDE7XG4gICAgLy8gZXNsaW50LWRpc2FibGUtbmV4dC1saW5lIG9iamVjdC1jdXJseS1uZXdsaW5lLCBtYXgtbGVuXG4gICAgY29uc3QgYm9keSA9IEpTT04uc3RyaW5naWZ5KHsgd2VpZ2h0LCBpZCwgcmVmZXJlcjogdXJsU2FuaXRpemVyc1t3aW5kb3cuaGx4LlJVTV9NQVNLX1VSTCB8fCAncGF0aCddKCksIGNoZWNrcG9pbnQsIHQsIC4uLmRhdGEgfSwgS05PV05fUFJPUEVSVElFUyk7XG4gICAgY29uc3QgdXJsUGFyYW1zID0gd2luZG93LlJVTV9QQVJBTVMgPyBgPyR7bmV3IFVSTFNlYXJjaFBhcmFtcyh3aW5kb3cuUlVNX1BBUkFNUykudG9TdHJpbmcoKX1gIDogJyc7XG4gICAgY29uc3QgeyBocmVmOiB1cmwsIG9yaWdpbiB9ID0gbmV3IFVSTChgLnJ1bS8ke3dlaWdodH0ke3VybFBhcmFtcy5sZW5ndGggPiAxID8gdXJsUGFyYW1zIDogJyd9YCwgc2FtcGxlUlVNLmNvbGxlY3RCYXNlVVJMKTtcbiAgICBpZiAod2luZG93LmxvY2F0aW9uLm9yaWdpbiA9PT0gb3JpZ2luKSB7XG4gICAgICBjb25zdCBoZWFkZXJzID0geyB0eXBlOiAnYXBwbGljYXRpb24vanNvbicgfTtcbiAgICAgIG5hdmlnYXRvci5zZW5kQmVhY29uKHVybCwgbmV3IEJsb2IoW2JvZHldLCBoZWFkZXJzKSk7XG4gICAgICAvKiBjOCBpZ25vcmUgbmV4dCAzICovXG4gICAgfSBlbHNlIHtcbiAgICAgIG5hdmlnYXRvci5zZW5kQmVhY29uKHVybCwgYm9keSk7XG4gICAgfVxuICAgIC8vIGVzbGludC1kaXNhYmxlLW5leHQtbGluZSBuby1jb25zb2xlXG4gICAgY29uc29sZS5kZWJ1ZyhgcGluZzoke2NoZWNrcG9pbnR9YCwgZGF0YSk7XG4gIH1cbn1cblxuZnVuY3Rpb24gcHJvY2Vzc1F1ZXVlKCkge1xuICB3aGlsZSAocXVldWUgJiYgcXVldWUubGVuZ3RoKSB7XG4gICAgY29uc3QgY2sgPSBxdWV1ZS5zaGlmdCgpO1xuICAgIHRyYWNrQ2hlY2twb2ludCguLi5jayk7XG4gIH1cbn1cblxuZnVuY3Rpb24gYWRkTmF2aWdhdGlvblRyYWNraW5nKCkge1xuICAvLyBlbnRlciBjaGVja3BvaW50IHdoZW4gcmVmZXJyZXIgaXMgbm90IHRoZSBjdXJyZW50IHBhZ2UgdXJsXG4gIGNvbnN0IG5hdmlnYXRlID0gKHNvdXJjZSwgdHlwZSwgcGVyZkVudHJ5KSA9PiB7XG4gICAgLy8gZXNsaW50LWRpc2FibGUtbmV4dC1saW5lIG9iamVjdC1jdXJseS1uZXdsaW5lLCBtYXgtbGVuXG4gICAgY29uc3QgcGF5bG9hZCA9IHsgc291cmNlOiBzb3VyY2UgJiYgdXJsU2FuaXRpemVycy5wYXRoKHNvdXJjZSksIHRhcmdldDogZG9jdW1lbnQudmlzaWJpbGl0eVN0YXRlIH07XG4gICAgLyogYzggaWdub3JlIG5leHQgMTMgKi9cbiAgICAvLyBwcmVyZW5kZXJpbmcgY2Fubm90IGJlIHRlc3RlZCB5ZXQgd2l0aCBoZWFkbGVzcyBicm93c2Vyc1xuICAgIGlmIChkb2N1bWVudC5wcmVyZW5kZXJpbmcpIHtcbiAgICAgIC8vIGxpc3RlbiBmb3IgXCJhY3RpdmF0aW9uXCIgb2YgdGhlIGN1cnJlbnQgcHJlLXJlbmRlcmVkIHBhZ2VcbiAgICAgIGRvY3VtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ3ByZXJlbmRlcmluZ2NoYW5nZScsICgpID0+IHtcbiAgICAgICAgLy8gcHJlLXJlbmRlcmVkIHBhZ2UgaXMgbm93IFwiYWN0aXZhdGVkXCJcbiAgICAgICAgcGF5bG9hZC50YXJnZXQgPSAncHJlcmVuZGVyZWQnO1xuICAgICAgICBzYW1wbGVSVU0oJ25hdmlnYXRlJywgcGF5bG9hZCk7IC8vIHByZXJlbmRlcmVkIG5hdmlnYXRpb25cbiAgICAgIH0sIHtcbiAgICAgICAgb25jZTogdHJ1ZSxcbiAgICAgIH0pO1xuICAgICAgaWYgKHR5cGUgPT09ICduYXZpZ2F0ZScpIHtcbiAgICAgICAgc2FtcGxlUlVNKCdwcmVyZW5kZXInLCBwYXlsb2FkKTsgLy8gcHJlcmVuZGVyaW5nIHBhZ2VcbiAgICAgIH1cbiAgICB9IGVsc2UgaWYgKHR5cGUgPT09ICdyZWxvYWQnIHx8IHNvdXJjZSA9PT0gd2luZG93LmxvY2F0aW9uLmhyZWYpIHtcbiAgICAgIHNhbXBsZVJVTSgncmVsb2FkJywgcGF5bG9hZCk7XG4gICAgfSBlbHNlIGlmICh0eXBlICYmIHR5cGUgIT09ICduYXZpZ2F0ZScpIHtcbiAgICAgIHNhbXBsZVJVTSh0eXBlLCBwYXlsb2FkKTsgLy8gYmFjaywgZm9yd2FyZCwgcHJlcmVuZGVyLCBldGMuXG4gICAgfSBlbHNlIGlmIChzb3VyY2UgJiYgd2luZG93LmxvY2F0aW9uLm9yaWdpbiA9PT0gbmV3IFVSTChzb3VyY2UpLm9yaWdpbikge1xuICAgICAgc2FtcGxlUlVNKCduYXZpZ2F0ZScsIHBheWxvYWQpOyAvLyBpbnRlcm5hbCBuYXZpZ2F0aW9uXG4gICAgfSBlbHNlIHtcbiAgICAgIHNhbXBsZVJVTSgnZW50ZXInLCBwYXlsb2FkKTsgLy8gZW50ZXIgc2l0ZVxuICAgIH1cbiAgICBsb2FkUGx1Z2luKCdyZWRpcmVjdCcsIHsgLi4uUExVR0lOX1BBUkFNUywgcGVyZkVudHJ5IH0pO1xuICB9O1xuICBjb25zdCBwcm9jZXNzZWQgPSBuZXcgU2V0KCk7IC8vIGF2b2lkIHByb2Nlc3NpbmcgZHVwbGljYXRlIHR5cGVzXG4gIG5ldyBQZXJmb3JtYW5jZU9ic2VydmVyKChsaXN0KSA9PiBsaXN0XG4gICAgLmdldEVudHJpZXMoKVxuICAgIC5maWx0ZXIoKHsgdHlwZSB9KSA9PiAhcHJvY2Vzc2VkLmhhcyh0eXBlKSlcbiAgICAubWFwKChlKSA9PiBbZSwgcHJvY2Vzc2VkLmFkZChlLnR5cGUpXSlcbiAgICAubWFwKChbZV0pID0+IG5hdmlnYXRlKFxuICAgICAgd2luZG93LmhseC5yZWZlcnJlciB8fCBkb2N1bWVudC5yZWZlcnJlcixcbiAgICAgIGUudHlwZSxcbiAgICAgIGUsXG4gICAgKSkpLm9ic2VydmUoeyB0eXBlOiAnbmF2aWdhdGlvbicsIGJ1ZmZlcmVkOiB0cnVlIH0pO1xufVxuXG5mdW5jdGlvbiBhZGRMb2FkUmVzb3VyY2VUcmFja2luZygpIHtcbiAgY29uc3Qgb2JzID0gbmV3IFBlcmZvcm1hbmNlT2JzZXJ2ZXIoKGxpc3QpID0+IHtcbiAgICB0cnkge1xuICAgICAgY29uc3QgZW50cmllcyA9IGxpc3QuZ2V0RW50cmllcygpO1xuICAgICAgZW50cmllc1xuICAgICAgICAuZmlsdGVyKChlKSA9PiAhZS5yZXNwb25zZVN0YXR1cyB8fCBlLnJlc3BvbnNlU3RhdHVzIDwgNDAwKVxuICAgICAgICAuZmlsdGVyKChlKSA9PiB3aW5kb3cubG9jYXRpb24uaG9zdG5hbWUgPT09IG5ldyBVUkwoZS5uYW1lKS5ob3N0bmFtZSB8fCBmZmxhZ3MuaGFzKCdhbGxyZXNvdXJjZXMnKSlcbiAgICAgICAgLmZpbHRlcigoZSkgPT4ge1xuICAgICAgICAgIGNvbnN0IHsgcGF0aG5hbWUsIGhvc3RuYW1lIH0gPSBuZXcgVVJMKGUubmFtZSk7XG4gICAgICAgICAgY29uc3QgZXh0TWF0Y2ggPSBwYXRobmFtZS5tYXRjaChcbiAgICAgICAgICAgIGhvc3RuYW1lICE9PSB3aW5kb3cubG9jYXRpb24uaG9zdG5hbWVcbiAgICAgICAgICAgICAgPyAnLiooXFxcXC5odG1sJHxcXFxcLmpzb258XFxcXC5qc3xncmFwaHFsfGFwaSknXG4gICAgICAgICAgICAgIDogJy4qKFxcXFwucGxhaW5cXFxcLmh0bWwkfFxcXFwuanNvbnxncmFwaHFsfGFwaSknLFxuICAgICAgICAgICk7XG4gICAgICAgICAgY29uc3QgaXNEcm9wSW4gPSBmZmxhZ3MuaGFzKCdhbGxyZXNvdXJjZXMnKSAmJiAocGF0aG5hbWUuaW5jbHVkZXMoJ19fZHJvcGluc19fL3N0b3JlZnJvbnQtJykgfHwgcGF0aG5hbWUuaW5jbHVkZXMoJ3NjcmlwdHMvZHJvcGlucy9zdG9yZWZyb250LScpKTtcbiAgICAgICAgICBjb25zdCBpc0ltYWdlID0gZmZsYWdzLmhhcygnYWxscmVzb3VyY2VzJykgJiYgcGF0aG5hbWUubWF0Y2goL1xcLihwbmd8anBlP2d8c3ZnKSQvaSk7XG4gICAgICAgICAgcmV0dXJuIGV4dE1hdGNoIHx8IGlzRHJvcEluIHx8IGlzSW1hZ2U7XG4gICAgICAgIH0pXG4gICAgICAgIC5mb3JFYWNoKChlKSA9PiB7XG4gICAgICAgICAgc2FtcGxlUlVNKCdsb2FkcmVzb3VyY2UnLCB7IHNvdXJjZTogZS5uYW1lLCB0YXJnZXQ6IE1hdGgucm91bmQoZS5kdXJhdGlvbikgfSk7XG4gICAgICAgIH0pO1xuICAgICAgZW50cmllc1xuICAgICAgICAuZmlsdGVyKChlKSA9PiBlLnJlc3BvbnNlU3RhdHVzID49IDQwMClcbiAgICAgICAgLmZpbHRlcigoZSkgPT4gIShuZXcgVVJMKGUubmFtZSkucGF0aG5hbWUubWF0Y2goJy4qKC9cXFxcLnJ1bS8xWzAtOV17MCwzfSknKSkpXG4gICAgICAgIC5mb3JFYWNoKChlKSA9PiB7XG4gICAgICAgICAgc2FtcGxlUlVNKCdtaXNzaW5ncmVzb3VyY2UnLCB7IHNvdXJjZTogZS5uYW1lLCB0YXJnZXQ6IGUucmVzcG9uc2VTdGF0dXMgfSk7XG4gICAgICAgIH0pO1xuICAgICAgLyogYzggaWdub3JlIG5leHQgMyAqL1xuICAgIH0gY2F0Y2ggKGVycm9yKSB7XG4gICAgICAvLyBzb21ldGhpbmcgd2VudCB3cm9uZ1xuICAgIH1cbiAgfSk7XG4gIG9icy5vYnNlcnZlKHsgdHlwZTogJ3Jlc291cmNlJywgYnVmZmVyZWQ6IHRydWUgfSk7XG59XG5cbi8vIGFjdGl2YXRlIGJsb2NrcyBtdXRhdGlvbiBvYnNlcnZlclxuZnVuY3Rpb24gYWN0aXZhdGVCbG9ja3NNTygpIHtcbiAgaWYgKCFibG9ja3NNTyB8fCBibG9ja3NNTy5hY3RpdmUpIHtcbiAgICByZXR1cm47XG4gIH1cbiAgYmxvY2tzTU8uYWN0aXZlID0gdHJ1ZTtcbiAgYmxvY2tzTU8ub2JzZXJ2ZShcbiAgICBkb2N1bWVudC5ib2R5LFxuICAgIC8vIGVzbGludC1kaXNhYmxlLW5leHQtbGluZSBvYmplY3QtY3VybHktbmV3bGluZVxuICAgIHsgc3VidHJlZTogdHJ1ZSwgYXR0cmlidXRlczogdHJ1ZSwgYXR0cmlidXRlRmlsdGVyOiBbJ2RhdGEtYmxvY2stc3RhdHVzJ10gfSxcbiAgKTtcbn1cblxuLy8gYWN0aXZhdGUgbWVkaWEgbXV0YXRpb24gb2JzZXJ2ZXJcbmZ1bmN0aW9uIGFjdGl2YXRlTWVkaWFNTygpIHtcbiAgaWYgKCFtZWRpYU1PIHx8IG1lZGlhTU8uYWN0aXZlKSB7XG4gICAgcmV0dXJuO1xuICB9XG4gIG1lZGlhTU8uYWN0aXZlID0gdHJ1ZTtcbiAgbWVkaWFNTy5vYnNlcnZlKFxuICAgIGRvY3VtZW50LmJvZHksXG4gICAgLy8gZXNsaW50LWRpc2FibGUtbmV4dC1saW5lIG9iamVjdC1jdXJseS1uZXdsaW5lXG4gICAgeyBzdWJ0cmVlOiB0cnVlLCBhdHRyaWJ1dGVzOiBmYWxzZSwgY2hpbGRMaXN0OiB0cnVlIH0sXG4gICk7XG59XG5cbmZ1bmN0aW9uIGFkZFZpZXdCbG9ja1RyYWNraW5nKGVsKSB7XG4gIGNvbnN0IGJsb2NrT2JzID0gZ2V0SW50ZXJzZWN0aW9uT2JzZXJ2ZXIoJ3ZpZXdibG9jaycpO1xuICBpZiAoYmxvY2tPYnMpIHtcbiAgICBjb25zdCBibG9ja3MgPSBlbC5nZXRBdHRyaWJ1dGUoJ2RhdGEtYmxvY2stc3RhdHVzJykgPyBbZWxdIDogZWwucXVlcnlTZWxlY3RvckFsbCgnZGl2W2RhdGEtYmxvY2stc3RhdHVzPVwibG9hZGVkXCJdJyk7XG4gICAgYmxvY2tzLmZvckVhY2goKGIpID0+IGJsb2NrT2JzLm9ic2VydmUoYikpO1xuICB9XG59XG5cbmNvbnN0IG9ic2VydmVkTWVkaWEgPSBuZXcgU2V0KCk7XG5mdW5jdGlvbiBhZGRWaWV3TWVkaWFUcmFja2luZyhwYXJlbnQpIHtcbiAgY29uc3QgbWVkaWFPYnMgPSBnZXRJbnRlcnNlY3Rpb25PYnNlcnZlcigndmlld21lZGlhJyk7XG4gIGlmIChtZWRpYU9icykge1xuICAgIHBhcmVudC5xdWVyeVNlbGVjdG9yQWxsKCdpbWcsIHZpZGVvLCBhdWRpbywgaWZyYW1lJykuZm9yRWFjaCgobSkgPT4ge1xuICAgICAgaWYgKCFvYnNlcnZlZE1lZGlhLmhhcyhtKSkge1xuICAgICAgICBvYnNlcnZlZE1lZGlhLmFkZChtKTtcbiAgICAgICAgbWVkaWFPYnMub2JzZXJ2ZShtKTtcbiAgICAgIH1cbiAgICB9KTtcbiAgfVxufVxuXG5mdW5jdGlvbiBhZGRPYnNlcnZlcihjaywgZm4sIGJsb2NrKSB7XG4gIHJldHVybiBERUZBVUxUX1RSQUNLSU5HX0VWRU5UUy5pbmNsdWRlcyhjaykgJiYgZm4oYmxvY2spO1xufVxuXG4vLyBibG9ja3MgbXV0YXRpb24gb2JzZXJ2ZXIgY2FsbGJhY2tcbmZ1bmN0aW9uIGJsb2Nrc01DQihtdXRhdGlvbnMpIHtcbiAgLy8gYmxvY2sgc3BlY2lmaWMgbXV0YXRpb25zXG4gIG11dGF0aW9uc1xuICAgIC5maWx0ZXIoKG0pID0+IG0udHlwZSA9PT0gJ2F0dHJpYnV0ZXMnICYmIG0uYXR0cmlidXRlTmFtZSA9PT0gJ2RhdGEtYmxvY2stc3RhdHVzJylcbiAgICAuZmlsdGVyKChtKSA9PiBtLnRhcmdldC5kYXRhc2V0LmJsb2NrU3RhdHVzID09PSAnbG9hZGVkJylcbiAgICAuZm9yRWFjaCgobSkgPT4ge1xuICAgICAgYWRkT2JzZXJ2ZXIoJ2Zvcm0nLCAoZWwpID0+IGxvYWRQbHVnaW5zKChwKSA9PiBwLmlzQmxvY2tEZXBlbmRlbnQsIHsgLi4uUExVR0lOX1BBUkFNUywgY29udGV4dDogZWwgfSksIG0udGFyZ2V0KTtcbiAgICAgIGFkZE9ic2VydmVyKCd2aWV3YmxvY2snLCBhZGRWaWV3QmxvY2tUcmFja2luZywgbS50YXJnZXQpO1xuICAgIH0pO1xufVxuXG4vLyBtZWRpYSBtdXRhdGlvbiBvYnNlcnZlciBjYWxsYmFja1xuZnVuY3Rpb24gbWVkaWFNQ0IobXV0YXRpb25zKSB7XG4gIC8vIG1lZGlhIG11dGF0aW9uc1xuICBtdXRhdGlvbnNcbiAgICAuZm9yRWFjaCgobSkgPT4ge1xuICAgICAgYWRkT2JzZXJ2ZXIoJ3ZpZXdtZWRpYScsIGFkZFZpZXdNZWRpYVRyYWNraW5nLCBtLnRhcmdldCk7XG4gICAgfSk7XG59XG5cbmZ1bmN0aW9uIGFkZFRyYWNraW5nRnJvbUNvbmZpZygpIHtcbiAgYWN0aXZhdGVCbG9ja3NNTygpO1xuICBhY3RpdmF0ZU1lZGlhTU8oKTtcblxuICBkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIChldmVudCkgPT4ge1xuICAgIGlmIChldmVudC5vcHRlbEhhbmRsZWQpIHtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgLy8gZXNsaW50LWRpc2FibGUtbmV4dC1saW5lIG1heC1sZW5cbiAgICBzYW1wbGVSVU0oJ2NsaWNrJywgeyB0YXJnZXQ6IHRhcmdldFNlbGVjdG9yKGV2ZW50LnRhcmdldCksIHNvdXJjZTogc291cmNlU2VsZWN0b3IoZXZlbnQudGFyZ2V0KSwgLi4udW50cnVzdGVkQ2xpY2tQYXlsb2FkKGV2ZW50KSB9KTtcbiAgfSk7XG5cbiAgLy8gQ29yZSB0cmFja2luZ1xuICBhZGROYXZpZ2F0aW9uVHJhY2tpbmcoKTtcbiAgYWRkTG9hZFJlc291cmNlVHJhY2tpbmcoKTtcbiAgYWRkVmlld0Jsb2NrVHJhY2tpbmcoZG9jdW1lbnQuYm9keSk7XG4gIGFkZFZpZXdNZWRpYVRyYWNraW5nKGRvY3VtZW50LmJvZHkpO1xuXG4gIC8vIFRyYWNraW5nIGV4dGVuc2lvbnNcbiAgbG9hZFBsdWdpbnMoKTtcblxuICBjb25zdCB0YXJnZXQgPSBuYXZpZ2F0b3IubGFuZ3VhZ2U7XG4gIGNvbnN0IHNvdXJjZSA9IGRvY3VtZW50LmRvY3VtZW50RWxlbWVudC5sYW5nO1xuICBzYW1wbGVSVU0oJ2xhbmd1YWdlJywgeyBzb3VyY2UsIHRhcmdldCB9KTtcbn1cblxuZnVuY3Rpb24gaW5pdEVuaGFuY2VyKCkge1xuICB0cnkge1xuICAgIGlmIChzYW1wbGVSVU0pIHtcbiAgICAgIGFkZFRyYWNraW5nRnJvbUNvbmZpZygpO1xuICAgICAgd2luZG93LmhseC5ydW0uY29sbGVjdG9yID0gdHJhY2tDaGVja3BvaW50O1xuICAgICAgcHJvY2Vzc1F1ZXVlKCk7XG4gICAgfVxuICAvKiBjOCBpZ25vcmUgbmV4dCAzICovXG4gIH0gY2F0Y2ggKGVycm9yKSB7XG4gICAgLy8gc29tZXRoaW5nIHdlbnQgd3JvbmdcbiAgfVxufVxuXG5pbml0RW5oYW5jZXIoKTtcbiJdLCJuYW1lcyI6WyJoIiwicyIsImEiLCJyZWR1Y2UiLCJwIiwiYyIsImNoYXJDb2RlQXQiLCJmZmxhZ3MiLCJoYXMiLCJmIiwiaW5jbHVkZXMiLCJ3aW5kb3ciLCJvcmlnaW4iLCJ0ZXN0IiwiZW5hYmxlZCIsImRpc2FibGVkIiwiZWFnZXJjd3YiLCJleGFtcGxlIiwiYWxscmVzb3VyY2VzIiwiYTExeSIsInNvZnRuYXYiLCJLTk9XTl9QUk9QRVJUSUVTIiwiREVGQVVMVF9UUkFDS0lOR19FVkVOVFMiLCJwdXNoIiwiaHJlZiIsImxvY2F0aW9uIiwidXJsU2FuaXRpemVycyIsImZ1bGwiLCJ1cmwiLCJVUkwiLCJ0b1N0cmluZyIsInBhdGgiLCJ1IiwicGF0aG5hbWUiLCJnZXRUYXJnZXRWYWx1ZSIsImVsIiwiZ2V0QXR0cmlidXRlIiwiY3VycmVudFNyYyIsImRhdGFzZXQiLCJhY3Rpb24iLCJ0YXJnZXRTZWxlY3RvciIsInVuZGVmaW5lZCIsInYiLCJ0YWdOYW1lIiwiY2xvc2VzdCIsInN0YXJ0c1dpdGgiLCJlcnJvciIsInVudHJ1c3RlZENsaWNrUGF5bG9hZCIsImV2ZW50IiwiaXNUcnVzdGVkIiwidWEiLCJuYXZpZ2F0b3IiLCJ1c2VyQWdlbnQiLCJ3YWxrIiwiY2hlY2siLCJkb2N1bWVudCIsImJvZHkiLCJkb2N1bWVudEVsZW1lbnQiLCJwYXJlbnRFbGVtZW50IiwicGFyZW50Tm9kZSIsImhvc3QiLCJpc0RpYWxvZyIsImNzIiwiZ2V0Q29tcHV0ZWRTdHlsZSIsImZpbmQiLCJyIiwicG9zaXRpb24iLCJ6SW5kZXgiLCJpc0J1dHRvbiIsIkFycmF5IiwiZnJvbSIsImNsYXNzTGlzdCIsInNvbWUiLCJjbHMiLCJtYXRjaCIsInNyY0NvbnRleHQiLCJmb3JtIiwiaWQiLCJDU1MiLCJlc2NhcGUiLCJsZW5ndGgiLCJibG9jayIsImUiLCJ0b0xvd2VyQ2FzZSIsInQiLCJzcmNFbGVtZW50IiwiZWxlbWVudHMiLCJzcmNJZCIsInNvdXJjZVNlbGVjdG9yIiwiY3R4IiwibmFtZSIsInRyaW0iLCJ0ZXh0Q29udGVudCIsInN1YnN0cmluZyIsImdldENvb2tpZSIsIm1hdGNoZXMiLCJjb29raWUiLCJzcGxpdCIsIm1hcCIsImZpbHRlciIsInNsaWNlIiwiZ2V0TG9jYWxTdG9yYWdlIiwibG9jYWxTdG9yYWdlIiwiZ2V0SXRlbSIsInNhbXBsZVJVTSIsInF1ZXVlIiwiaXNTZWxlY3RlZCIsImhseCIsInJ1bSIsImNyZWF0ZU1PIiwiY2IiLCJNdXRhdGlvbk9ic2VydmVyIiwiYmxvY2tzTU8iLCJtZWRpYU1PIiwiYmxvY2tzTUNCIiwibWVkaWFNQ0IiLCJoYXNDb29raWUiLCJrZXkiLCJwbHVnaW5CYXNlIiwiY3VycmVudFNjcmlwdCIsInNyYyIsInJlcGxhY2UiLCJDT05TRU5UX1BST1ZJREVSUyIsImRldGVjdCIsInF1ZXJ5U2VsZWN0b3IiLCJnZXRDb25zZW50IiwiYm9keUNoaWxkTU8iLCJ0YXJnZXQiLCJvcHRpb25zIiwiYXR0cmlidXRlcyIsImNoaWxkTGlzdCIsInN1YnRyZWUiLCJQTFVHSU5TIiwiY3d2Iiwid2hlbiIsImFkZGVkIiwibiIsIm1vUGFyYW1zIiwicmVkaXJlY3QiLCJwZXJmRW50cnkiLCJwZSIsInVybFBhcmFtZXRlcnMiLCJ1c3AiLCJnZXQiLCJyZWRpcmVjdENvdW50IiwiZmV0Y2hTdGFydCIsInZpZGVvIiwiaXNCbG9ja0RlcGVuZGVudCIsIndlYmNvbXBvbmVudCIsInF1ZXJ5U2VsZWN0b3JBbGwiLCJtYXJ0ZWNoIiwic2l6ZSIsImNvbnNlbnQiLCJNQVhfRVYiLCJ2bURlZHVwZSIsIlNldCIsImdldEludGVyc2VjdGlvbk9ic2VydmVyIiwiY2hlY2twb2ludCIsIkludGVyc2VjdGlvbk9ic2VydmVyIiwib2JzIiwiZW50cmllcyIsImlzSW50ZXJzZWN0aW5nIiwiZm9yRWFjaCIsInVub2JzZXJ2ZSIsInNvdXJjZSIsImFkZCIsIlBMVUdJTl9QQVJBTVMiLCJjb250ZXh0IiwicGx1Z2luQ2FjaGUiLCJNYXAiLCJsb2FkUGx1Z2luIiwicGFyYW1zIiwicGx1Z2luIiwiVVJMU2VhcmNoUGFyYW1zIiwic2VhcmNoIiwiaXNCZWluZ09ic2VydmVkIiwiY3JlYXRlUGx1Z2luTU8iLCJzZXQiLCJ0aGVuIiwiZGVmYXVsdCIsImNhdGNoIiwibG9hZFBsdWdpbnMiLCJPYmplY3QiLCJtdXRhdGlvbnMiLCJmbGF0TWFwIiwibSIsImFkZGVkTm9kZXMiLCJkaXNjb25uZWN0Iiwib2JzZXJ2ZSIsIm1heEV2ZW50cyIsInRyYWNrQ2hlY2twb2ludCIsImRhdGEiLCJ3ZWlnaHQiLCJKU09OIiwic3RyaW5naWZ5IiwicmVmZXJlciIsIlJVTV9NQVNLX1VSTCIsInVybFBhcmFtcyIsIlJVTV9QQVJBTVMiLCJjb2xsZWN0QmFzZVVSTCIsImhlYWRlcnMiLCJ0eXBlIiwic2VuZEJlYWNvbiIsIkJsb2IiLCJjb25zb2xlIiwiZGVidWciLCJwcm9jZXNzUXVldWUiLCJjayIsInNoaWZ0IiwiYWRkTmF2aWdhdGlvblRyYWNraW5nIiwibmF2aWdhdGUiLCJwYXlsb2FkIiwidmlzaWJpbGl0eVN0YXRlIiwicHJlcmVuZGVyaW5nIiwiYWRkRXZlbnRMaXN0ZW5lciIsIm9uY2UiLCJwcm9jZXNzZWQiLCJQZXJmb3JtYW5jZU9ic2VydmVyIiwibGlzdCIsImdldEVudHJpZXMiLCJyZWZlcnJlciIsImJ1ZmZlcmVkIiwiYWRkTG9hZFJlc291cmNlVHJhY2tpbmciLCJyZXNwb25zZVN0YXR1cyIsImhvc3RuYW1lIiwiZXh0TWF0Y2giLCJpc0Ryb3BJbiIsImlzSW1hZ2UiLCJNYXRoIiwicm91bmQiLCJkdXJhdGlvbiIsImFjdGl2YXRlQmxvY2tzTU8iLCJhY3RpdmUiLCJhdHRyaWJ1dGVGaWx0ZXIiLCJhY3RpdmF0ZU1lZGlhTU8iLCJhZGRWaWV3QmxvY2tUcmFja2luZyIsImJsb2NrT2JzIiwiYmxvY2tzIiwiYiIsIm9ic2VydmVkTWVkaWEiLCJhZGRWaWV3TWVkaWFUcmFja2luZyIsInBhcmVudCIsIm1lZGlhT2JzIiwiYWRkT2JzZXJ2ZXIiLCJmbiIsImF0dHJpYnV0ZU5hbWUiLCJibG9ja1N0YXR1cyIsImFkZFRyYWNraW5nRnJvbUNvbmZpZyIsIm9wdGVsSGFuZGxlZCIsImxhbmd1YWdlIiwibGFuZyIsImluaXRFbmhhbmNlciIsImNvbGxlY3RvciJdLCJtYXBwaW5ncyI6Ijs7Ozs7Ozs7Ozs7Ozs7RUFXQSxNQUFNQSxDQUFDLEdBQUdBLENBQUNDLENBQUMsRUFBRUMsQ0FBQyxLQUFLLENBQUMsR0FBR0QsQ0FBQyxDQUFDLENBQUNFLE1BQU0sQ0FBQyxDQUFDQyxDQUFDLEVBQUVDLENBQUMsS0FBS0QsQ0FBQyxHQUFHQyxDQUFDLENBQUNDLFVBQVUsQ0FBQyxDQUFDLENBQUMsRUFBRUosQ0FBQyxDQUFDLEdBQUcsSUFBSTtFQUVuRSxNQUFNSyxNQUFNLEdBQUc7SUFDcEJDLEdBQUcsRUFBR0MsQ0FBQyxJQUFLRixNQUFNLENBQUNFLENBQUMsQ0FBQyxDQUFDQyxRQUFRLENBQUNWLENBQUMsQ0FBQ1csTUFBTSxDQUFDQyxNQUFNLEVBQUUsQ0FBQyxDQUFDLENBQUMsSUFBSSxXQUFXLENBQUNDLElBQUksQ0FBQ0YsTUFBTSxDQUFDQyxNQUFNLENBQUM7RUFDdEZFLEVBQUFBLE9BQU8sRUFBRUEsQ0FBQ0wsQ0FBQyxFQUFFSixDQUFDLEtBQUtFLE1BQU0sQ0FBQ0MsR0FBRyxDQUFDQyxDQUFDLENBQUMsSUFBSUosQ0FBQyxFQUFFO0VBQ3ZDVSxFQUFBQSxRQUFRLEVBQUVBLENBQUNOLENBQUMsRUFBRUosQ0FBQyxLQUFLLENBQUNFLE1BQU0sQ0FBQ0MsR0FBRyxDQUFDQyxDQUFDLENBQUMsSUFBSUosQ0FBQyxFQUFFO0lBQ3pDVyxRQUFRLEVBQUUsQ0FBQyxHQUFHLENBQUM7RUFDZkMsRUFBQUEsT0FBTyxFQUFFLENBQUMsR0FBRyxFQUFFLEdBQUcsRUFBRSxJQUFJLENBQUM7RUFDekJDLEVBQUFBLFlBQVksRUFBRSxDQUFDLEdBQUcsRUFBRSxJQUFJLEVBQUUsR0FBRyxDQUFDO0lBQzlCQyxJQUFJLEVBQUUsQ0FBQyxHQUFHLEVBQUUsR0FBRyxFQUFFLEdBQUcsRUFBRSxHQUFHLEVBQUUsR0FBRyxDQUFDO0lBQy9CQyxPQUFPLEVBQUUsQ0FBQyxHQUFHO0VBQ2YsQ0FBQzs7RUNUTSxNQUFNQyxnQkFBZ0IsR0FBRyxDQUFDLFFBQVEsRUFBRSxJQUFJLEVBQUUsU0FBUyxFQUFFLFlBQVksRUFBRSxHQUFHLEVBQUUsUUFBUSxFQUFFLFFBQVEsRUFBRSxLQUFLLEVBQUUsS0FBSyxFQUFFLEtBQUssRUFBRSxLQUFLLEVBQUUsS0FBSyxFQUFFLE1BQU0sRUFBRSxJQUFJLENBQUM7RUFDNUksTUFBTUMsdUJBQXVCLEdBQUcsQ0FBQyxPQUFPLEVBQUUsS0FBSyxFQUFFLE1BQU0sRUFBRSxXQUFXLEVBQUUsV0FBVyxFQUFFLGNBQWMsRUFBRSxLQUFLLEVBQUUsTUFBTSxFQUFFLE9BQU8sRUFBRSxTQUFTLENBQUM7RUFDNUlmLE1BQU0sQ0FBQ08sT0FBTyxDQUFDLFNBQVMsRUFBRSxNQUFNUSx1QkFBdUIsQ0FBQ0MsSUFBSSxDQUFDLFNBQVMsQ0FBQyxDQUFDOztFQ0h4RSxNQUFNO0VBQUVDLEVBQUFBO0VBQUssQ0FBQyxHQUFHYixNQUFNLENBQUNjLFFBQVE7RUFFekIsTUFBTUMsYUFBYSxHQUFHO0VBTzNCQyxFQUFBQSxJQUFJLEVBQUVBLENBQUNDLEdBQUcsR0FBR0osSUFBSSxLQUFLLElBQUlLLEdBQUcsQ0FBQ0QsR0FBRyxDQUFDLENBQUNFLFFBQVEsRUFBRTtFQU83Q2xCLEVBQUFBLE1BQU0sRUFBRUEsQ0FBQ2dCLEdBQUcsR0FBR0osSUFBSSxLQUFLLElBQUlLLEdBQUcsQ0FBQ0QsR0FBRyxDQUFDLENBQUNoQixNQUFNO0VBTzNDbUIsRUFBQUEsSUFBSSxFQUFFQSxDQUFDSCxHQUFHLEdBQUdKLElBQUksS0FBSztFQUNwQixJQUFBLE1BQU1RLENBQUMsR0FBRyxJQUFJSCxHQUFHLENBQUNELEdBQUcsQ0FBQztNQUN0QixPQUFPLENBQUEsRUFBR0ksQ0FBQyxDQUFDcEIsTUFBTSxHQUFHb0IsQ0FBQyxDQUFDQyxRQUFRLENBQUEsQ0FBRTtFQUNuQyxFQUFBO0VBQ0YsQ0FBQzs7RUM1Qk0sTUFBTUMsY0FBYyxHQUFJQyxFQUFFLElBQUtBLEVBQUUsQ0FBQ0MsWUFBWSxDQUFDLGlCQUFpQixDQUFDLElBQUlELEVBQUUsQ0FBQ0MsWUFBWSxDQUFDLE1BQU0sQ0FBQyxJQUM5RkQsRUFBRSxDQUFDRSxVQUFVLElBQUlGLEVBQUUsQ0FBQ0MsWUFBWSxDQUFDLEtBQUssQ0FBQyxJQUFJRCxFQUFFLENBQUNHLE9BQU8sQ0FBQ0MsTUFBTSxJQUFJSixFQUFFLENBQUNJLE1BQU07RUFFdkUsTUFBTUMsY0FBYyxHQUFJTCxFQUFFLElBQUs7SUFDcEMsSUFBSTtNQUNGLElBQUksQ0FBQ0EsRUFBRSxFQUFFO0VBQ1AsTUFBQSxPQUFPTSxTQUFTO0VBQ2xCLElBQUE7RUFDQSxJQUFBLElBQUlDLENBQUMsR0FBR1IsY0FBYyxDQUFDQyxFQUFFLENBQUM7RUFDMUIsSUFBQSxJQUFJLENBQUNPLENBQUMsSUFBSVAsRUFBRSxDQUFDUSxPQUFPLEtBQUssR0FBRyxJQUFJUixFQUFFLENBQUNTLE9BQU8sQ0FBQyxHQUFHLENBQUMsRUFBRTtRQUMvQ0YsQ0FBQyxHQUFHUixjQUFjLENBQUNDLEVBQUUsQ0FBQ1MsT0FBTyxDQUFDLEdBQUcsQ0FBQyxDQUFDO0VBQ3JDLElBQUE7TUFDQSxJQUFJRixDQUFDLElBQUksQ0FBQ0EsQ0FBQyxDQUFDRyxVQUFVLENBQUMsVUFBVSxDQUFDLEVBQUU7UUFFbENILENBQUMsR0FBRyxJQUFJYixHQUFHLENBQUNhLENBQUMsRUFBRS9CLE1BQU0sQ0FBQ2MsUUFBUSxDQUFDLENBQUNELElBQUk7RUFDdEMsSUFBQTtFQUNBLElBQUEsT0FBT2tCLENBQUM7SUFFVixDQUFDLENBQUMsT0FBT0ksS0FBSyxFQUFFO0VBQ2QsSUFBQSxPQUFPLElBQUk7RUFDYixFQUFBO0VBQ0YsQ0FBQztFQUVNLE1BQU1DLHFCQUFxQixHQUFJQyxLQUFLLElBQUs7RUFDOUMsRUFBQSxJQUFJQSxLQUFLLElBQUlBLEtBQUssQ0FBQ0MsU0FBUyxLQUFLLEtBQUssRUFBRTtFQUN0QyxJQUFBLE1BQU1DLEVBQUUsR0FBR0MsU0FBUyxDQUFDQyxTQUFTO01BQzlCLE9BQU87UUFBRUYsRUFBRSxFQUFFQSxFQUFFLENBQUN4QyxRQUFRLENBQUMsT0FBTyxDQUFDLEdBQUd3QyxFQUFFLEdBQUcsQ0FBQSxFQUFHQSxFQUFFLENBQUEsd0JBQUE7T0FBNEI7RUFDNUUsRUFBQTtFQUNBLEVBQUEsT0FBTyxFQUFFO0VBQ1gsQ0FBQztFQUVELFNBQVNHLElBQUlBLENBQUNsQixFQUFFLEVBQUVtQixLQUFLLEVBQUU7RUFDdkIsRUFBQSxJQUFJLENBQUNuQixFQUFFLElBQUlBLEVBQUUsS0FBS29CLFFBQVEsQ0FBQ0MsSUFBSSxJQUFJckIsRUFBRSxLQUFLb0IsUUFBUSxDQUFDRSxlQUFlLEVBQUU7RUFDbEUsSUFBQSxPQUFPaEIsU0FBUztFQUNsQixFQUFBO0lBRUEsT0FBT2EsS0FBSyxDQUFDbkIsRUFBRSxDQUFDLElBQUlrQixJQUFJLENBQUNsQixFQUFFLENBQUN1QixhQUFhLElBQUt2QixFQUFFLENBQUN3QixVQUFVLElBQUl4QixFQUFFLENBQUN3QixVQUFVLENBQUNDLElBQUssRUFBRU4sS0FBSyxDQUFDO0VBQzVGO0VBRUEsU0FBU08sUUFBUUEsQ0FBQzFCLEVBQUUsRUFBRTtFQUNwQixFQUFBLE1BQU0yQixFQUFFLEdBQUduRCxNQUFNLENBQUNvRCxnQkFBZ0IsQ0FBQzVCLEVBQUUsQ0FBQztJQUN0QyxPQUFPQSxFQUFFLENBQUNRLE9BQU8sS0FBSyxRQUFRLElBQ3pCLENBQUMsUUFBUSxFQUFFLGFBQWEsQ0FBQyxDQUFDcUIsSUFBSSxDQUFFQyxDQUFDLElBQUs5QixFQUFFLENBQUNDLFlBQVksQ0FBQyxNQUFNLENBQUMsS0FBSzZCLENBQUMsQ0FBQyxJQUNwRTlCLEVBQUUsQ0FBQ0MsWUFBWSxDQUFDLFlBQVksQ0FBQyxLQUFLLE1BQU0sSUFDdkMwQixFQUFFLElBQUlBLEVBQUUsQ0FBQ0ksUUFBUSxLQUFLLE9BQU8sSUFBSUosRUFBRSxDQUFDSyxNQUFNLEdBQUcsR0FBSTtFQUN6RDtFQUVBLFNBQVNDLFFBQVFBLENBQUNqQyxFQUFFLEVBQUU7SUFDcEIsSUFBSUEsRUFBRSxDQUFDUSxPQUFPLEtBQUssUUFBUSxJQUFLUixFQUFFLENBQUNRLE9BQU8sS0FBSyxPQUFPLElBQUlSLEVBQUUsQ0FBQ0MsWUFBWSxDQUFDLE1BQU0sQ0FBQyxLQUFLLFFBQVMsRUFBRTtFQUMvRixJQUFBLE9BQU8sSUFBSTtFQUNiLEVBQUE7RUFDQSxFQUFBLElBQUlELEVBQUUsQ0FBQ1EsT0FBTyxLQUFLLEdBQUcsRUFBRTtFQUN0QixJQUFBLE9BQU8wQixLQUFLLENBQUNDLElBQUksQ0FBQ25DLEVBQUUsQ0FBQ29DLFNBQVMsQ0FBQyxDQUFDQyxJQUFJLENBQUVDLEdBQUcsSUFBS0EsR0FBRyxDQUFDQyxLQUFLLENBQUMsWUFBWSxDQUFDLENBQUM7RUFDeEUsRUFBQTtFQUNBLEVBQUEsT0FBT3ZDLEVBQUUsQ0FBQ0MsWUFBWSxDQUFDLE1BQU0sQ0FBQyxLQUFLLFFBQVE7RUFDN0M7RUFFQSxTQUFTdUMsVUFBVUEsQ0FBQ3hDLEVBQUUsRUFBRTtFQUN0QixFQUFBLE1BQU15QyxJQUFJLEdBQUd6QyxFQUFFLENBQUNTLE9BQU8sQ0FBQyxNQUFNLENBQUM7RUFDL0IsRUFBQSxJQUFJZ0MsSUFBSSxFQUFFO0VBQ1IsSUFBQSxNQUFNQyxFQUFFLEdBQUdELElBQUksQ0FBQ3hDLFlBQVksQ0FBQyxJQUFJLENBQUM7RUFDbEMsSUFBQSxJQUFJeUMsRUFBRSxFQUFFO0VBQ04sTUFBQSxPQUFPLFFBQVFDLEdBQUcsQ0FBQ0MsTUFBTSxDQUFDRixFQUFFLENBQUMsQ0FBQSxDQUFFO0VBQ2pDLElBQUE7TUFDQSxPQUFPLENBQUEsSUFBQSxFQUFPRCxJQUFJLENBQUNMLFNBQVMsQ0FBQ1MsTUFBTSxHQUFHLENBQUMsR0FBRyxDQUFBLENBQUEsRUFBSUYsR0FBRyxDQUFDQyxNQUFNLENBQUNILElBQUksQ0FBQ0wsU0FBUyxDQUFDLENBQUMsQ0FBQyxDQUFDLENBQUEsQ0FBRSxHQUFHLEVBQUUsQ0FBQSxDQUFFO0VBQ3RGLEVBQUE7RUFDQSxFQUFBLE1BQU1VLEtBQUssR0FBRzlDLEVBQUUsQ0FBQ1MsT0FBTyxDQUFDLHlCQUF5QixDQUFDO0VBQ25ELEVBQUEsT0FBU3FDLEtBQUssSUFBSSxDQUFBLENBQUEsRUFBSUEsS0FBSyxDQUFDN0MsWUFBWSxDQUFDLGlCQUFpQixDQUFDLEVBQUUsSUFDdkRpQixJQUFJLENBQUNsQixFQUFFLEVBQUUwQixRQUFRLENBQUMsSUFBSSxRQUFTLElBQy9CUixJQUFJLENBQUNsQixFQUFFLEVBQUcrQyxDQUFDLElBQUtBLENBQUMsQ0FBQ3ZDLE9BQU8sSUFBSXVDLENBQUMsQ0FBQ3ZDLE9BQU8sQ0FBQ2pDLFFBQVEsQ0FBQyxHQUFHLENBQUMsSUFBSXdFLENBQUMsQ0FBQ3ZDLE9BQU8sQ0FBQ3dDLFdBQVcsRUFBRSxDQUFFLElBQ2xGLENBQUMsS0FBSyxFQUFFLFFBQVEsRUFBRSxRQUFRLEVBQUUsT0FBTyxDQUFDLENBQUNuQixJQUFJLENBQUVvQixDQUFDLElBQUtqRCxFQUFFLENBQUNTLE9BQU8sQ0FBQ3dDLENBQUMsQ0FBQyxDQUFDLElBQy9EL0IsSUFBSSxDQUFDbEIsRUFBRSxFQUFHK0MsQ0FBQyxJQUFLQSxDQUFDLENBQUNMLEVBQUUsSUFBSSxJQUFJQyxHQUFHLENBQUNDLE1BQU0sQ0FBQ0csQ0FBQyxDQUFDTCxFQUFFLENBQUMsRUFBRSxDQUFDO0VBQ3REO0VBRUEsU0FBU1EsVUFBVUEsQ0FBQ2xELEVBQUUsRUFBRTtFQUN0QixFQUFBLE1BQU0xQixDQUFDLEdBQUcwQixFQUFFLENBQUNTLE9BQU8sQ0FBQyxNQUFNLENBQUM7RUFDNUIsRUFBQSxJQUFJbkMsQ0FBQyxJQUFJNEQsS0FBSyxDQUFDQyxJQUFJLENBQUM3RCxDQUFDLENBQUM2RSxRQUFRLENBQUMsQ0FBQzVFLFFBQVEsQ0FBQ3lCLEVBQUUsQ0FBQyxFQUFFO0VBQzVDLElBQUEsT0FBUUEsRUFBRSxDQUFDUSxPQUFPLENBQUN3QyxXQUFXLEVBQUUsSUFDM0IsQ0FBQyxPQUFPLEVBQUUsUUFBUSxDQUFDLENBQUN6RSxRQUFRLENBQUN5QixFQUFFLENBQUNRLE9BQU8sQ0FBQyxHQUN2QyxDQUFBLE9BQUEsRUFBVVIsRUFBRSxDQUFDQyxZQUFZLENBQUMsTUFBTSxDQUFDLElBQUksRUFBRSxDQUFBLEVBQUEsQ0FBSSxHQUMzQyxFQUFFLENBQUM7RUFDWCxFQUFBO0VBQ0EsRUFBQSxPQUFRaUIsSUFBSSxDQUFDbEIsRUFBRSxFQUFFaUMsUUFBUSxDQUFDLElBQUksUUFBUSxJQUNoQ2pDLEVBQUUsQ0FBQ1EsT0FBTyxDQUFDd0MsV0FBVyxFQUFFLENBQUNULEtBQUssQ0FBQyxzQkFBc0IsQ0FBQyxJQUFJdkMsRUFBRSxDQUFDUSxPQUFPLENBQUN3QyxXQUFXLEVBQUc7RUFDM0Y7RUFFQSxTQUFTSSxLQUFLQSxDQUFDcEQsRUFBRSxFQUFFO0lBQ2pCLE9BQVFBLEVBQUUsQ0FBQzBDLEVBQUUsSUFBSSxJQUFJQyxHQUFHLENBQUNDLE1BQU0sQ0FBQzVDLEVBQUUsQ0FBQzBDLEVBQUUsQ0FBQyxDQUFBLENBQUUsSUFDbEMxQyxFQUFFLENBQUNDLFlBQVksQ0FBQyxpQkFBaUIsQ0FBQyxJQUFJLENBQUEsQ0FBQSxFQUFJRCxFQUFFLENBQUNDLFlBQVksQ0FBQyxpQkFBaUIsQ0FBQyxDQUFBLENBQUcsSUFDL0VELEVBQUUsQ0FBQ29DLFNBQVMsQ0FBQ1MsTUFBTSxHQUFHLENBQUMsSUFBSSxJQUFJRixHQUFHLENBQUNDLE1BQU0sQ0FBQzVDLEVBQUUsQ0FBQ29DLFNBQVMsQ0FBQyxDQUFDLENBQUMsQ0FBQyxDQUFBLENBQUc7RUFDckU7RUFFTyxNQUFNaUIsY0FBYyxHQUFJckQsRUFBRSxJQUFLO0lBQ3BDLElBQUk7RUFDRixJQUFBLElBQUksQ0FBQ0EsRUFBRSxJQUFJQSxFQUFFLEtBQUtvQixRQUFRLENBQUNDLElBQUksSUFBSXJCLEVBQUUsS0FBS29CLFFBQVEsQ0FBQ0UsZUFBZSxFQUFFO0VBQ2xFLE1BQUEsT0FBT2hCLFNBQVM7RUFDbEIsSUFBQTtFQUNBLElBQUEsSUFBSU4sRUFBRSxDQUFDQyxZQUFZLENBQUMsaUJBQWlCLENBQUMsRUFBRTtFQUN0QyxNQUFBLE9BQU9ELEVBQUUsQ0FBQ0MsWUFBWSxDQUFDLGlCQUFpQixDQUFDO0VBQzNDLElBQUE7TUFDQSxNQUFNcUQsR0FBRyxHQUFHZCxVQUFVLENBQUN4QyxFQUFFLENBQUN1QixhQUFhLENBQUMsSUFBSSxFQUFFO0VBQzlDLElBQUEsTUFBTWdDLElBQUksR0FBR0wsVUFBVSxDQUFDbEQsRUFBRSxDQUFDLElBQUksRUFBRTtFQUNqQyxJQUFBLE1BQU0wQyxFQUFFLEdBQUdVLEtBQUssQ0FBQ3BELEVBQUUsQ0FBQyxJQUFJLEVBQUU7TUFDMUIsT0FBTyxDQUFBLEVBQUdzRCxHQUFHLENBQUEsQ0FBQSxFQUFJQyxJQUFJLEdBQUdiLEVBQUUsQ0FBQSxDQUFFLENBQUNjLElBQUksRUFBRSxJQUFJLENBQUEsQ0FBQSxFQUFJeEQsRUFBRSxDQUFDeUQsV0FBVyxDQUFDQyxTQUFTLENBQUMsQ0FBQyxFQUFFLEVBQUUsQ0FBQyxDQUFBLENBQUEsQ0FBRztJQUUvRSxDQUFDLENBQUMsT0FBTy9DLEtBQUssRUFBRTtFQUNkLElBQUEsT0FBTyxJQUFJO0VBQ2IsRUFBQTtFQUNGLENBQUM7O0VDMUdNLFNBQVNnRCxTQUFTQSxDQUFDSixJQUFJLEVBQUU7SUFDOUIsSUFBSTtFQUNGLElBQUEsTUFBTUssT0FBTyxHQUFHeEMsUUFBUSxDQUFDeUMsTUFBTSxDQUFDQyxLQUFLLENBQUMsR0FBRyxDQUFDLENBQUNDLEdBQUcsQ0FBRTdGLENBQUMsSUFBS0EsQ0FBQyxDQUFDc0YsSUFBSSxFQUFFLENBQUMsQ0FDNURRLE1BQU0sQ0FBRTlGLENBQUMsSUFBS0EsQ0FBQyxDQUFDd0MsVUFBVSxDQUFDLENBQUEsRUFBRzZDLElBQUksQ0FBQSxDQUFBLENBQUcsQ0FBQyxDQUFDO0VBQzFDLElBQUEsSUFBSSxDQUFDSyxPQUFPLENBQUNmLE1BQU0sRUFBRTtFQUNuQixNQUFBLE9BQU92QyxTQUFTO0VBQ2xCLElBQUE7TUFFQSxPQUFPc0QsT0FBTyxDQUFDZixNQUFNLEtBQUssQ0FBQyxHQUFHZSxPQUFPLENBQUMsQ0FBQyxDQUFDLENBQUNLLEtBQUssQ0FBQ1YsSUFBSSxDQUFDVixNQUFNLEdBQUcsQ0FBQyxDQUFDLEdBQUcsSUFBSTtFQUN4RSxFQUFBLENBQUMsQ0FBQyxNQUFNO0VBQ04sSUFBQSxPQUFPdkMsU0FBUztFQUNsQixFQUFBO0VBQ0Y7RUFFTyxTQUFTNEQsZUFBZUEsQ0FBQ1gsSUFBSSxFQUFFO0lBQ3BDLElBQUk7RUFDRixJQUFBLE9BQU8vRSxNQUFNLENBQUMyRixZQUFZLENBQUNDLE9BQU8sQ0FBQ2IsSUFBSSxDQUFDO0VBQzFDLEVBQUEsQ0FBQyxDQUFDLE1BQU07RUFDTixJQUFBLE9BQU8sSUFBSTtFQUNiLEVBQUE7RUFDRjs7RUNkQSxNQUFNO0lBQUVjLFNBQVM7SUFBRUMsS0FBSztFQUFFQyxFQUFBQTtFQUFXLENBQUMsR0FBSS9GLE1BQU0sQ0FBQ2dHLEdBQUcsSUFBSWhHLE1BQU0sQ0FBQ2dHLEdBQUcsQ0FBQ0MsR0FBRyxHQUFJakcsTUFBTSxDQUFDZ0csR0FBRyxDQUFDQyxHQUFHLEdBQy9ELEVBQUU7RUFFM0IsTUFBTUMsUUFBUSxHQUFJQyxFQUFFLElBQU1uRyxNQUFNLENBQUNvRyxnQkFBZ0IsR0FBRyxJQUFJQSxnQkFBZ0IsQ0FBQ0QsRUFBRSxDQUFDLEdBQ3JELEVBQUc7RUFJMUIsTUFBTSxDQUFDRSxRQUFRLEVBQUVDLE9BQU8sQ0FBQyxHQUFHLENBQUNDLFNBQVMsRUFBRUMsUUFBUSxDQUFDLENBQUNqQixHQUFHLENBQUNXLFFBQVEsQ0FBQztFQUcvRCxNQUFNTyxTQUFTLEdBQUlDLEdBQUcsSUFBS3ZCLFNBQVMsQ0FBQ3VCLEdBQUcsQ0FBQyxLQUFLNUUsU0FBUztFQUd2RCxNQUFNNkUsVUFBVSxHQUFHLElBQUl6RixHQUFHLENBQUMwQixRQUFRLENBQUNnRSxhQUFhLENBQUNDLEdBQUcsQ0FBQyxDQUFDaEcsSUFBSSxDQUFDaUcsT0FBTyxDQUFDLG1CQUFtQixFQUFFLFNBQVMsQ0FBQztFQUVuRyxNQUFNQyxpQkFBaUIsR0FBRyxDQUN4QjtFQUNFaEMsRUFBQUEsSUFBSSxFQUFFLFVBQVU7RUFDaEJpQyxFQUFBQSxNQUFNLEVBQUVBLE1BQU0sQ0FBQyx1QkFBdUIsRUFBRSxnQkFBZ0IsQ0FBQyxDQUFDbkQsSUFBSSxDQUFDNEMsU0FBUyxDQUFDLElBQUk3RCxRQUFRLENBQUNxRSxhQUFhLENBQUMsd0NBQXdDO0VBQzlJLENBQUMsRUFDRDtFQUNFbEMsRUFBQUEsSUFBSSxFQUFFLFVBQVU7RUFDaEJpQyxFQUFBQSxNQUFNLEVBQUVBLE1BQU0sQ0FBQyxtQkFBbUIsRUFBRSxvQkFBb0IsQ0FBQyxDQUFDbkQsSUFBSSxDQUFDNEMsU0FBUyxDQUFDLElBQUk3RCxRQUFRLENBQUNxRSxhQUFhLENBQUMsdUJBQXVCO0VBQzdILENBQUMsRUFDRDtFQUNFbEMsRUFBQUEsSUFBSSxFQUFFLGNBQWM7RUFDcEJpQyxFQUFBQSxNQUFNLEVBQUVBLE1BQU10QixlQUFlLENBQUMsUUFBUSxDQUFDLElBQUllLFNBQVMsQ0FBQyw2QkFBNkIsQ0FBQyxJQUFJN0QsUUFBUSxDQUFDcUUsYUFBYSxDQUFDLG9CQUFvQjtFQUNwSSxDQUFDLENBQ0Y7RUFFRCxNQUFNQyxVQUFVLEdBQUdBLE1BQU1ILGlCQUFpQixDQUFDMUQsSUFBSSxDQUFDLENBQUM7RUFBRTJELEVBQUFBO0VBQU8sQ0FBQyxLQUFLQSxNQUFNLEVBQUUsQ0FBQztFQUN6RSxNQUFNRyxXQUFXLEdBQUc7SUFDbEJDLE1BQU0sRUFBRXhFLFFBQVEsQ0FBQ0MsSUFBSTtFQUNyQndFLEVBQUFBLE9BQU8sRUFBRTtFQUFFQyxJQUFBQSxVQUFVLEVBQUUsS0FBSztFQUFFQyxJQUFBQSxTQUFTLEVBQUUsSUFBSTtFQUFFQyxJQUFBQSxPQUFPLEVBQUU7RUFBTTtFQUNoRSxDQUFDO0VBRUQsTUFBTUMsT0FBTyxHQUFHO0lBQ2RDLEdBQUcsRUFBRSxDQUFBLEVBQUdmLFVBQVUsQ0FBQSxPQUFBLENBQVM7SUFDM0JuRyxJQUFJLEVBQUUsQ0FBQSxFQUFHbUcsVUFBVSxDQUFBLFFBQUEsQ0FBVTtFQUU3QjFDLEVBQUFBLElBQUksRUFBRTtNQUNKaEQsR0FBRyxFQUFFLENBQUEsRUFBRzBGLFVBQVUsQ0FBQSxRQUFBLENBQVU7RUFFNUJnQixJQUFBQSxJQUFJLEVBQUVBLENBQUM7RUFBRUMsTUFBQUEsS0FBSyxHQUFHLENBQUNoRixRQUFRLENBQUNDLElBQUk7T0FBRyxLQUFLK0UsS0FBSyxDQUN6Qy9ELElBQUksQ0FBRWdFLENBQUMsSUFBS0EsQ0FBQyxDQUFDekMsT0FBTyxLQUFLeUMsQ0FBQyxDQUFDekMsT0FBTyxDQUFDLE1BQU0sQ0FBQyxJQUFJeUMsQ0FBQyxDQUFDWixhQUFhLENBQUMsTUFBTSxDQUFDLENBQUMsQ0FBQztFQUUzRWEsSUFBQUEsUUFBUSxFQUFFO1FBQUVWLE1BQU0sRUFBRXhFLFFBQVEsQ0FBQ0MsSUFBSTtFQUFFd0UsTUFBQUEsT0FBTyxFQUFFO0VBQUVFLFFBQUFBLFNBQVMsRUFBRSxJQUFJO0VBQUVDLFFBQUFBLE9BQU8sRUFBRTtFQUFLO0VBQUU7S0FDaEY7RUFDRE8sRUFBQUEsUUFBUSxFQUFFO01BQ1I5RyxHQUFHLEVBQUUsQ0FBQSxFQUFHMEYsVUFBVSxDQUFBLFlBQUEsQ0FBYztFQUNoQ2dCLElBQUFBLElBQUksRUFBRUEsQ0FBQztFQUFFSyxNQUFBQSxTQUFTLEVBQUVDLEVBQUU7RUFBRUMsTUFBQUEsYUFBYSxFQUFFQztPQUFLLEtBQzFDRixFQUFFLEtBQUtFLEdBQUcsQ0FBQ0MsR0FBRyxDQUFDLGVBQWUsQ0FBQyxJQUFJSCxFQUFFLENBQUNJLGFBQWEsR0FBRyxDQUFDLElBQUlKLEVBQUUsQ0FBQ0ssVUFBVSxHQUFHLEVBQUU7S0FFaEY7RUFDREMsRUFBQUEsS0FBSyxFQUFFO01BQUV0SCxHQUFHLEVBQUUsQ0FBQSxFQUFHMEYsVUFBVSxDQUFBLFNBQUEsQ0FBVztNQUFFZ0IsSUFBSSxFQUFFQSxNQUFNL0UsUUFBUSxDQUFDcUUsYUFBYSxDQUFDLE9BQU8sQ0FBQztFQUFFdUIsSUFBQUEsZ0JBQWdCLEVBQUU7S0FBTTtFQUM3R0MsRUFBQUEsWUFBWSxFQUFFO01BQ1p4SCxHQUFHLEVBQUUsQ0FBQSxFQUFHMEYsVUFBVSxDQUFBLGdCQUFBLENBQWtCO0VBQ3BDZ0IsSUFBQUEsSUFBSSxFQUFFQSxNQUFNLENBQUMsR0FBRy9FLFFBQVEsQ0FBQzhGLGdCQUFnQixDQUFDLEdBQUcsQ0FBQyxDQUFDLENBQUM3RSxJQUFJLENBQUVyQyxFQUFFLElBQUtBLEVBQUUsQ0FBQ1EsT0FBTyxJQUFJUixFQUFFLENBQUNRLE9BQU8sQ0FBQ2pDLFFBQVEsQ0FBQyxHQUFHLENBQUMsQ0FBQztFQUNwR3lJLElBQUFBLGdCQUFnQixFQUFFO0tBQ25CO0VBQ0QvSCxFQUFBQSxPQUFPLEVBQUU7TUFBRVEsR0FBRyxFQUFFLENBQUEsRUFBRzBGLFVBQVUsQ0FBQSxXQUFBLENBQWE7RUFBRWdCLElBQUFBLElBQUksRUFBRUEsQ0FBQztFQUFFL0gsTUFBQUEsTUFBTSxFQUFFRTtFQUFFLEtBQUMsS0FBS0EsQ0FBQyxDQUFDRCxHQUFHLENBQUMsU0FBUztLQUFHO0VBRXZGOEksRUFBQUEsT0FBTyxFQUFFO01BQUUxSCxHQUFHLEVBQUUsQ0FBQSxFQUFHMEYsVUFBVSxDQUFBLFdBQUEsQ0FBYTtFQUFFZ0IsSUFBQUEsSUFBSSxFQUFFQSxDQUFDO0VBQUVPLE1BQUFBO0VBQWMsS0FBQyxLQUFLQSxhQUFhLENBQUNVLElBQUksR0FBRztLQUFHO0VBQ2pHQyxFQUFBQSxPQUFPLEVBQUU7RUFDUGxCLElBQUFBLElBQUksRUFBRUEsTUFBTVQsVUFBVSxFQUFFO0VBQ3hCc0IsSUFBQUEsZ0JBQWdCLEVBQUUsSUFBSTtFQUN0QlYsSUFBQUEsUUFBUSxFQUFFWDtFQUNaO0VBRUYsQ0FBQztFQUVELE1BQU0yQixNQUFNLEdBQUcsSUFBSTtFQUVuQixNQUFNQyxRQUFRLEdBQUcsSUFBSUMsR0FBRyxFQUFFO0VBRTFCLFNBQVNDLHVCQUF1QkEsQ0FBQ0MsVUFBVSxFQUFFO0VBRTNDLEVBQUEsSUFBSSxDQUFDbEosTUFBTSxDQUFDbUosb0JBQW9CLEVBQUU7RUFDaEMsSUFBQSxPQUFPLElBQUk7RUFDYixFQUFBO0VBQ0EsRUFBQSxNQUFNQyxHQUFHLEdBQUcsSUFBSUQsb0JBQW9CLENBQUVFLE9BQU8sSUFBSztNQUNoRCxJQUFJO0VBQ0ZBLE1BQUFBLE9BQU8sQ0FDSjdELE1BQU0sQ0FBRWpCLENBQUMsSUFBS0EsQ0FBQyxDQUFDK0UsY0FBYyxDQUFDLENBQy9CQyxPQUFPLENBQUVoRixDQUFDLElBQUs7RUFDZDZFLFFBQUFBLEdBQUcsQ0FBQ0ksU0FBUyxDQUFDakYsQ0FBQyxDQUFDNkMsTUFBTSxDQUFDO0VBQ3ZCLFFBQUEsTUFBTUEsTUFBTSxHQUFHdkYsY0FBYyxDQUFDMEMsQ0FBQyxDQUFDNkMsTUFBTSxDQUFDO0VBQ3ZDLFFBQUEsTUFBTXFDLE1BQU0sR0FBRzVFLGNBQWMsQ0FBQ04sQ0FBQyxDQUFDNkMsTUFBTSxDQUFDO1VBQ3ZDLElBQUk4QixVQUFVLEtBQUssV0FBVyxFQUFFO0VBQzlCLFVBQUEsTUFBTXhDLEdBQUcsR0FBRyxDQUFBLEVBQUcrQyxNQUFNLENBQUEsRUFBQSxFQUFLckMsTUFBTSxDQUFBLENBQUU7RUFDbEMsVUFBQSxJQUFJMkIsUUFBUSxDQUFDbEosR0FBRyxDQUFDNkcsR0FBRyxDQUFDLEVBQUU7RUFDckIsWUFBQTtFQUNGLFVBQUE7RUFDQSxVQUFBLElBQUlxQyxRQUFRLENBQUNILElBQUksR0FBR0UsTUFBTSxFQUFFO0VBQzFCQyxZQUFBQSxRQUFRLENBQUNXLEdBQUcsQ0FBQ2hELEdBQUcsQ0FBQztFQUNuQixVQUFBO0VBQ0YsUUFBQTtVQUNBYixTQUFTLENBQUNxRCxVQUFVLEVBQUU7WUFBRTlCLE1BQU07RUFBRXFDLFVBQUFBO0VBQU8sU0FBQyxDQUFDO0VBQzNDLE1BQUEsQ0FBQyxDQUFDO0VBRU4sSUFBQSxDQUFDLENBQUMsT0FBT3RILEtBQUssRUFBRSxDQUVoQjtFQUNGLEVBQUEsQ0FBQyxDQUFDO0VBQ0YsRUFBQSxPQUFPaUgsR0FBRztFQUNaO0VBRUEsTUFBTU8sYUFBYSxHQUFHO0lBQ3BCQyxPQUFPLEVBQUVoSCxRQUFRLENBQUNDLElBQUk7SUFDdEJqRCxNQUFNO0lBQ05pRyxTQUFTO0lBQ1RoQixjQUFjO0lBQ2RoRCxjQUFjO0lBQ2RPLHFCQUFxQjtJQUNyQjZHLHVCQUF1QjtFQUN2Qi9DLEVBQUFBO0VBQ0YsQ0FBQztFQUVELE1BQU0yRCxXQUFXLEdBQUcsSUFBSUMsR0FBRyxFQUFFO0VBRTdCLFNBQVNDLFVBQVVBLENBQUNyRCxHQUFHLEVBQUVzRCxNQUFNLEVBQUU7RUFDL0IsRUFBQSxNQUFNQyxNQUFNLEdBQUd4QyxPQUFPLENBQUNmLEdBQUcsQ0FBQztJQUMzQixNQUFNeUIsR0FBRyxHQUFHLElBQUkrQixlQUFlLENBQUNsSyxNQUFNLENBQUNjLFFBQVEsQ0FBQ3FKLE1BQU0sQ0FBQztFQUN2RCxFQUFBLElBQUksQ0FBQ04sV0FBVyxDQUFDaEssR0FBRyxDQUFDNkcsR0FBRyxDQUFDLElBQUl1RCxNQUFNLENBQUN0QyxJQUFJLElBQUksQ0FBQ3NDLE1BQU0sQ0FBQ3RDLElBQUksQ0FBQztFQUFFLElBQUEsR0FBR3FDLE1BQU07RUFBRTlCLElBQUFBLGFBQWEsRUFBRUM7RUFBSSxHQUFDLENBQUMsRUFBRTtNQUMzRixJQUFJOEIsTUFBTSxDQUFDbkMsUUFBUSxJQUFJLENBQUNtQyxNQUFNLENBQUNHLGVBQWUsRUFBRTtFQUU5Q0MsTUFBQUEsY0FBYyxDQUFDM0QsR0FBRyxFQUFFc0QsTUFBTSxFQUFFN0IsR0FBRyxDQUFDO0VBQ2xDLElBQUE7RUFDQSxJQUFBLE9BQU8sSUFBSTtFQUNiLEVBQUE7SUFDQSxJQUFJekIsR0FBRyxLQUFLLFNBQVMsRUFBRTtNQUNyQnVELE1BQU0sQ0FBQ2hKLEdBQUcsR0FBRyxDQUFBLEVBQUcwRixVQUFVLENBQUEsQ0FBQSxFQUFJTyxVQUFVLEVBQUUsQ0FBQ25DLElBQUksQ0FBQSxHQUFBLENBQUs7RUFDdEQsRUFBQTtFQUVBLEVBQUEsSUFBSSxDQUFDOEUsV0FBVyxDQUFDaEssR0FBRyxDQUFDNkcsR0FBRyxDQUFDLEVBQUU7RUFDekJtRCxJQUFBQSxXQUFXLENBQUNTLEdBQUcsQ0FBQzVELEdBQUcsRUFBRSxPQUFPLENBQUEsRUFBR3VELE1BQU0sQ0FBQ2hKLEdBQUcsSUFBSWdKLE1BQU0sQ0FBQSxDQUFFLENBQUMsQ0FBQztFQUN6RCxFQUFBO0VBRUEsRUFBQSxPQUFPSixXQUFXLENBQUN6QixHQUFHLENBQUMxQixHQUFHLENBQUMsQ0FDeEI2RCxJQUFJLENBQUU5SyxDQUFDLElBQU1BLENBQUMsQ0FBQytLLE9BQU8sSUFBSS9LLENBQUMsQ0FBQytLLE9BQU8sQ0FBQ1IsTUFBTSxDQUFDLElBQU0sT0FBT3ZLLENBQUMsS0FBSyxVQUFVLElBQUlBLENBQUMsQ0FBQ3VLLE1BQU0sQ0FBRSxDQUFDLENBQ3ZGUyxLQUFLLENBQUMsTUFBTSxDQUFxQyxDQUFDLENBQUM7RUFDeEQ7RUFFQSxTQUFTQyxXQUFXQSxDQUFDbEYsTUFBTSxHQUFHQSxNQUFNLElBQUksRUFBRXdFLE1BQU0sR0FBR0wsYUFBYSxFQUFFO0VBQ2hFZ0IsRUFBQUEsTUFBTSxDQUFDdEIsT0FBTyxDQUFDNUIsT0FBTyxDQUFDLENBQ3BCakMsTUFBTSxDQUFDLENBQUMsR0FBR3lFLE1BQU0sQ0FBQyxLQUFLekUsTUFBTSxDQUFDeUUsTUFBTSxDQUFDLENBQUMsQ0FDdEMxRSxHQUFHLENBQUMsQ0FBQyxDQUFDbUIsR0FBRyxDQUFDLEtBQUtxRCxVQUFVLENBQUNyRCxHQUFHLEVBQUVzRCxNQUFNLENBQUMsQ0FBQztFQUM1QztFQUVBLFNBQVNLLGNBQWNBLENBQUMzRCxHQUFHLEVBQUVzRCxNQUFNLEVBQUU3QixHQUFHLEVBQUU7RUFDeEMsRUFBQSxNQUFNOEIsTUFBTSxHQUFHeEMsT0FBTyxDQUFDZixHQUFHLENBQUM7RUFDM0IsRUFBQSxNQUFNMEMsR0FBRyxHQUFHbEQsUUFBUSxDQUFFMEUsU0FBUyxJQUFLO0VBQ2xDLElBQUEsTUFBTWhELEtBQUssR0FBR2dELFNBQVMsQ0FBQ0MsT0FBTyxDQUFFQyxDQUFDLElBQUssQ0FBQyxHQUFHQSxDQUFDLENBQUNDLFVBQVUsQ0FBQyxDQUFDO01BQ3pELElBQUlkLE1BQU0sQ0FBQ3RDLElBQUksQ0FBQztFQUFFTyxNQUFBQSxhQUFhLEVBQUVDLEdBQUc7RUFBRVAsTUFBQUE7RUFBTSxLQUFDLENBQUMsRUFBRTtRQUM5Q3FDLE1BQU0sQ0FBQ0csZUFBZSxHQUFHLEtBQUs7UUFDOUJoQixHQUFHLENBQUM0QixVQUFVLEVBQUU7RUFDaEJqQixNQUFBQSxVQUFVLENBQUNyRCxHQUFHLEVBQUVzRCxNQUFNLENBQUM7RUFDekIsSUFBQTtFQUNGLEVBQUEsQ0FBQyxDQUFDO0lBRUYsSUFBSVosR0FBRyxZQUFZaEQsZ0JBQWdCLEVBQUU7TUFDbkM2RCxNQUFNLENBQUNHLGVBQWUsR0FBRyxJQUFJO0VBQzdCaEIsSUFBQUEsR0FBRyxDQUFDNkIsT0FBTyxDQUNUaEIsTUFBTSxDQUFDbkMsUUFBUSxDQUFDVixNQUFNLEVBQ3RCNkMsTUFBTSxDQUFDbkMsUUFBUSxDQUFDVCxPQUNsQixDQUFDO0VBQ0gsRUFBQTtFQUNGO0VBTUEsSUFBSTZELFNBQVMsR0FBR3BDLE1BQU07RUFFdEIsU0FBU3FDLGVBQWVBLENBQUNqQyxVQUFVLEVBQUVrQyxJQUFJLEVBQUUzRyxDQUFDLEVBQUU7SUFDNUMsTUFBTTtNQUFFNEcsTUFBTTtFQUFFbkgsSUFBQUE7RUFBRyxHQUFDLEdBQUdsRSxNQUFNLENBQUNnRyxHQUFHLENBQUNDLEdBQUc7SUFDckMsSUFBSUYsVUFBVSxJQUFJbUYsU0FBUyxFQUFFO0VBQzNCQSxJQUFBQSxTQUFTLElBQUksQ0FBQztFQUVkLElBQUEsTUFBTXJJLElBQUksR0FBR3lJLElBQUksQ0FBQ0MsU0FBUyxDQUFDO1FBQUVGLE1BQU07UUFBRW5ILEVBQUU7RUFBRXNILE1BQUFBLE9BQU8sRUFBRXpLLGFBQWEsQ0FBQ2YsTUFBTSxDQUFDZ0csR0FBRyxDQUFDeUYsWUFBWSxJQUFJLE1BQU0sQ0FBQyxFQUFFO1FBQUV2QyxVQUFVO1FBQUV6RSxDQUFDO1FBQUUsR0FBRzJHO09BQU0sRUFBRTFLLGdCQUFnQixDQUFDO01BQ2xKLE1BQU1nTCxTQUFTLEdBQUcxTCxNQUFNLENBQUMyTCxVQUFVLEdBQUcsQ0FBQSxDQUFBLEVBQUksSUFBSXpCLGVBQWUsQ0FBQ2xLLE1BQU0sQ0FBQzJMLFVBQVUsQ0FBQyxDQUFDeEssUUFBUSxFQUFFLENBQUEsQ0FBRSxHQUFHLEVBQUU7TUFDbEcsTUFBTTtFQUFFTixNQUFBQSxJQUFJLEVBQUVJLEdBQUc7RUFBRWhCLE1BQUFBO09BQVEsR0FBRyxJQUFJaUIsR0FBRyxDQUFDLFFBQVFtSyxNQUFNLENBQUEsRUFBR0ssU0FBUyxDQUFDckgsTUFBTSxHQUFHLENBQUMsR0FBR3FILFNBQVMsR0FBRyxFQUFFLEVBQUUsRUFBRTdGLFNBQVMsQ0FBQytGLGNBQWMsQ0FBQztFQUN6SCxJQUFBLElBQUk1TCxNQUFNLENBQUNjLFFBQVEsQ0FBQ2IsTUFBTSxLQUFLQSxNQUFNLEVBQUU7RUFDckMsTUFBQSxNQUFNNEwsT0FBTyxHQUFHO0VBQUVDLFFBQUFBLElBQUksRUFBRTtTQUFvQjtFQUM1Q3RKLE1BQUFBLFNBQVMsQ0FBQ3VKLFVBQVUsQ0FBQzlLLEdBQUcsRUFBRSxJQUFJK0ssSUFBSSxDQUFDLENBQUNuSixJQUFJLENBQUMsRUFBRWdKLE9BQU8sQ0FBQyxDQUFDO0VBRXRELElBQUEsQ0FBQyxNQUFNO0VBQ0xySixNQUFBQSxTQUFTLENBQUN1SixVQUFVLENBQUM5SyxHQUFHLEVBQUU0QixJQUFJLENBQUM7RUFDakMsSUFBQTtNQUVBb0osT0FBTyxDQUFDQyxLQUFLLENBQUMsQ0FBQSxLQUFBLEVBQVFoRCxVQUFVLENBQUEsQ0FBRSxFQUFFa0MsSUFBSSxDQUFDO0VBQzNDLEVBQUE7RUFDRjtFQUVBLFNBQVNlLFlBQVlBLEdBQUc7RUFDdEIsRUFBQSxPQUFPckcsS0FBSyxJQUFJQSxLQUFLLENBQUN6QixNQUFNLEVBQUU7RUFDNUIsSUFBQSxNQUFNK0gsRUFBRSxHQUFHdEcsS0FBSyxDQUFDdUcsS0FBSyxFQUFFO01BQ3hCbEIsZUFBZSxDQUFDLEdBQUdpQixFQUFFLENBQUM7RUFDeEIsRUFBQTtFQUNGO0VBRUEsU0FBU0UscUJBQXFCQSxHQUFHO0lBRS9CLE1BQU1DLFFBQVEsR0FBR0EsQ0FBQzlDLE1BQU0sRUFBRXFDLElBQUksRUFBRTlELFNBQVMsS0FBSztFQUU1QyxJQUFBLE1BQU13RSxPQUFPLEdBQUc7UUFBRS9DLE1BQU0sRUFBRUEsTUFBTSxJQUFJMUksYUFBYSxDQUFDSyxJQUFJLENBQUNxSSxNQUFNLENBQUM7UUFBRXJDLE1BQU0sRUFBRXhFLFFBQVEsQ0FBQzZKO09BQWlCO01BR2xHLElBQUk3SixRQUFRLENBQUM4SixZQUFZLEVBQUU7RUFFekI5SixNQUFBQSxRQUFRLENBQUMrSixnQkFBZ0IsQ0FBQyxvQkFBb0IsRUFBRSxNQUFNO1VBRXBESCxPQUFPLENBQUNwRixNQUFNLEdBQUcsYUFBYTtFQUM5QnZCLFFBQUFBLFNBQVMsQ0FBQyxVQUFVLEVBQUUyRyxPQUFPLENBQUM7RUFDaEMsTUFBQSxDQUFDLEVBQUU7RUFDREksUUFBQUEsSUFBSSxFQUFFO0VBQ1IsT0FBQyxDQUFDO1FBQ0YsSUFBSWQsSUFBSSxLQUFLLFVBQVUsRUFBRTtFQUN2QmpHLFFBQUFBLFNBQVMsQ0FBQyxXQUFXLEVBQUUyRyxPQUFPLENBQUM7RUFDakMsTUFBQTtFQUNGLElBQUEsQ0FBQyxNQUFNLElBQUlWLElBQUksS0FBSyxRQUFRLElBQUlyQyxNQUFNLEtBQUt6SixNQUFNLENBQUNjLFFBQVEsQ0FBQ0QsSUFBSSxFQUFFO0VBQy9EZ0YsTUFBQUEsU0FBUyxDQUFDLFFBQVEsRUFBRTJHLE9BQU8sQ0FBQztFQUM5QixJQUFBLENBQUMsTUFBTSxJQUFJVixJQUFJLElBQUlBLElBQUksS0FBSyxVQUFVLEVBQUU7RUFDdENqRyxNQUFBQSxTQUFTLENBQUNpRyxJQUFJLEVBQUVVLE9BQU8sQ0FBQztFQUMxQixJQUFBLENBQUMsTUFBTSxJQUFJL0MsTUFBTSxJQUFJekosTUFBTSxDQUFDYyxRQUFRLENBQUNiLE1BQU0sS0FBSyxJQUFJaUIsR0FBRyxDQUFDdUksTUFBTSxDQUFDLENBQUN4SixNQUFNLEVBQUU7RUFDdEU0RixNQUFBQSxTQUFTLENBQUMsVUFBVSxFQUFFMkcsT0FBTyxDQUFDO0VBQ2hDLElBQUEsQ0FBQyxNQUFNO0VBQ0wzRyxNQUFBQSxTQUFTLENBQUMsT0FBTyxFQUFFMkcsT0FBTyxDQUFDO0VBQzdCLElBQUE7TUFDQXpDLFVBQVUsQ0FBQyxVQUFVLEVBQUU7RUFBRSxNQUFBLEdBQUdKLGFBQWE7RUFBRTNCLE1BQUFBO0VBQVUsS0FBQyxDQUFDO0lBQ3pELENBQUM7RUFDRCxFQUFBLE1BQU02RSxTQUFTLEdBQUcsSUFBSTdELEdBQUcsRUFBRTtFQUMzQixFQUFBLElBQUk4RCxtQkFBbUIsQ0FBRUMsSUFBSSxJQUFLQSxJQUFJLENBQ25DQyxVQUFVLEVBQUUsQ0FDWnhILE1BQU0sQ0FBQyxDQUFDO0VBQUVzRyxJQUFBQTtLQUFNLEtBQUssQ0FBQ2UsU0FBUyxDQUFDaE4sR0FBRyxDQUFDaU0sSUFBSSxDQUFDLENBQUMsQ0FDMUN2RyxHQUFHLENBQUVoQixDQUFDLElBQUssQ0FBQ0EsQ0FBQyxFQUFFc0ksU0FBUyxDQUFDbkQsR0FBRyxDQUFDbkYsQ0FBQyxDQUFDdUgsSUFBSSxDQUFDLENBQUMsQ0FBQyxDQUN0Q3ZHLEdBQUcsQ0FBQyxDQUFDLENBQUNoQixDQUFDLENBQUMsS0FBS2dJLFFBQVEsQ0FDcEJ2TSxNQUFNLENBQUNnRyxHQUFHLENBQUNpSCxRQUFRLElBQUlySyxRQUFRLENBQUNxSyxRQUFRLEVBQ3hDMUksQ0FBQyxDQUFDdUgsSUFBSSxFQUNOdkgsQ0FDRixDQUFDLENBQUMsQ0FBQyxDQUFDMEcsT0FBTyxDQUFDO0VBQUVhLElBQUFBLElBQUksRUFBRSxZQUFZO0VBQUVvQixJQUFBQSxRQUFRLEVBQUU7RUFBSyxHQUFDLENBQUM7RUFDdkQ7RUFFQSxTQUFTQyx1QkFBdUJBLEdBQUc7RUFDakMsRUFBQSxNQUFNL0QsR0FBRyxHQUFHLElBQUkwRCxtQkFBbUIsQ0FBRUMsSUFBSSxJQUFLO01BQzVDLElBQUk7RUFDRixNQUFBLE1BQU0xRCxPQUFPLEdBQUcwRCxJQUFJLENBQUNDLFVBQVUsRUFBRTtRQUNqQzNELE9BQU8sQ0FDSjdELE1BQU0sQ0FBRWpCLENBQUMsSUFBSyxDQUFDQSxDQUFDLENBQUM2SSxjQUFjLElBQUk3SSxDQUFDLENBQUM2SSxjQUFjLEdBQUcsR0FBRyxDQUFDLENBQzFENUgsTUFBTSxDQUFFakIsQ0FBQyxJQUFLdkUsTUFBTSxDQUFDYyxRQUFRLENBQUN1TSxRQUFRLEtBQUssSUFBSW5NLEdBQUcsQ0FBQ3FELENBQUMsQ0FBQ1EsSUFBSSxDQUFDLENBQUNzSSxRQUFRLElBQUl6TixNQUFNLENBQUNDLEdBQUcsQ0FBQyxjQUFjLENBQUMsQ0FBQyxDQUNsRzJGLE1BQU0sQ0FBRWpCLENBQUMsSUFBSztVQUNiLE1BQU07WUFBRWpELFFBQVE7RUFBRStMLFVBQUFBO0VBQVMsU0FBQyxHQUFHLElBQUluTSxHQUFHLENBQUNxRCxDQUFDLENBQUNRLElBQUksQ0FBQztFQUM5QyxRQUFBLE1BQU11SSxRQUFRLEdBQUdoTSxRQUFRLENBQUN5QyxLQUFLLENBQzdCc0osUUFBUSxLQUFLck4sTUFBTSxDQUFDYyxRQUFRLENBQUN1TSxRQUFRLEdBQ2pDLHdDQUF3QyxHQUN4QywwQ0FDTixDQUFDO1VBQ0QsTUFBTUUsUUFBUSxHQUFHM04sTUFBTSxDQUFDQyxHQUFHLENBQUMsY0FBYyxDQUFDLEtBQUt5QixRQUFRLENBQUN2QixRQUFRLENBQUMseUJBQXlCLENBQUMsSUFBSXVCLFFBQVEsQ0FBQ3ZCLFFBQVEsQ0FBQyw2QkFBNkIsQ0FBQyxDQUFDO0VBQ2pKLFFBQUEsTUFBTXlOLE9BQU8sR0FBRzVOLE1BQU0sQ0FBQ0MsR0FBRyxDQUFDLGNBQWMsQ0FBQyxJQUFJeUIsUUFBUSxDQUFDeUMsS0FBSyxDQUFDLHFCQUFxQixDQUFDO0VBQ25GLFFBQUEsT0FBT3VKLFFBQVEsSUFBSUMsUUFBUSxJQUFJQyxPQUFPO0VBQ3hDLE1BQUEsQ0FBQyxDQUFDLENBQ0RqRSxPQUFPLENBQUVoRixDQUFDLElBQUs7VUFDZHNCLFNBQVMsQ0FBQyxjQUFjLEVBQUU7WUFBRTRELE1BQU0sRUFBRWxGLENBQUMsQ0FBQ1EsSUFBSTtFQUFFcUMsVUFBQUEsTUFBTSxFQUFFcUcsSUFBSSxDQUFDQyxLQUFLLENBQUNuSixDQUFDLENBQUNvSixRQUFRO0VBQUUsU0FBQyxDQUFDO0VBQy9FLE1BQUEsQ0FBQyxDQUFDO0VBQ0p0RSxNQUFBQSxPQUFPLENBQ0o3RCxNQUFNLENBQUVqQixDQUFDLElBQUtBLENBQUMsQ0FBQzZJLGNBQWMsSUFBSSxHQUFHLENBQUMsQ0FDdEM1SCxNQUFNLENBQUVqQixDQUFDLElBQUssQ0FBRSxJQUFJckQsR0FBRyxDQUFDcUQsQ0FBQyxDQUFDUSxJQUFJLENBQUMsQ0FBQ3pELFFBQVEsQ0FBQ3lDLEtBQUssQ0FBQyx5QkFBeUIsQ0FBRSxDQUFDLENBQzNFd0YsT0FBTyxDQUFFaEYsQ0FBQyxJQUFLO1VBQ2RzQixTQUFTLENBQUMsaUJBQWlCLEVBQUU7WUFBRTRELE1BQU0sRUFBRWxGLENBQUMsQ0FBQ1EsSUFBSTtZQUFFcUMsTUFBTSxFQUFFN0MsQ0FBQyxDQUFDNkk7RUFBZSxTQUFDLENBQUM7RUFDNUUsTUFBQSxDQUFDLENBQUM7RUFFTixJQUFBLENBQUMsQ0FBQyxPQUFPakwsS0FBSyxFQUFFLENBRWhCO0VBQ0YsRUFBQSxDQUFDLENBQUM7SUFDRmlILEdBQUcsQ0FBQzZCLE9BQU8sQ0FBQztFQUFFYSxJQUFBQSxJQUFJLEVBQUUsVUFBVTtFQUFFb0IsSUFBQUEsUUFBUSxFQUFFO0VBQUssR0FBQyxDQUFDO0VBQ25EO0VBR0EsU0FBU1UsZ0JBQWdCQSxHQUFHO0VBQzFCLEVBQUEsSUFBSSxDQUFDdkgsUUFBUSxJQUFJQSxRQUFRLENBQUN3SCxNQUFNLEVBQUU7RUFDaEMsSUFBQTtFQUNGLEVBQUE7SUFDQXhILFFBQVEsQ0FBQ3dILE1BQU0sR0FBRyxJQUFJO0VBQ3RCeEgsRUFBQUEsUUFBUSxDQUFDNEUsT0FBTyxDQUNkckksUUFBUSxDQUFDQyxJQUFJLEVBRWI7RUFBRTJFLElBQUFBLE9BQU8sRUFBRSxJQUFJO0VBQUVGLElBQUFBLFVBQVUsRUFBRSxJQUFJO01BQUV3RyxlQUFlLEVBQUUsQ0FBQyxtQkFBbUI7RUFBRSxHQUM1RSxDQUFDO0VBQ0g7RUFHQSxTQUFTQyxlQUFlQSxHQUFHO0VBQ3pCLEVBQUEsSUFBSSxDQUFDekgsT0FBTyxJQUFJQSxPQUFPLENBQUN1SCxNQUFNLEVBQUU7RUFDOUIsSUFBQTtFQUNGLEVBQUE7SUFDQXZILE9BQU8sQ0FBQ3VILE1BQU0sR0FBRyxJQUFJO0VBQ3JCdkgsRUFBQUEsT0FBTyxDQUFDMkUsT0FBTyxDQUNickksUUFBUSxDQUFDQyxJQUFJLEVBRWI7RUFBRTJFLElBQUFBLE9BQU8sRUFBRSxJQUFJO0VBQUVGLElBQUFBLFVBQVUsRUFBRSxLQUFLO0VBQUVDLElBQUFBLFNBQVMsRUFBRTtFQUFLLEdBQ3RELENBQUM7RUFDSDtFQUVBLFNBQVN5RyxvQkFBb0JBLENBQUN4TSxFQUFFLEVBQUU7RUFDaEMsRUFBQSxNQUFNeU0sUUFBUSxHQUFHaEYsdUJBQXVCLENBQUMsV0FBVyxDQUFDO0VBQ3JELEVBQUEsSUFBSWdGLFFBQVEsRUFBRTtFQUNaLElBQUEsTUFBTUMsTUFBTSxHQUFHMU0sRUFBRSxDQUFDQyxZQUFZLENBQUMsbUJBQW1CLENBQUMsR0FBRyxDQUFDRCxFQUFFLENBQUMsR0FBR0EsRUFBRSxDQUFDa0gsZ0JBQWdCLENBQUMsaUNBQWlDLENBQUM7TUFDbkh3RixNQUFNLENBQUMzRSxPQUFPLENBQUU0RSxDQUFDLElBQUtGLFFBQVEsQ0FBQ2hELE9BQU8sQ0FBQ2tELENBQUMsQ0FBQyxDQUFDO0VBQzVDLEVBQUE7RUFDRjtFQUVBLE1BQU1DLGFBQWEsR0FBRyxJQUFJcEYsR0FBRyxFQUFFO0VBQy9CLFNBQVNxRixvQkFBb0JBLENBQUNDLE1BQU0sRUFBRTtFQUNwQyxFQUFBLE1BQU1DLFFBQVEsR0FBR3RGLHVCQUF1QixDQUFDLFdBQVcsQ0FBQztFQUNyRCxFQUFBLElBQUlzRixRQUFRLEVBQUU7TUFDWkQsTUFBTSxDQUFDNUYsZ0JBQWdCLENBQUMsMkJBQTJCLENBQUMsQ0FBQ2EsT0FBTyxDQUFFdUIsQ0FBQyxJQUFLO0VBQ2xFLE1BQUEsSUFBSSxDQUFDc0QsYUFBYSxDQUFDdk8sR0FBRyxDQUFDaUwsQ0FBQyxDQUFDLEVBQUU7RUFDekJzRCxRQUFBQSxhQUFhLENBQUMxRSxHQUFHLENBQUNvQixDQUFDLENBQUM7RUFDcEJ5RCxRQUFBQSxRQUFRLENBQUN0RCxPQUFPLENBQUNILENBQUMsQ0FBQztFQUNyQixNQUFBO0VBQ0YsSUFBQSxDQUFDLENBQUM7RUFDSixFQUFBO0VBQ0Y7RUFFQSxTQUFTMEQsV0FBV0EsQ0FBQ3BDLEVBQUUsRUFBRXFDLEVBQUUsRUFBRW5LLEtBQUssRUFBRTtJQUNsQyxPQUFPM0QsdUJBQXVCLENBQUNaLFFBQVEsQ0FBQ3FNLEVBQUUsQ0FBQyxJQUFJcUMsRUFBRSxDQUFDbkssS0FBSyxDQUFDO0VBQzFEO0VBR0EsU0FBU2lDLFNBQVNBLENBQUNxRSxTQUFTLEVBQUU7RUFFNUJBLEVBQUFBLFNBQVMsQ0FDTnBGLE1BQU0sQ0FBRXNGLENBQUMsSUFBS0EsQ0FBQyxDQUFDZ0IsSUFBSSxLQUFLLFlBQVksSUFBSWhCLENBQUMsQ0FBQzRELGFBQWEsS0FBSyxtQkFBbUIsQ0FBQyxDQUNqRmxKLE1BQU0sQ0FBRXNGLENBQUMsSUFBS0EsQ0FBQyxDQUFDMUQsTUFBTSxDQUFDekYsT0FBTyxDQUFDZ04sV0FBVyxLQUFLLFFBQVEsQ0FBQyxDQUN4RHBGLE9BQU8sQ0FBRXVCLENBQUMsSUFBSztFQUNkMEQsSUFBQUEsV0FBVyxDQUFDLE1BQU0sRUFBR2hOLEVBQUUsSUFBS2tKLFdBQVcsQ0FBRWpMLENBQUMsSUFBS0EsQ0FBQyxDQUFDK0ksZ0JBQWdCLEVBQUU7RUFBRSxNQUFBLEdBQUdtQixhQUFhO0VBQUVDLE1BQUFBLE9BQU8sRUFBRXBJO0VBQUcsS0FBQyxDQUFDLEVBQUVzSixDQUFDLENBQUMxRCxNQUFNLENBQUM7TUFDaEhvSCxXQUFXLENBQUMsV0FBVyxFQUFFUixvQkFBb0IsRUFBRWxELENBQUMsQ0FBQzFELE1BQU0sQ0FBQztFQUMxRCxFQUFBLENBQUMsQ0FBQztFQUNOO0VBR0EsU0FBU1osUUFBUUEsQ0FBQ29FLFNBQVMsRUFBRTtFQUUzQkEsRUFBQUEsU0FBUyxDQUNOckIsT0FBTyxDQUFFdUIsQ0FBQyxJQUFLO01BQ2QwRCxXQUFXLENBQUMsV0FBVyxFQUFFSCxvQkFBb0IsRUFBRXZELENBQUMsQ0FBQzFELE1BQU0sQ0FBQztFQUMxRCxFQUFBLENBQUMsQ0FBQztFQUNOO0VBRUEsU0FBU3dILHFCQUFxQkEsR0FBRztFQUMvQmhCLEVBQUFBLGdCQUFnQixFQUFFO0VBQ2xCRyxFQUFBQSxlQUFlLEVBQUU7RUFFakJuTCxFQUFBQSxRQUFRLENBQUMrSixnQkFBZ0IsQ0FBQyxPQUFPLEVBQUd0SyxLQUFLLElBQUs7TUFDNUMsSUFBSUEsS0FBSyxDQUFDd00sWUFBWSxFQUFFO0VBQ3RCLE1BQUE7RUFDRixJQUFBO01BRUFoSixTQUFTLENBQUMsT0FBTyxFQUFFO0VBQUV1QixNQUFBQSxNQUFNLEVBQUV2RixjQUFjLENBQUNRLEtBQUssQ0FBQytFLE1BQU0sQ0FBQztFQUFFcUMsTUFBQUEsTUFBTSxFQUFFNUUsY0FBYyxDQUFDeEMsS0FBSyxDQUFDK0UsTUFBTSxDQUFDO1FBQUUsR0FBR2hGLHFCQUFxQixDQUFDQyxLQUFLO0VBQUUsS0FBQyxDQUFDO0VBQ3JJLEVBQUEsQ0FBQyxDQUFDO0VBR0ZpSyxFQUFBQSxxQkFBcUIsRUFBRTtFQUN2QmEsRUFBQUEsdUJBQXVCLEVBQUU7RUFDekJhLEVBQUFBLG9CQUFvQixDQUFDcEwsUUFBUSxDQUFDQyxJQUFJLENBQUM7RUFDbkN3TCxFQUFBQSxvQkFBb0IsQ0FBQ3pMLFFBQVEsQ0FBQ0MsSUFBSSxDQUFDO0VBR25DNkgsRUFBQUEsV0FBVyxFQUFFO0VBRWIsRUFBQSxNQUFNdEQsTUFBTSxHQUFHNUUsU0FBUyxDQUFDc00sUUFBUTtFQUNqQyxFQUFBLE1BQU1yRixNQUFNLEdBQUc3RyxRQUFRLENBQUNFLGVBQWUsQ0FBQ2lNLElBQUk7SUFDNUNsSixTQUFTLENBQUMsVUFBVSxFQUFFO01BQUU0RCxNQUFNO0VBQUVyQyxJQUFBQTtFQUFPLEdBQUMsQ0FBQztFQUMzQztFQUVBLFNBQVM0SCxZQUFZQSxHQUFHO0lBQ3RCLElBQUk7RUFDRixJQUFBLElBQUluSixTQUFTLEVBQUU7RUFDYitJLE1BQUFBLHFCQUFxQixFQUFFO0VBQ3ZCNU8sTUFBQUEsTUFBTSxDQUFDZ0csR0FBRyxDQUFDQyxHQUFHLENBQUNnSixTQUFTLEdBQUc5RCxlQUFlO0VBQzFDZ0IsTUFBQUEsWUFBWSxFQUFFO0VBQ2hCLElBQUE7RUFFRixFQUFBLENBQUMsQ0FBQyxPQUFPaEssS0FBSyxFQUFFLENBRWhCO0VBQ0Y7RUFFQTZNLFlBQVksRUFBRTs7In0=
