// ==UserScript==
// @name         KRB3 Dockflow Workcell Dashboard
// @namespace    http://tampermonkey.net/
// @version      6.0
// @description  Floating button that opens a dashboard with Rate / Trailer Sort Keys / Virtual Container Count per workcell, a red "!" flag for any missort, an expandable row showing the last 50 scanned containers, and auto-refresh every minute.
// @author       Richie Utterback
// @match        https://prod-na.dockflow.robotics.a2z.com/KRB3/wc*
// @updateURL    https://raw.githubusercontent.com/<your-github-username>/<your-repo>/main/krb3_workcell_dashboard.user.js
// @downloadURL  https://raw.githubusercontent.com/<your-github-username>/<your-repo>/main/krb3_workcell_dashboard.user.js
// @grant        none
// ==/UserScript==

// Changelog:
// v5.1 - fixed label/value scraping to tolerate info-icon elements between label and value
// v5.2 - cache-busts each DD page load so refreshed values don't go stale
// v6.0 - Amazon-themed visual style (Squid-ink header, Amazon orange accents)

(function () {
    'use strict';

    const BASE_URL = 'https://prod-na.dockflow.robotics.a2z.com/KRB3/wc';
    const CELL_TYPE = 'ASAD';
    const MAX_RECENT = 50;
    const REFRESH_MS = 60 * 1000; // 1 minute
    // DD204 - DD214 inclusive, derived from the Workcells table pattern.
    const DD_IDS = [];
    for (let n = 204; n <= 214; n++) DD_IDS.push('DD' + n);

    const STYLE = `
        #dfd-float-btn {
            position: fixed;
            bottom: 24px;
            left: 24px;
            z-index: 999999;
            background: #FF9900;
            color: #0F1111;
            border: none;
            border-radius: 50px;
            padding: 14px 22px;
            font-size: 14px;
            font-weight: 700;
            font-family: "Amazon Ember", Arial, Helvetica, sans-serif;
            box-shadow: 0 2px 10px rgba(0,0,0,0.35);
            cursor: pointer;
            letter-spacing: 0.2px;
        }
        #dfd-float-btn:hover { background: #e88a00; }
        #dfd-float-btn:disabled { opacity: 0.6; cursor: wait; }

        #dfd-overlay {
            position: fixed;
            top: 0; left: 0; right: 0; bottom: 0;
            background: rgba(15, 17, 17, 0.65);
            z-index: 1000000;
            display: flex;
            align-items: center;
            justify-content: center;
        }
        #dfd-modal {
            background: #fff;
            border-radius: 8px;
            width: 95%;
            max-width: 1150px;
            max-height: 90vh;
            overflow: hidden;
            padding: 0;
            font-family: "Amazon Ember", Arial, Helvetica, sans-serif;
            box-shadow: 0 8px 30px rgba(0,0,0,0.45);
            display: flex;
            flex-direction: column;
        }
        #dfd-modal-header {
            background: linear-gradient(90deg, #0F1111 0%, #131A22 100%);
            color: #fff;
            padding: 16px 24px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 3px solid #FF9900;
            flex-shrink: 0;
        }
        #dfd-modal-header h2 {
            margin: 0;
            font-size: 19px;
            font-weight: 700;
            color: #fff;
            display: flex;
            align-items: center;
            gap: 8px;
        }
        #dfd-modal-header h2 .dfd-smile {
            color: #FF9900;
            font-weight: 900;
        }
        #dfd-close-btn {
            background: none;
            border: none;
            font-size: 22px;
            cursor: pointer;
            color: #ccc;
            line-height: 1;
        }
        #dfd-close-btn:hover { color: #FF9900; }
        #dfd-modal-body-scroll {
            padding: 20px 24px 24px;
            overflow-y: auto;
        }
        #dfd-search {
            width: 100%;
            box-sizing: border-box;
            padding: 9px 12px;
            margin-bottom: 14px;
            border: 1px solid #D5D9D9;
            border-radius: 4px;
            font-size: 14px;
            font-family: inherit;
        }
        #dfd-search:focus {
            outline: none;
            border-color: #FF9900;
            box-shadow: 0 0 0 3px rgba(255,153,0,0.25);
        }
        #dfd-summary {
            margin-bottom: 4px;
            font-size: 13px;
            color: #565959;
        }
        #dfd-summary strong { color: #0F1111; }
        #dfd-last-updated {
            margin-bottom: 14px;
            font-size: 11.5px;
            color: #888c8c;
        }
        table.dfd-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 13px;
        }
        table.dfd-table th, table.dfd-table td {
            text-align: left;
            padding: 10px 12px;
            border-bottom: 1px solid #eaeded;
            white-space: nowrap;
        }
        table.dfd-table th {
            background: #131A22;
            color: #fff;
            position: sticky;
            top: 0;
            font-weight: 600;
            font-size: 12px;
            text-transform: uppercase;
            letter-spacing: 0.4px;
        }
        table.dfd-table th:first-child { border-radius: 4px 0 0 0; }
        table.dfd-table th:last-child { border-radius: 0 4px 0 0; }
        table.dfd-table tbody tr.dfd-main-row:hover { background: #FFF8EC; }
        .dfd-dd-link { color: #007185; text-decoration: none; font-weight: 700; }
        .dfd-dd-link:hover { color: #C7511F; text-decoration: underline; }
        .dfd-expand-btn {
            background: none;
            border: none;
            cursor: pointer;
            font-size: 13px;
            color: #565959;
            padding: 2px 6px;
            margin-right: 4px;
        }
        .dfd-expand-btn:hover { color: #FF9900; }
        .dfd-flag {
            color: #C40000;
            font-weight: 800;
            margin-left: 6px;
            font-size: 13px;
        }
        .dfd-detail-row { display: none; }
        .dfd-detail-row.dfd-open { display: table-row; }
        .dfd-detail-cell {
            padding: 10px 12px 16px 36px !important;
            background: #F7F8F8;
        }
        table.dfd-sub-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 12.5px;
            max-height: 260px;
            display: block;
            overflow-y: auto;
        }
        table.dfd-sub-table thead, table.dfd-sub-table tbody { display: table; width: 100%; table-layout: fixed; }
        table.dfd-sub-table th, table.dfd-sub-table td {
            text-align: left;
            padding: 6px 10px;
            border-bottom: 1px solid #eaeded;
        }
        table.dfd-sub-table th {
            background: #E3E6E6;
            color: #0F1111;
            text-transform: none;
            font-size: 12px;
        }
        .dfd-row-missort-sub { background: #FDF1F1; }
        .dfd-status-error { color: #C40000; font-weight: 700; }
        .dfd-status-healthy { color: #007600; }
        .dfd-no-missorts {
            text-align: center;
            color: #007600;
            font-weight: 700;
            padding: 24px 0;
            background: #F0FAF0;
            border-radius: 6px;
            margin-top: 10px;
        }
        .dfd-loading {
            font-size: 13px;
            color: #767676;
            padding: 20px 0;
        }
        .dfd-fail {
            color: #C40000;
            font-size: 12px;
            font-style: italic;
        }
        .dfd-refreshing {
            color: #C7511F;
        }
    `;

    function injectStyle() {
        const style = document.createElement('style');
        style.textContent = STYLE;
        document.head.appendChild(style);
    }

    // ---------- Scraping helpers ----------

    function textOf(el) {
        return el ? el.textContent.trim() : '';
    }

    // Find a field's value given its label, tolerant of an info-icon element sitting
    // between the label and its value (e.g. "Rate <i-icon>" then "12" on the next line).
    // Strategy: find the element whose text looks like just the label (± icon), then walk
    // up to the field's container block and read the ordered list of leaf text chunks in
    // that block, taking the first chunk AFTER the label that isn't the label itself.
    function findLabeledValue(doc, label) {
        const candidates = Array.from(doc.querySelectorAll('*'));
        for (const node of candidates) {
            const ownText = Array.from(node.childNodes)
                .filter((n) => n.nodeType === Node.TEXT_NODE)
                .map((n) => n.textContent.trim())
                .join(' ')
                .trim();

            const fullText = node.textContent.trim();
            const looksLikeLabel = ownText === label || fullText === label;
            if (!looksLikeLabel) continue;

            let container = node;
            for (let depth = 0; depth < 4 && container; depth++) {
                const block = container.parentElement;
                if (!block) break;

                const walker = doc.createTreeWalker(block, NodeFilter.SHOW_ELEMENT, null);
                const textChunks = [];
                let n;
                while ((n = walker.nextNode())) {
                    if (n.children.length === 0) {
                        const t = textOf(n);
                        if (t) textChunks.push(t);
                    }
                }

                const labelIdx = textChunks.findIndex((t) => t === label || t.startsWith(label));
                if (labelIdx !== -1) {
                    for (let j = labelIdx + 1; j < textChunks.length; j++) {
                        const candidate = textChunks[j];
                        if (candidate && candidate !== label && !label.startsWith(candidate)) {
                            return candidate;
                        }
                    }
                }
                container = block;
            }
        }
        return '';
    }

    function scrapeDDSummary(doc) {
        return {
            rate: findLabeledValue(doc, 'Rate') || '—',
            trailerSortKeys: findLabeledValue(doc, 'Trailer Sort Keys') || '—',
            virtualCount: findLabeledValue(doc, 'Virtual container count') || '—',
        };
    }

    function scrapeWorkAreasPage(doc) {
        const rows = [];
        const trs = doc.querySelectorAll('table tr, [role="row"]');
        trs.forEach((row) => {
            const cells = row.querySelectorAll('td, [role="cell"]');
            if (cells.length < 4) return;
            const name = textOf(cells[0]);
            const status = textOf(cells[1]);
            const reason = textOf(cells[2]);
            const timestamp = textOf(cells[3]);
            if (!name || !/^cs/i.test(name)) return;
            rows.push({ name, status, reason, timestamp });
        });
        const seen = new Set();
        return rows.filter((r) => {
            const key = r.name + '|' + r.timestamp;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }

    function clickNextPage(doc) {
        const candidates = Array.from(doc.querySelectorAll('button, [role="button"], svg, a'));
        for (const el of candidates) {
            const aria = (el.getAttribute('aria-label') || '').toLowerCase();
            if (aria.includes('next')) {
                el.click();
                return el;
            }
        }
        return null;
    }

    function sleep(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    function loadInHiddenIframe(url, waitMs = 2500) {
        return new Promise((resolve, reject) => {
            const iframe = document.createElement('iframe');
            iframe.style.position = 'fixed';
            iframe.style.width = '1400px';
            iframe.style.height = '1000px';
            iframe.style.left = '-99999px';
            iframe.style.top = '0';
            iframe.src = url;

            let settled = false;
            const timeoutId = setTimeout(() => {
                if (settled) return;
                settled = true;
                try {
                    resolve({ doc: iframe.contentDocument, iframe });
                } catch (e) {
                    reject(e);
                }
            }, waitMs);

            iframe.addEventListener('error', () => {
                if (settled) return;
                settled = true;
                clearTimeout(timeoutId);
                reject(new Error('iframe failed to load ' + url));
            });

            document.body.appendChild(iframe);
        });
    }

    function parseTimestamp(ts) {
        const t = Date.parse(ts);
        return isNaN(t) ? 0 : t;
    }

    async function fetchDDData(ddId) {
        const url = `${BASE_URL}/${ddId}/${CELL_TYPE}`;
        // Cache-bust so every refresh forces a real reload instead of the browser/app
        // serving a stale cached response for this exact URL (seen with Virtual Container Count).
        const bustedUrl = `${url}${url.includes('?') ? '&' : '?'}_dfd_ts=${Date.now()}`;
        let iframe;
        try {
            const loaded = await loadInHiddenIframe(bustedUrl);
            iframe = loaded.iframe;
            const doc = loaded.doc;

            await sleep(800);

            const summary = scrapeDDSummary(doc);

            let allRows = [];
            let guard = 0;
            while (guard < 25 && allRows.length < MAX_RECENT) {
                guard++;
                const pageRows = scrapeWorkAreasPage(doc);
                const newRows = pageRows.filter(
                    (r) => !allRows.some((existing) => existing.name === r.name && existing.timestamp === r.timestamp)
                );
                allRows = allRows.concat(newRows);

                if (newRows.length === 0) break;

                const nextBtn = clickNextPage(doc);
                if (!nextBtn) break;
                await sleep(900);
            }

            allRows.sort((a, b) => parseTimestamp(b.timestamp) - parseTimestamp(a.timestamp));
            const recent50 = allRows.slice(0, MAX_RECENT);
            const missortsInRecent = recent50.filter((r) => /missort/i.test(r.reason));

            return {
                id: ddId,
                url,
                ok: true,
                rate: summary.rate,
                trailerSortKeys: summary.trailerSortKeys,
                virtualCount: summary.virtualCount,
                recent: recent50,
                hasMissort: missortsInRecent.length > 0,
                missortCount: missortsInRecent.length,
            };
        } catch (err) {
            return { id: ddId, url, ok: false, error: String(err && err.message ? err.message : err) };
        } finally {
            if (iframe && iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }
    }

    async function fetchAllDDs(onProgress) {
        const results = [];
        for (const ddId of DD_IDS) {
            const data = await fetchDDData(ddId);
            results.push(data);
            if (onProgress) onProgress(ddId, results.length, DD_IDS.length);
        }
        return results;
    }

    // ---------- Rendering ----------

    function buildModalShell() {
        const overlay = document.createElement('div');
        overlay.id = 'dfd-overlay';

        const modal = document.createElement('div');
        modal.id = 'dfd-modal';
        modal.innerHTML = `
            <div id="dfd-modal-header">
                <h2><span class="dfd-smile">KRB3</span> Workcell Dashboard</h2>
                <button id="dfd-close-btn" title="Close">&times;</button>
            </div>
            <div id="dfd-modal-body-scroll">
                <div id="dfd-summary">Loading all workcells...</div>
                <div id="dfd-last-updated"></div>
                <input id="dfd-search" type="text" placeholder="Filter by workcell, sort keys, container..." />
                <div id="dfd-body"><div class="dfd-loading">Fetching DD204–DD214 in the background, this can take a bit...</div></div>
            </div>
        `;
        overlay.appendChild(modal);
        document.body.appendChild(overlay);

        let refreshTimer = null;

        function stopRefreshing() {
            if (refreshTimer) {
                clearInterval(refreshTimer);
                refreshTimer = null;
            }
        }

        modal.querySelector('#dfd-close-btn').addEventListener('click', () => {
            stopRefreshing();
            overlay.remove();
        });
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) {
                stopRefreshing();
                overlay.remove();
            }
        });
        document.addEventListener('keydown', function escHandler(e) {
            if (e.key === 'Escape') {
                stopRefreshing();
                overlay.remove();
                document.removeEventListener('keydown', escHandler);
            }
        });

        return { overlay, modal, setRefreshTimer: (fn) => { refreshTimer = setInterval(fn, REFRESH_MS); }, stopRefreshing };
    }

    function renderSubTable(dd) {
        if (dd.recent.length === 0) {
            return '<div style="padding:8px 0; color:#777;">No scan history found</div>';
        }
        const rows = dd.recent
            .map((r) => {
                const isMissort = /missort/i.test(r.reason);
                return `
                    <tr class="${isMissort ? 'dfd-row-missort-sub' : ''}">
                        <td>${r.name}</td>
                        <td class="${isMissort ? 'dfd-status-error' : 'dfd-status-healthy'}">${r.status}</td>
                        <td>${r.reason}</td>
                        <td>${r.timestamp}</td>
                    </tr>
                `;
            })
            .join('');
        return `
            <table class="dfd-sub-table">
                <thead><tr><th>Container</th><th>Status</th><th>Reason</th><th>Timestamp</th></tr></thead>
                <tbody>${rows}</tbody>
            </table>
        `;
    }

    function renderMainRow(dd, idx) {
        if (!dd.ok) {
            return `
                <tr class="dfd-main-row" data-dd-id="${dd.id}">
                    <td><a class="dfd-dd-link" href="${dd.url}" target="_blank" rel="noopener">${dd.id}</a></td>
                    <td colspan="3" class="dfd-fail">Failed to load: ${dd.error}</td>
                </tr>
            `;
        }

        const flag = dd.hasMissort ? `<span class="dfd-flag" title="${dd.missortCount} missort(s) in last 50 scans">&#9888;</span>` : '';

        return `
            <tr class="dfd-main-row" data-dd-id="${dd.id}">
                <td>
                    <button class="dfd-expand-btn" data-target="dfd-detail-${idx}">&#9656;</button>
                    <a class="dfd-dd-link" href="${dd.url}" target="_blank" rel="noopener">${dd.id}</a>${flag}
                </td>
                <td>${dd.rate}</td>
                <td>${dd.trailerSortKeys}</td>
                <td>${dd.virtualCount}</td>
            </tr>
            <tr class="dfd-detail-row" id="dfd-detail-${idx}" data-dd-id="${dd.id}">
                <td colspan="4" class="dfd-detail-cell">${renderSubTable(dd)}</td>
            </tr>
        `;
    }

    // Remember which DD rows were expanded so a refresh doesn't collapse them.
    function getOpenDDIds(body) {
        const open = new Set();
        body.querySelectorAll('.dfd-detail-row.dfd-open').forEach((row) => {
            open.add(row.getAttribute('data-dd-id'));
        });
        return open;
    }

    function renderAllResults(modal, results, openIds) {
        const failed = results.filter((d) => !d.ok);
        const ok = results.filter((d) => d.ok);
        const flaggedCount = ok.filter((d) => d.hasMissort).length;

        modal.querySelector('#dfd-summary').textContent =
            `${ok.length}/${results.length} workcells loaded` +
            (failed.length ? ` (${failed.length} failed: ${failed.map((f) => f.id).join(', ')})` : '') +
            ` • ${flaggedCount} workcell(s) flagged with a missort in the last 50 scans`;

        modal.querySelector('#dfd-last-updated').textContent =
            `Last updated ${new Date().toLocaleTimeString()} • auto-refreshes every minute`;

        const rowsHtml = results.map((dd, idx) => renderMainRow(dd, idx)).join('');

        const body = modal.querySelector('#dfd-body');
        body.innerHTML = `
            <table class="dfd-table" id="dfd-main-table">
                <thead>
                    <tr>
                        <th>Workcell</th>
                        <th>Rate</th>
                        <th>Trailer Sort Keys</th>
                        <th>Virtual Container Count</th>
                    </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
            </table>
            ${flaggedCount === 0 && failed.length === 0 ? '<div class="dfd-no-missorts">✓ No missorts in the last 50 scans on any workcell</div>' : ''}
        `;

        // Re-open rows that were expanded before this refresh.
        if (openIds && openIds.size) {
            results.forEach((dd, idx) => {
                if (!openIds.has(dd.id)) return;
                const detailRow = body.querySelector('#dfd-detail-' + idx);
                const btn = body.querySelector(`.dfd-expand-btn[data-target="dfd-detail-${idx}"]`);
                if (detailRow) detailRow.classList.add('dfd-open');
                if (btn) btn.innerHTML = '&#9662;';
            });
        }

        body.querySelectorAll('.dfd-expand-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const targetId = btn.getAttribute('data-target');
                const detailRow = body.querySelector('#' + targetId);
                if (!detailRow) return;
                const isOpen = detailRow.classList.toggle('dfd-open');
                btn.innerHTML = isOpen ? '&#9662;' : '&#9656;';
            });
        });

        const searchInput = modal.querySelector('#dfd-search');
        if (searchInput.value) {
            applySearchFilter(body, searchInput.value);
        }
    }

    function applySearchFilter(body, q) {
        const query = q.toLowerCase();
        body.querySelectorAll('.dfd-main-row').forEach((row) => {
            const ddId = row.getAttribute('data-dd-id');
            const detailRow = body.querySelector(`.dfd-detail-row[data-dd-id="${ddId}"]`);
            const match = row.textContent.toLowerCase().includes(query) || (detailRow && detailRow.textContent.toLowerCase().includes(query));
            row.style.display = match ? '' : 'none';
            if (detailRow && !match) detailRow.style.display = 'none';
            else if (detailRow) detailRow.style.display = detailRow.classList.contains('dfd-open') ? 'table-row' : 'none';
        });
    }

    async function loadAndRender(modal, isRefresh) {
        const body = modal.querySelector('#dfd-body');
        const openIds = isRefresh ? getOpenDDIds(body) : new Set();

        if (isRefresh) {
            modal.querySelector('#dfd-last-updated').textContent = 'Refreshing...';
            modal.querySelector('#dfd-last-updated').classList.add('dfd-refreshing');
        }

        const results = await fetchAllDDs((ddId, done, total) => {
            if (isRefresh) return; // don't spam progress text on background refreshes
            const summaryEl = modal.querySelector('#dfd-summary');
            if (summaryEl) summaryEl.textContent = `Loading ${ddId}... (${done}/${total})`;
        });

        modal.querySelector('#dfd-last-updated').classList.remove('dfd-refreshing');
        renderAllResults(modal, results, openIds);
    }

    async function openDashboard(triggerBtn) {
        const { modal, setRefreshTimer } = buildModalShell();

        triggerBtn.disabled = true;
        const originalLabel = triggerBtn.textContent;
        triggerBtn.textContent = '⏳ Loading...';

        try {
            await loadAndRender(modal, false);
            setRefreshTimer(() => {
                loadAndRender(modal, true).catch((err) => {
                    const lastUpdated = modal.querySelector('#dfd-last-updated');
                    if (lastUpdated) lastUpdated.textContent = `Refresh failed: ${String(err)}`;
                });
            });
        } catch (err) {
            const body = modal.querySelector('#dfd-body');
            if (body) body.innerHTML = `<div class="dfd-fail">Unexpected error: ${String(err)}</div>`;
        } finally {
            triggerBtn.disabled = false;
            triggerBtn.textContent = originalLabel;
        }
    }

    function addFloatingButton() {
        if (document.getElementById('dfd-float-btn')) return;
        const btn = document.createElement('button');
        btn.id = 'dfd-float-btn';
        btn.textContent = '📊 Dashboard';
        btn.addEventListener('click', () => openDashboard(btn));
        document.body.appendChild(btn);
    }

    function init() {
        injectStyle();
        addFloatingButton();
    }

    if (document.readyState === 'complete' || document.readyState === 'interactive') {
        setTimeout(init, 500);
    } else {
        document.addEventListener('DOMContentLoaded', () => setTimeout(init, 500));
    }
})();
