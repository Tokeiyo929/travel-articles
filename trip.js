(() => {
    const loading = document.getElementById('loading');
    const error = document.getElementById('error-container');
    const content = document.getElementById('markdown-content');
    const retry = document.getElementById('retry-load');

    function renderArticle(markdown) {
        const body = markdown.replace(/^\uFEFF?---\s*\n[\s\S]*?\n---\s*(?:\n|$)/, '');
        if (!body.trim()) throw new Error('手帖正文为空');
        const fragment = DOMPurify.sanitize(marked.parse(body, { breaks: true, gfm: true }), {
            RETURN_DOM_FRAGMENT: true,
            USE_PROFILES: { html: true },
            ADD_ATTR: ['playsinline']
        });

        // 页面标题占用 h1，正文标题向下移一级。
        for (const heading of fragment.querySelectorAll('h1,h2,h3,h4,h5')) {
            const next = document.createElement('h' + (Number(heading.tagName[1]) + 1));
            if (heading.id) next.id = heading.id;
            next.append(...heading.childNodes);
            heading.replaceWith(next);
        }
        for (const video of fragment.querySelectorAll('video')) {
            video.preload = 'none';
            video.addEventListener('play', () => {
                for (const other of content.querySelectorAll('video')) {
                    if (other !== video) other.pause();
                }
            });
        }
        for (const img of fragment.querySelectorAll('img')) {
            img.loading = 'lazy';
            img.decoding = 'async';
            if (img.closest('a,button')) continue;
            const parent = img.parentElement;
            if (parent?.matches('p') && parent.childElementCount === 1 && !parent.textContent.trim()) {
                const figure = document.createElement('figure');
                parent.replaceWith(figure);
                figure.append(img);
                if (img.alt) {
                    const caption = document.createElement('figcaption');
                    caption.textContent = img.alt;
                    figure.append(caption);
                }
            }
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.alt = img.alt;
            button.className = 'photo';
            button.setAttribute('aria-haspopup', 'dialog');
            button.setAttribute('aria-label', '放大查看' + (img.alt || '照片'));
            img.replaceWith(button);
            button.append(img);
            img.addEventListener('error', () => {
                button.classList.add('failed');
                button.setAttribute('aria-label', '图片加载失败，点击重试');
                img.alt = '图片加载失败，点击重试';
            });
        }
        return fragment;
    }

    async function load() {
        error.hidden = content.hidden = true;
        loading.hidden = false;
        try {
            if (!window.marked || !window.DOMPurify) throw new Error('阅读组件加载失败');
            const file = document.body.dataset.markdown;
            if (!file) throw new Error('未配置手帖文件');
            const response = await fetch(file, { cache: 'no-cache' });
            if (!response.ok) throw new Error('手帖加载失败（HTTP ' + response.status + '）');
            content.replaceChildren(renderArticle(await response.text()));
            content.hidden = false;
        } catch (err) {
            document.getElementById('error-message').textContent = err.message;
            error.hidden = false;
        } finally {
            loading.hidden = true;
        }
    }

    retry.addEventListener('click', () => {
        if (!window.marked || !window.DOMPurify) location.reload();
        else load();
    });
    load();
})();
