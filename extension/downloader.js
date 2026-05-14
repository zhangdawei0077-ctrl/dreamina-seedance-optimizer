// ==========================================
// 鍐呭鑴氭湰锛氳礋璐?UI 娉ㄥ叆涓庢嫤鎴秷鎭帴鏀?// ==========================================

// 缂撳瓨鎷︽埅鍒扮殑瑙嗛鏁版嵁 (Key: 鏂囦欢鍚?videoId/ID)
const interceptedVideos = new Map();
let latestInterceptedVideo = null;
const SUPPORTED_HOSTNAMES = new Set(['dreamina.capcut.com', 'jimeng.jianying.com']);
const isSupportedHost = SUPPORTED_HOSTNAMES.has(window.location.hostname);
const CARD_SELECTOR = '[data-testid*="asset"], [data-testid*="work"], a[href*="/ai-tool/"], li, article';

if (!isSupportedHost) {
    console.debug('[Dreamina Downloader] Skip unsupported host:', window.location.hostname);
}

window.addEventListener('message', function(event) {
    if (!isSupportedHost) {
        return;
    }

    if (event.source !== window || !event.data || event.data.source !== 'dreamina-interceptor') {
        return;
    }
    
    if (event.data.type === 'VIDEO_INTERCEPTED') {
        const normalized = normalizeInterceptedPayload(event.data.payload);
        registerInterceptedVideo(normalized);
        // 鎹曡幏鍒版暟鎹悗绔嬪嵆瑙﹀彂涓€娆℃壂鎻?        injectButtons();
    }
});

const observer = new MutationObserver((mutations) => {
    let shouldScan = false;
    for (let m of mutations) {
        if (m.addedNodes.length > 0) {
            shouldScan = true;
            break;
        }
    }
    if (shouldScan) {
        injectButtons();
    }
});

function startObserver() {
    if (!isSupportedHost) {
        return;
    }

    // 瑙傚療 documentElement 鏄渶绋冲Ε鐨勶紝瀹冨嚑涔庢案杩滀笉鏄?null
    const target = document.documentElement;
    if (!target) {
        requestAnimationFrame(startObserver);
        return;
    }
    
    try {
        observer.observe(target, { childList: true, subtree: true });
        console.log("[Dreamina Downloader] Content Script: Observer started.");
        setTimeout(injectButtons, 2000);
    } catch (e) {
        console.error("[Dreamina Downloader] Content Script: Failed to start observer:", e);
    }
}

// 鍚姩
if (isSupportedHost) {
    if (document.readyState === 'complete' || document.readyState === 'interactive') {
        startObserver();
    } else {
        window.addEventListener('DOMContentLoaded', startObserver);
    }
}

function injectButtons() {
    if (!isSupportedHost) {
        return;
    }
    // 方案1：图片卡片（优先）
    document.querySelectorAll('img').forEach(img => {
        checkAndInjectBySrc(img, img.src, img.closest('div')); 
    });
    
    // 鏂规2锛氳儗鏅浘鐩掑瓙
    document.querySelectorAll('div[style*="background-image"]').forEach(div => {
        const style = div.getAttribute('style');
        const match = style.match(/url\(['"]?(.*?)['"]?\)/);
        if (match && match[1]) {
            checkAndInjectBySrc(div, match[1], div);
        }
    });

    // 鏂规3锛氳棰戞爣绛?- 鏈€鍚庡鐞嗭紝閬垮厤鍦ㄥ垪琛ㄤ腑鐢变簬鏃犳硶绮剧‘鍖归厤鑰岃 fallback 姹℃煋
    document.querySelectorAll('video').forEach(v => {
        let src = v.src;
        if (!src || src.startsWith('blob:') || src.startsWith('data:')) {
            src = v.poster;
        }
        // 鍗充究 src 鎻愬彇涓嶅埌锛屼篃浼?null 杩涘幓锛屽洜涓哄彲浠ラ€氳繃瀹瑰櫒閲岀殑鍏跺畠绾跨储鍖归厤
        checkAndInjectBySrc(v, src || null, v.parentElement);
    });
}

function findMatchForElement(element, src, container) {
    let match = null;

    // 1. 閫氳繃鏈韩鐨?src
    if (src && !src.startsWith('data:') && !src.startsWith('blob:')) {
        match = findMatchByUrl(src);
        if (match) return match;
    }

    if (!container) return null;

    // 2. 閫氳繃瀹瑰櫒鍐呯殑鍥剧墖 src
    const imgs = container.querySelectorAll('img');
    for (let img of imgs) {
        if (img.src && !img.src.startsWith('data:') && !img.src.startsWith('blob:')) {
            match = findMatchByUrl(img.src);
            if (match) return match;
        }
    }

    // 3. 閫氳繃瀹瑰櫒鍐呯殑鑳屾櫙鍥剧墖
    const bgDivs = container.querySelectorAll('div[style*="background-image"]');
    for (let div of bgDivs) {
        const style = div.getAttribute('style');
        const m = style.match(/url\(['"]?(.*?)['"]?\)/);
        if (m && m[1]) {
            match = findMatchByUrl(m[1]);
            if (match) return match;
        }
    }

    // 4. 閫氳繃瀹瑰櫒鍐呯殑閾炬帴 (href) 涓鎵惧彲鑳藉寘鍚殑 ID
    const allLinks = [];
    if (container.tagName === 'A') allLinks.push(container);
    container.querySelectorAll('a[href]').forEach(a => allLinks.push(a));

    for (let a of allLinks) {
        const href = a.getAttribute('href');
        if (!href) continue;
        try {
            const urlObj = new URL(href, window.location.href);
            for (let [key, val] of urlObj.searchParams) {
                match = interceptedVideos.get(val);
                if (match) return match;
            }
            const parts = urlObj.pathname.split('/');
            for (let part of parts) {
                if (part && part.length > 5) {
                    match = interceptedVideos.get(part);
                    if (match) return match;
                }
            }
        } catch(e) {}
    }

    return null;
}

function checkAndInjectBySrc(element, src, fallbackContainer) {
    let container = findCardContainer(element, fallbackContainer);
    
    let matchData = findMatchForElement(element, src, container);
    
    // 婵€杩涚殑 fallback锛氬浜?video 鏍囩锛屽鏋滅簿纭尮閰嶅け璐ワ紝涓斿綋鍓嶆湁鏈€鏂版嫤鎴埌鐨勮棰戞暟鎹紝
    // 骞朵笖瑙嗛灏哄瓒冲澶э紙鎺掗櫎浜嗗皬鍗＄墖鎴栭殣钘忓厓绱狅級锛屽垯鐩存帴浣跨敤鏈€鏂扮殑鎷︽埅鏁版嵁銆?    // 鐢变簬鎴戜滑鍦ㄥ墠闈紭鍏堝鐞嗕簡 img 鍜?bg-image锛岃繖閲屽鍔犱竴姝ラ檺鍒讹細瀹藉害瑕?> 250
    if (!matchData && element.tagName === 'VIDEO' && latestInterceptedVideo) {
        const rect = element.getBoundingClientRect();
        if (rect.width > 250 || rect.height > 250) {
            matchData = latestInterceptedVideo;
            console.debug('[Dreamina Downloader] Using latest intercepted video as fallback for large player');
        }
    }

    if (matchData) {
        if (container) {
            addBtnToContainer(container, matchData.url, matchData.itemId || matchData.videoId || 'dreamina-video');
        }
    }
}

function normalizeInterceptedPayload(payload) {
    const normalized = {
        url: payload.url,
        videoId: payload.videoId || null,
        cover: payload.cover || null,
        coverUri: payload.coverUri || null,
        itemId: payload.itemId || null,
    };

    normalized.keys = Array.from(collectLookupKeys(normalized));
    return normalized;
}

function registerInterceptedVideo(data) {
    if (!data || !data.url) {
        return;
    }

    data.keys.forEach((key) => {
        interceptedVideos.set(key, data);
    });
    
    // 鏇存柊鏈€鏂版嫤鎴埌鐨勮棰戯紝鐢ㄤ簬鎾斁鍣ㄧ殑鍏滃簳鍖归厤
    latestInterceptedVideo = data;
}

function collectLookupKeys(data) {
    const keys = new Set();

    addNormalizedKey(keys, data.videoId);
    addNormalizedKey(keys, data.itemId);
    addKeysFromUrl(keys, data.cover);

    if (data.coverUri) {
        addNormalizedKey(keys, data.coverUri);
        const coverUriTail = data.coverUri.split('/').pop();
        addNormalizedKey(keys, coverUriTail);
    }

    return keys;
}

function findMatchByUrl(src) {
    for (const key of collectLookupKeys({ cover: src, coverUri: null, videoId: null, itemId: null })) {
        const match = interceptedVideos.get(key);
        if (match) {
            return match;
        }
    }

    return null;
}

function addKeysFromUrl(keys, rawUrl) {
    if (!rawUrl) {
        return;
    }

    try {
        const parsedUrl = new URL(rawUrl, window.location.href);
        const path = parsedUrl.pathname || '';
        const fileName = path.split('/').pop();
        addNormalizedKey(keys, rawUrl);
        addNormalizedKey(keys, path);
        addNormalizedKey(keys, fileName);

        if (fileName && fileName.includes('~')) {
            addNormalizedKey(keys, fileName.split('~')[0]);
        }

        const videoIdFromQuery = parsedUrl.searchParams.get('VideoID');
        addNormalizedKey(keys, videoIdFromQuery);
    } catch (e) {
        addNormalizedKey(keys, rawUrl);
    }
}

function addNormalizedKey(keys, value) {
    if (!value || typeof value !== 'string') {
        return;
    }

    const trimmed = value.trim();
    if (!trimmed) {
        return;
    }

    keys.add(trimmed);
}

function findCardContainer(element, fallbackContainer) {
    let container = element.closest(CARD_SELECTOR) || fallbackContainer || element.parentElement;
    let depth = 0;

    while (container && depth < 6) {
        const rect = container.getBoundingClientRect();
        if (rect.width >= 120 && rect.height >= 120) {
            return container;
        }
        container = container.parentElement;
        depth++;
    }

    return fallbackContainer || element.parentElement;
}

function showAuthRequiredTip(e) {
    const existing = document.querySelector('.dreamina-dl-auth-tip');
    if (existing) existing.remove();

    const tip = document.createElement('div');
    tip.className = 'dreamina-dl-auth-tip';
    tip.textContent = '请使用比特浏览器账号密码登录';
    Object.assign(tip.style, {
      position: 'fixed',
      top: '16px',
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: '999999',
      padding: '12px 24px',
      fontSize: '14px',
      fontWeight: '500',
      color: '#fff',
      background: 'rgba(0,0,0,0.82)',
      borderRadius: '8px',
      pointerEvents: 'none',
      transition: 'opacity 0.3s',
      opacity: '1'
    });
    document.body.appendChild(tip);

    setTimeout(() => {
      tip.style.opacity = '0';
      setTimeout(() => tip.remove(), 300);
    }, 3000);
  }

function sanitizeFilename(name) {
    return (name || '').replace(/[\/\\:*?"<>|]/g, '').replace(/\s+/g, ' ').trim();
}

function buildSemanticFilename(fallbackId) {
    const now = new Date();
    const ts = now.getFullYear().toString() +
        String(now.getMonth() + 1).padStart(2, '0') +
        String(now.getDate()).padStart(2, '0') + '_' +
        String(now.getHours()).padStart(2, '0') +
        String(now.getMinutes()).padStart(2, '0') +
        String(now.getSeconds()).padStart(2, '0');
    let prompt = '';
    try { prompt = window.__dreaminaStudioGetPrompt?.() || ''; } catch (e) {}
    if (prompt) {
        const clean = sanitizeFilename(prompt.slice(0, 20));
        return `Dreamina_${ts}_${clean}.mp4`;
    }
    return `Dreamina_${ts}_${fallbackId}.mp4`;
}

function addBtnToContainer(container, downloadUrl, filename="video") {
    if (container.querySelector('.dreamina-dl-btn')) return;
    if (!downloadUrl || !downloadUrl.startsWith('http')) return;

    if (getComputedStyle(container).position === 'static') {
        container.style.position = 'relative';
    }

    const btn = document.createElement('button');
    btn.className = 'dreamina-dl-btn';
    btn.type = 'button';
    btn.title = '无水印下载';
    btn.setAttribute('aria-label', '无水印下载');
    btn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M12 5V14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8.5 11.5L12 15L15.5 11.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 18.5H19" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

    btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();

        btn.classList.add('is-busy');
        try {
          const resp = await chrome.runtime.sendMessage({
              action: 'DOWNLOAD',
              url: downloadUrl,
              filename: buildSemanticFilename(filename)
          });
          if (!resp?.ok) {
            showAuthRequiredTip(e);
          }
        } catch {
          showAuthRequiredTip(e);
        } finally {
          setTimeout(() => { btn.classList.remove('is-busy'); }, 2000);
        }
    });

    container.appendChild(btn);
}
// 解决被透明遮罩层覆盖导致按钮 hover 失效
document.addEventListener('mousemove', (e) => {
    const buttons = document.querySelectorAll('.dreamina-dl-btn');
    buttons.forEach(btn => {
        const container = btn.parentElement;
        if (!container) return;
        
        const rect = container.getBoundingClientRect();
        // 澧炲姞涓€鐐瑰閿欑紦鍐?(padding)
        const isHovered = (
            e.clientX >= rect.left - 10 && e.clientX <= rect.right + 10 &&
            e.clientY >= rect.top - 10 && e.clientY <= rect.bottom + 10
        );
        
        if (isHovered) {
            btn.classList.add('is-visible');
        } else {
            btn.classList.remove('is-visible');
        }
    });
});

