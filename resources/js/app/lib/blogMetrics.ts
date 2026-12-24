// Per article and tab. No shared visitor identifier, query strings or third-party events.
const storeKey = 'sugutachi.blog-visits.v1';
const lifetime = 30 * 60 * 1000;
type Visit = { visit: string; source: string; until: number };
type Visits = { articles: Record<string, Visit>; last?: string };

function read(): Visits {
    const data: Visits = JSON.parse(sessionStorage.getItem(storeKey) ?? '{"articles":{}}');
    for (const [key, value] of Object.entries(data.articles)) {
        if (!(value.until > Date.now())) delete data.articles[key];
    }
    if (data.last && !data.articles[data.last]) delete data.last;
    return data;
}

export function clearBlogVisits() {
    try {
        sessionStorage.removeItem(storeKey);
    } catch {
        // Storage is optional.
    }
}

export function blogReferral(): string | undefined {
    try {
        const { articles, last } = read();
        const visit = last && articles[last]?.visit;
        if (visit && /^[a-f0-9-]{36}$/.test(visit)) return visit;
    } catch {
        // Never interrupt a registration or booking.
    }
}

function source(internal: boolean) {
    if (internal) return 'internal';
    if (!document.referrer) return 'direct';
    const referrer = new URL(document.referrer);
    if (referrer.origin === location.origin) return 'internal';
    return /(^|\.)(google\.(com|co\.jp|[a-z]{2,3}|co\.[a-z]{2})|bing\.com|yahoo\.(co\.jp|com)|duckduckgo\.com|baidu\.com|yandex\.(ru|com))$/.test(referrer.hostname)
        ? 'search'
        : 'external';
}

export function blogDestination(link: HTMLAnchorElement) {
    if (!link.href || link.origin !== location.origin) return;
    const url = new URL(link.href);
    if (link.hasAttribute('download')) return;
    const path = url.pathname.replace(/\/$/, '');
    if (path === '/register') {
        const next = url.searchParams.get('return_to') ?? '';
        const castGuide = next.startsWith('/first-time?') && new URL(next, location.origin).searchParams.get('role') === 'therapist';
        return /^\/therapist(?:[/?#]|$)/.test(next) || castGuide ? 'register_therapist' : 'register_user';
    }
    if (path === '/role-select') return 'modes';
    if (path === '/therapists') return 'directory';
    if (/^\/gay-massage(\/[a-z-]+)?$/.test(path)) return 'area';
    if (path === '/first-time') return 'guide';
}

function send(path: string, params: object) {
    // Keep the JSON as a string. Blob beacons can arrive without a body in WebKit.
    void fetch(path, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        keepalive: true,
        credentials: 'same-origin',
    }).catch(() => {});
}

export function recordBlogVisit(post: string, internal: boolean, link?: HTMLAnchorElement) {
    try {
        const target = link && blogDestination(link);
        if (link && !target) return;
        const data = read();
        let current = data.articles[post];
        // An expired tab must not start another visit solely because a link was clicked.
        if (link && !current) {
            delete data.last;
            sessionStorage.setItem(storeKey, JSON.stringify(data));
            return;
        }
        const path = '/api/blog-posts/' + encodeURIComponent(post);
        if (!current) {
            current = { visit: crypto.randomUUID(), source: source(internal), until: Date.now() + lifetime };
            data.articles[post] = current;
            sessionStorage.setItem(storeKey, JSON.stringify(data));
            send(path + '/views', { visit: current.visit, source: current.source });
        }
        if (!link) return;
        const first = Array.from(link.closest('.blog-reader')?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? []).find(blogDestination);
        if (!link.target || link.target === '_self') {
            data.last = post;
            sessionStorage.setItem(storeKey, JSON.stringify(data));
        }
        send(path + '/clicks', {
            visit: current.visit,
            source: current.source,
            destination: target,
            placement: first === link ? 'first' : 'later',
        });
    } catch {
        // Storage restrictions and telemetry failures must not change link navigation.
    }
}
