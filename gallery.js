(() => {
    const content = document.getElementById('markdown-content');
    const box = document.createElement('dialog');
    box.className = 'lightbox';
    box.setAttribute('aria-label', '查看照片');
    box.innerHTML = `
        <button class="close" aria-label="关闭" autofocus>×</button>
        <img alt="">
        <div class="controls">
            <button class="prev" aria-label="上一张">←</button>
            <output aria-live="polite"></output>
            <button class="next" aria-label="下一张">→</button>
        </div>`;
    document.body.append(box);
    const image = box.querySelector('img');
    const caption = box.querySelector('output');
    let photos, index;

    function show(i) {
        index = (i + photos.length) % photos.length;
        const photo = photos[index];
        image.alt = photo.alt;
        image.src = photo.currentSrc || photo.src;
        caption.textContent = (index + 1) + ' / ' + photos.length + '　' + photo.alt;
    }

    content.addEventListener('click', event => {
        const button = event.target.closest('button.photo');
        if (!button) return;
        const img = button.querySelector('img');
        if (button.classList.contains('failed')) {
            button.classList.remove('failed');
            img.alt = button.dataset.alt;
            button.setAttribute('aria-label', '放大查看' + (img.alt || '照片'));
            img.src = img.src;
            return;
        }
        photos = [...content.querySelectorAll('button.photo:not(.failed) img')];
        for (const arrow of box.querySelectorAll('.controls button')) arrow.hidden = photos.length < 2;
        show(photos.indexOf(img));
        box.showModal();
    });
    box.querySelector('.prev').onclick = () => show(index - 1);
    box.querySelector('.next').onclick = () => show(index + 1);
    box.addEventListener('click', event => {
        if (!event.target.closest('.controls')) box.close();
    });
    box.addEventListener('keydown', event => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            show(index + (event.key === 'ArrowLeft' ? -1 : 1));
        }
    });
    // 单指横滑翻页。双指缩放与纵向手势交给浏览器。
    let start;
    box.addEventListener('touchstart', event => {
        start = event.touches.length === 1 ? event.touches[0] : null;
    }, { passive: true });
    box.addEventListener('touchcancel', () => { start = null; });
    box.addEventListener('touchend', event => {
        if (!start || event.touches.length || window.visualViewport?.scale > 1) return;
        const dx = event.changedTouches[0].clientX - start.clientX;
        const dy = event.changedTouches[0].clientY - start.clientY;
        start = null;
        if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        if (event.cancelable) event.preventDefault();
        show(index + (dx < 0 ? 1 : -1));
    });
    box.addEventListener('close', () => {
        if (!box.open) image.removeAttribute('src');
    });
    image.addEventListener('error', () => {
        if (box.open) caption.textContent = '图片加载失败，可切换照片或关闭后重试';
    });
})();
