/**
 * Pure browser-native runner for xueqiu.com/read_stock_quote.
 * Uses verified stock.xueqiu.com/v5/stock/batch/quote.json (OpenCLI xueqiu/stock.js)
 * with rendered /S/:symbol DOM fallback.
 */
(function initXueqiuQuoteRunner(globalScope) {
  function readStockQuoteFromDom(args = {}) {
    const nameEl = document.querySelector('.stock-name, h1');
    const priceEl = document.querySelector('.stock-current, [class*="stock-current"]');
    const name = nameEl ? String(nameEl.textContent || '').trim() : '';
    const price = priceEl ? String(priceEl.textContent || '').trim() : '';
    const m = typeof location !== 'undefined' ? String(location.pathname || '').match(/\/S\/([^/?#]+)/i) : null;
    const symbol = String(args.symbol || (m ? m[1] : '')).toUpperCase();

    if (!name && !price) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'stable',
        error: { code: 'EMPTY_RESULT', message: 'Stock name and current price not rendered in DOM' },
      };
    }

    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      match_level: 'stable',
      data: { symbol, name, price },
    };
  }

  async function readStockQuote(args = {}) {
    const m = typeof location !== 'undefined' ? String(location.pathname || '').match(/\/S\/([^/?#]+)/i) : null;
    const symbol = String(args.symbol || (m ? m[1] : '')).trim().toUpperCase();
    if (symbol && typeof globalScope.fetch === 'function') {
      try {
        const res = await globalScope.fetch(
          `https://stock.xueqiu.com/v5/stock/batch/quote.json?symbol=${encodeURIComponent(symbol)}`,
          { credentials: 'include' }
        );
        if (res && res.ok) {
          const json = await res.json();
          const item = json && json.data && Array.isArray(json.data.items) ? json.data.items[0] : null;
          const q = item && item.quote ? item.quote : null;
          if (q && (q.name || q.current != null)) {
            return {
              ok: true,
              strategy_used: 'page_fetch',
              fell_back_from: [],
              match_level: 'exact',
              data: {
                symbol: String(q.symbol || symbol),
                name: String(q.name || ''),
                price: q.current != null ? String(q.current) : '',
                change_percent: q.percent != null ? `${Number(q.percent).toFixed(2)}%` : null,
                market_status: (item.market && item.market.status) || null,
              },
            };
          }
        }
      } catch {}
    }

    const domRes = readStockQuoteFromDom({ symbol });
    domRes.fell_back_from = ['page_fetch'];
    return domRes;
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['xueqiu.com/read_stock_quote'] = {
    readStockQuote,
    readStockQuoteFromDom,
  };
})(typeof window !== 'undefined' ? window : globalThis);
