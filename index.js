// index.html 内联脚本抽取（r30 CSP 收紧：script-src 'self' 不容内联面）。
// 内容为原 IIFE 逐字搬移（仅去块内缩进），IIFE 保留——外链脚本顶层即全局作用域，
// 闭包防泄漏照旧；defer 引用保证 DOM 就绪后才执行（与原 end-of-body 内联同时序）
(() => {
    const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g,
        c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

    async function loadTrips() {
        const list = document.getElementById('trip-list');
        const emptyTip = document.getElementById('empty-tip');
        try {
            const response = await fetch('trips-config.json', { cache: 'no-store' });
            if (!response.ok) throw new Error('trips-config.json 加载失败');
            const config = await response.json();
            const trips = (config.trips || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));

            document.getElementById('stat-trips').textContent = trips.length;
            document.getElementById('stat-places').textContent =
                new Set(trips.map(t => (t.location || '').split('·')[0].trim()).filter(Boolean)).size;

            if (!trips.length) { emptyTip.hidden = false; return; }

            list.innerHTML = trips.map(trip => {
                const cover = trip.cover
                    ? `<div class="trip-cover"><img src="${escapeHtml(trip.cover)}" alt="${escapeHtml(trip.title)}" loading="lazy"><span class="stamp">${escapeHtml(trip.location || '')}</span></div>`
                    : '';
                const spots = (trip.spots || []).map(s => `<span>${escapeHtml(s)}</span>`).join('');
                return `<article class="trip-card">
                    ${cover}
                    <div class="trip-body">
                        <h2><a href="${escapeHtml(trip.link || '#')}">${escapeHtml(trip.title)}</a></h2>
                        <div class="trip-meta">
                            <i class="fas fa-location-dot" aria-hidden="true"></i>${escapeHtml(trip.location || '未知')}
                            &nbsp;·&nbsp;
                            <i class="fas fa-calendar-days" aria-hidden="true"></i>${escapeHtml(trip.date || '')}
                        </div>
                        <p class="trip-excerpt">${escapeHtml(trip.excerpt || '')}</p>
                        <div class="spot-tags">${spots}</div>
                        <a class="read-more" href="${escapeHtml(trip.link || '#')}">展开手帖 <i class="fas fa-arrow-right" aria-hidden="true"></i></a>
                    </div>
                </article>`;
            }).join('');
        } catch (err) {
            console.error(err);
            emptyTip.hidden = false;
            emptyTip.textContent = '手帖列表加载失败：' + err.message;
        }
    }
    loadTrips();
})();
