import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { BlogCard } from '../components/blog/BlogCard';
import { BookingIcon } from '../components/booking/BookingIcon';
import { ListLoadError } from '../components/discovery/DashboardListLayout';
import { FormSelect } from '../components/FormSelect';
import { useSeoMeta } from '../hooks/useSeoMeta';
import { useBlogPosition } from '../hooks/useBlogPosition';
import { fetchBlogPosts, type BlogPostListResponse } from '../lib/blogs';

const seo = {
    title: 'すぐタチブログ',
    description:
        'すぐタチの使い方、安全に利用するためのポイント、男性向けリラクゼーションの予約前に確認したい情報をまとめています。',
    canonicalUrl: window.location.origin + '/blog',
    ogImageUrl: window.location.origin + '/images/ogp/default.jpg',
    jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'Blog',
        name: 'すぐタチブログ',
        url: window.location.origin + '/blog',
    },
};

function filterOptions(items: { slug: string; name: string }[] = [], current: string) {
    const entries = items.map(({ slug, name }) => [slug, name]);
    if (current && !items.some((item) => item.slug === current))
        entries.push([current, items.length ? '該当なし' : '未取得']);
    return Object.fromEntries([['', 'すべて'], ...entries]);
}

const pageButton =
    'flex min-h-11 items-center gap-1 rounded-xl border border-slate-300 bg-white px-4 font-bold disabled:opacity-40';

export function BlogIndexPage() {
    useSeoMeta(seo);
    const [params, setParams] = useSearchParams();
    const { key, search } = useLocation();
    const navigation = useNavigationType();
    const query = (params.get('q') ?? '').trim().slice(0, 120);
    const category = (params.get('category') ?? '').slice(0, 120);
    const tag = (params.get('tag') ?? '').slice(0, 120);
    const requested = Number(params.get('page'));
    const page = Number.isSafeInteger(requested) && requested > 0 ? requested : 1;
    const [draft, setDraft] = useState(query);
    const [result, setResult] = useState<BlogPostListResponse>();
    const [completed, setCompleted] = useState<{ key: string; attempt: number; failed: boolean }>();

    const [attempt, retry] = useState(0);
    const results = useRef<HTMLDivElement>(null);
    const keyword = useRef<HTMLInputElement>(null);
    const paging = useRef(false);
    const loading = completed?.key !== key || completed.attempt !== attempt;
    const failed = !loading && completed.failed;
    const filtered = !!(query || category || tag);
    const meta = result?.meta;
    const last = meta?.last_page ?? 1;
    const content = useBlogPosition(!loading && !failed);
    const categoryOptions = filterOptions(meta?.categories, category);
    const tagOptions = filterOptions(meta?.tags, tag);
    const filters = [
        { field: 'q', label: 'キーワード', text: query },
        { field: 'category', label: 'カテゴリー', text: category && categoryOptions[category] },
        { field: 'tag', label: 'タグ', text: tag && tagOptions[tag] },
    ].filter((item) => item.text);

    // A pending search must not overwrite text entered for the next search.
    useLayoutEffect(() => {
        if (navigation === 'POP') setDraft(query);
    }, [navigation, query, key]);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        const request = new URLSearchParams();
        if (query) request.set('q', query);
        if (category) request.set('category', category);
        if (tag) request.set('tag', tag);
        if (page > 1) request.set('page', String(page));
        void fetchBlogPosts('/blog-posts?' + request, signal)
            .then((data) => {
                if (signal.aborted) return;
                if (page > (data.meta.last_page ?? 1)) {
                    request.delete('page');
                    setParams(request, { replace: true });
                    return;
                }
                setCompleted({ key, attempt, failed: false });
                setResult(data);
            })
            .catch(() => {
                if (!signal.aborted) setCompleted({ key, attempt, failed: true });
            });
        return () => controller.abort();
    }, [query, category, tag, page, attempt, key, setParams]);

    useLayoutEffect(() => {
        if (loading || !paging.current) return;
        paging.current = false;
        results.current?.focus({ preventScroll: true });
        results.current?.scrollIntoView();
    }, [loading]);

    function removeFilter(field: string) {
        const next = new URLSearchParams(window.location.search);
        if (field === 'q') setDraft('');
        next.delete(field);
        next.delete('page');
        setParams(next);
        results.current?.focus({ preventScroll: true });
    }

    function apply(field?: 'category' | 'tag', value = '') {
        // BrowserRouter updates history before React commits the new filter controls.
        const current = new URLSearchParams(window.location.search);
        const next = new URLSearchParams();
        const term = draft.trim();
        if (term) next.set('q', term);
        for (const name of ['category', 'tag']) {
            const selection = field === name ? value : current.get(name);
            if (selection) next.set(name, selection);
        }
        setDraft(term);
        if (next.toString() === current.toString()) {
            if (failed) retry((n) => n + 1);
            return;
        }
        setParams(next);
    }

    function clear() {
        setDraft('');
        setParams({});
        keyword.current?.focus({ preventScroll: true });
    }

    function changePage(n: number) {
        const next = new URLSearchParams(window.location.search);
        if (n === 1) next.delete('page');
        else next.set('page', String(n));
        paging.current = true;
        setParams(next);
    }

    return (
        <div ref={content} className="pt-5 sm:pt-8">
            <h1 className="px-1 text-2xl font-bold sm:text-3xl">すぐタチブログ</h1>
            <p className="mt-1.5 px-1 leading-6 text-balance text-slate-600 sm:text-left">
                すぐタチの使い方や、運営からのお知らせを掲載しています。
            </p>
            <form
                role="search"
                aria-label="ブログ記事"
                onSubmit={(e) => {
                    e.preventDefault();
                    apply();
                }}
                className="@container mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
            >
                <div className="grid items-end gap-3 @min-[43rem]:grid-cols-[1.3fr_1fr]">
                    <div className="flex min-w-0 items-end gap-2 @max-[15rem]:flex-col @max-[15rem]:items-stretch">
                        <label className="min-w-0 flex-1">
                            <span className="mb-1.5 hidden text-[13px] font-semibold @min-[43rem]:block">
                                キーワード
                            </span>
                            <span className="relative block">
                                <BookingIcon
                                    name="search"
                                    className="pointer-events-none absolute left-[12px] top-1/2 size-[20px] -translate-y-1/2 text-slate-500"
                                />
                                <input
                                    type="search"
                                    aria-label="キーワード"
                                    ref={keyword}
                                    placeholder="タイトル・概要"
                                    value={draft}
                                    maxLength={120}
                                    onChange={(e) => setDraft(e.target.value)}
                                    enterKeyHint="search"
                                    className="min-h-12 w-full min-w-0 rounded-xl border border-slate-300 pl-[40px] pr-2 text-base placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-slate-600"
                                />
                            </span>
                        </label>
                        <button
                            type="submit"
                            className="min-h-12 shrink-0 rounded-xl bg-[#17202b] px-4 font-bold text-white hover:bg-slate-700"
                        >
                            検索
                        </button>
                    </div>
                    <div className="grid min-w-0 grid-cols-2 gap-3 @max-[15rem]:grid-cols-1">
                        <FormSelect
                            label="カテゴリー"
                            value={category}
                            onChange={(value) => apply('category', value)}
                            options={categoryOptions}
                        />
                        <FormSelect
                            label="タグ"
                            value={tag}
                            onChange={(value) => apply('tag', value)}
                            options={tagOptions}
                        />
                    </div>
                </div>
                {filtered && (
                    <div
                        role="group"
                        aria-label="適用中の検索条件"
                        className="mt-2 flex flex-wrap gap-x-2 border-t border-slate-100 pt-1 -mb-2"
                    >
                        {filters.map(({ field, label, text }) => (
                            <button
                                key={field}
                                type="button"
                                aria-label={label + '「' + text + '」を解除'}
                                onClick={() => removeFilter(field)}
                                className="inline-flex min-h-11 min-w-0 max-w-full items-center py-1 text-left text-[13px] font-semibold text-[#79521c]"
                            >
                                <span className="flex min-w-0 items-center gap-2 rounded-xl bg-[#faf1e1] py-1.5 pl-3 pr-2">
                                    <span className="min-w-0">
                                        {field === 'q' ? '「' + text + '」' : field === 'tag' ? '#' + text : text}
                                    </span>
                                    <svg
                                        aria-hidden="true"
                                        viewBox="0 0 16 16"
                                        className="size-4 shrink-0"
                                        stroke="currentColor"
                                        strokeWidth="1.7"
                                        strokeLinecap="round"
                                    >
                                        <path d="m4 4 8 8m0-8-8 8" />
                                    </svg>
                                </span>
                            </button>
                        ))}
                    </div>
                )}
            </form>
            <div
                ref={results}
                tabIndex={-1}
                className="mt-3 mb-2 flex min-h-11 flex-wrap items-center justify-between gap-x-3 px-1 outline-none"
            >
                <p role="status" className="flex flex-wrap items-baseline gap-x-2 text-base font-bold">
                    {filtered ? '検索結果' : '記事一覧'}
                    <span className="text-sm font-medium text-slate-600">
                        {loading ? '読み込み中…' : failed ? '' : (meta?.total ?? 0) + '件'}
                    </span>
                </p>
                {filtered && (
                    <button
                        type="button"
                        onClick={clear}
                        className="flex min-h-11 items-center gap-1 text-[13px] font-semibold text-[#815721] hover:underline"
                    >
                        条件をクリア
                    </button>
                )}
            </div>
            {loading ? (
                <div aria-hidden="true" className="h-52 rounded-2xl bg-slate-200 motion-safe:animate-pulse" />
            ) : failed ? (
                <ListLoadError retry={() => retry((n) => n + 1)} />
            ) : result?.posts.length ? (
                <section aria-label="記事" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {result.posts.map((post) => (
                        <BlogCard
                            key={post.public_id}
                            post={post}
                            single={result.posts.length === 1}
                            from={{ key, search }}
                        />
                    ))}
                </section>
            ) : (
                <section className="rounded-2xl border border-slate-200 bg-white px-4 py-8 text-center">
                    <p className="text-base font-bold">
                        {filtered ? '条件に一致する記事はありません' : '公開中の記事はありません'}
                    </p>
                    {filtered && (
                        <p className="mt-2 leading-6 text-slate-600">
                            キーワードを短くするか、カテゴリーやタグを変更してください。
                        </p>
                    )}
                </section>
            )}
            {!loading && !failed && last > 1 && (
                <nav className="mt-6 flex flex-wrap items-center justify-center gap-3" aria-label="記事のページ">
                    <button className={pageButton} disabled={page <= 1} onClick={() => changePage(page - 1)}>
                        <BookingIcon name="arrow" className="size-4 rotate-180" />
                        前へ
                    </button>
                    <span>
                        {page} / {last}
                    </span>
                    <button className={pageButton} disabled={page >= last} onClick={() => changePage(page + 1)}>
                        次へ
                        <BookingIcon name="arrow" className="size-4" />
                    </button>
                </nav>
            )}
        </div>
    );
}
