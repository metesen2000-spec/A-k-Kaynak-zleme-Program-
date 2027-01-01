/* Gercek RSS/Atom/JSON Feed toplama adaptoru.
 * Tarayici PWA icin dogrudan CORS isteklerini dener; gerekirse salt okunur
 * allorigins proxy'sine fallback eder. ETag/Last-Modified/429 Retry-After uygulanir.
 */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});

  var DEFAULT_SOURCES = [
    { id: 'live-bbc', name: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', feedUrl: 'https://feeds.bbci.co.uk/news/world/rss.xml', type: 'rss', country: 'GB', language: 'en', category: 'Jeopolitik', reliability: 'B', heartbeatSec: 300, active: true },
    { id: 'live-guardian', name: 'The Guardian World', url: 'https://www.theguardian.com/world', feedUrl: 'https://www.theguardian.com/world/rss', type: 'rss', country: 'GB', language: 'en', category: 'Jeopolitik', reliability: 'B', heartbeatSec: 300, active: true },
    { id: 'live-dw', name: 'Deutsche Welle', url: 'https://www.dw.com', feedUrl: 'https://rss.dw.com/rdf/rss-en-all', type: 'rss', country: 'DE', language: 'en', category: 'Jeopolitik', reliability: 'B', heartbeatSec: 300, active: true },
    { id: 'live-un', name: 'UN News', url: 'https://news.un.org', feedUrl: 'https://news.un.org/feed/subscribe/en/news/all/rss.xml', type: 'rss', country: 'INT', language: 'en', category: 'Uluslararasi Orgutler', reliability: 'A', heartbeatSec: 300, active: true },
    { id: 'live-nato', name: 'NATO News', url: 'https://www.nato.int', feedUrl: 'https://www.nato.int/cps/en/natohq/rss_feed.htm', type: 'rss', country: 'INT', language: 'en', category: 'Savunma ve NATO', reliability: 'A', heartbeatSec: 300, active: true },
    { id: 'live-breaking-defense', name: 'Breaking Defense', url: 'https://breakingdefense.com', feedUrl: 'https://breakingdefense.com/feed/', type: 'rss', country: 'US', language: 'en', category: 'Savunma Sanayii', reliability: 'B', heartbeatSec: 300, active: true },
    { id: 'live-naval-news', name: 'Naval News', url: 'https://www.navalnews.com', feedUrl: 'https://www.navalnews.com/feed/', type: 'rss', country: 'INT', language: 'en', category: 'Deniz Kuvvetleri', reliability: 'B', heartbeatSec: 300, active: true },
    { id: 'live-csis', name: 'CSIS', url: 'https://www.csis.org', feedUrl: 'https://www.csis.org/analysis/rss.xml', type: 'rss', country: 'US', language: 'en', category: 'Arastirma', reliability: 'A', heartbeatSec: 600, active: true },
    { id: 'live-chatham', name: 'Chatham House', url: 'https://www.chathamhouse.org', feedUrl: 'https://www.chathamhouse.org/rss.xml', type: 'rss', country: 'GB', language: 'en', category: 'Arastirma', reliability: 'A', heartbeatSec: 600, active: true },
    { id: 'live-warzone', name: 'The War Zone', url: 'https://www.twz.com', feedUrl: 'https://www.twz.com/feed', type: 'rss', country: 'US', language: 'en', category: 'Askeri Teknoloji', reliability: 'B', heartbeatSec: 300, active: true }
  ];

  function Collector(engine, opts) {
    opts = opts || {};
    this.engine = engine;
    this.sources = opts.sources ? opts.sources.slice() : DEFAULT_SOURCES.slice();
    this.cache = {};
    this.running = false;
    this.stats = { checked: 0, fetched: 0, ingested: 0, errors: 0 };
  }

  Collector.prototype.sourceForEngine = function (s) {
    return {
      id: s.id, name: s.name, kind: 'OSINT', channel: 'RSS', reliability: s.reliability || 'C',
      origin: s.id, heartbeatSec: s.heartbeatSec || 300, url: s.url, feedUrl: s.feedUrl,
      country: s.country, language: s.language, category: s.category,
      type: s.type || 'rss', active: s.active !== false, official: !!s.official,
      lastAttempt: 0, lastOk: 0, lastError: 0, lastErrorText: '', okCount: 0, errCount: 0
    };
  };

  Collector.prototype.register = function () {
    var self = this;
    this.sources.forEach(function (s) {
      if (self.engine.sources[s.id]) Object.assign(self.engine.sources[s.id], self.sourceForEngine(s));
      else self.engine.addSource(self.sourceForEngine(s));
    });
  };

  Collector.prototype.fetchText = async function (url, source) {
    var state = this.cache[url] || {};
    var headers = { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/feed+json, application/json' };
    if (state.etag) headers['If-None-Match'] = state.etag;
    if (state.lastModified) headers['If-Modified-Since'] = state.lastModified;

    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 15000) : null;
    try {
      var response = await fetch(url, { headers: headers, signal: controller ? controller.signal : undefined, credentials: 'omit' });
      if (response.status === 304) return { notModified: true };
      if (!response.ok) {
        var err = new Error('HTTP ' + response.status);
        err.retryAfter = response.headers.get('Retry-After');
        throw err;
      }
      var text = await response.text();
      state.etag = response.headers.get('ETag') || state.etag;
      state.lastModified = response.headers.get('Last-Modified') || state.lastModified;
      this.cache[url] = state;
      return { text: text };
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  Collector.prototype.collectOne = async function (source) {
    if (!source.active) return { source: source, skipped: true };
    var engSource = this.engine.sources[source.id];
    engSource.lastAttempt = Date.now();
    this.stats.checked++;
    var result;
    try {
      try {
        result = await this.fetchText(source.feedUrl, source);
      } catch (directError) {
        if (directError.retryAfter) throw directError;
        var proxy = 'https://api.allorigins.win/raw?url=' + encodeURIComponent(source.feedUrl);
        result = await this.fetchText(proxy, source);
      }
      if (result.notModified) {
        engSource.lastOk = Date.now();
        engSource.okCount++;
        return { source: source, notModified: true };
      }
      var text = result.text;
      var items = [];
      var trimmed = text.trim();
      if (trimmed.charAt(0) === '{' || trimmed.charAt(0) === '[') {
        items = HI.ingest.parseJSONFeed(JSON.parse(trimmed), source.id);
      } else {
        items = HI.ingest.parseRSS(trimmed, source.id);
      }
      var ingested = 0;
      items.forEach(function (item) {
        if (!item.title) return;
        var res = this.engine.ingest(item);
        if (res && res.report && !res.dup) ingested++;
      }, this);
      engSource.lastOk = Date.now();
      engSource.lastError = 0;
      engSource.lastErrorText = '';
      engSource.okCount++;
      this.stats.fetched++;
      this.stats.ingested += ingested;
      return { source: source, count: items.length, ingested: ingested };
    } catch (error) {
      engSource.errCount = (engSource.errCount || 0) + 1;
      engSource.lastError = Date.now();
      engSource.lastErrorText = error.message || 'Baglanti hatasi';
      engSource.retryAfter = error.retryAfter ? Date.parse(error.retryAfter) : 0;
      this.stats.errors++;
      return { source: source, error: engSource.lastErrorText };
    }
  };

  Collector.prototype.collectAll = async function () {
    if (this.running) return [];
    this.running = true;
    var results = [];
    try {
      for (var i = 0; i < this.sources.length; i++) {
        if (!this.sources[i].active) continue;
        results.push(await this.collectOne(this.sources[i]));
        await new Promise(function (resolve) { setTimeout(resolve, 250); });
      }
    } finally {
      this.running = false;
    }
    return results;
  };

  Collector.prototype.add = function (source) {
    var s = Object.assign({ id: 'live-' + (Date.now().toString(36)), active: true, heartbeatSec: 300, type: 'rss', reliability: 'C' }, source);
    this.sources.push(s);
    this.engine.addSource(this.sourceForEngine(s));
    return s;
  };

  Collector.prototype.update = function (id, patch) {
    var s = this.sources.find(function (x) { return x.id === id; });
    if (!s) return null;
    Object.assign(s, patch);
    var es = this.sourceForEngine(s);
    if (this.engine.sources[id]) Object.assign(this.engine.sources[id], es);
    else this.engine.addSource(es);
    return s;
  };

  Collector.prototype.remove = function (id) {
    this.sources = this.sources.filter(function (x) { return x.id !== id; });
    delete this.engine.sources[id];
  };

  HI.LiveFeeds = Collector;
  HI.DEFAULT_LIVE_SOURCES = DEFAULT_SOURCES;
})(typeof globalThis !== 'undefined' ? globalThis : this);
