import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { categoryStyle } from '../components/blog/BlogCard';
import { BookingIcon } from '../components/booking/BookingIcon';
import { ListLoadError } from '../components/discovery/DashboardListLayout';
import { useAuth } from '../hooks/useAuth';
import { useSeoMeta } from '../hooks/useSeoMeta';
import { useBlogPosition, type BlogPositions } from '../hooks/useBlogPosition';
import { ApiError } from '../lib/api';
import { fetchBlogPost } from '../lib/blogs';
import { blogDestination, recordBlogVisit } from '../lib/blogMetrics';
import { formatJstDate } from '../lib/datetime';
import type { BlogPostRecord } from '../lib/types';

function BackToList() {
    const { state } = useLocation();
    const navigate = useNavigate();
    const positions = useOutletContext<BlogPositions>();
    const list = state?.blogList;
    const search = typeof list?.search === 'string' && list.search.startsWith('?') ? list.search : '';
    return (
        <Link
            to={'/blog' + search}
            className="inline-flex min-h-11 items-center gap-2 px-1 font-bold text-slate-700 hover:underline"
            onClick={(event) => {
                if (
                    !positions.has(list?.key) ||
                    event.button !== 0 ||
                    event.metaKey ||
                    event.altKey ||
                    event.ctrlKey ||
                    event.shiftKey
                )
                    return;
                event.preventDefault();
                navigate(-1);
            }}
        >
            <BookingIcon name="back" className="size-5" />
            {search ? '一覧に戻る' : 'ブログ一覧へ'}
        </Link>
    );
}

export function BlogDetailPage() {
    const { slug = '' } = useParams();
    return <BlogReader key={slug} slug={slug} />;
}

function BlogReader({ slug }: { slug: string }) {
    const { token, hasRole } = useAuth();
    const navigate = useNavigate();
    const { state, search, hash, key } = useLocation();
    const [sections, setSections] = useState<HTMLElement[] | null>(null);
    const content = useBlogPosition(sections !== null);
    const outline = useRef<HTMLDetailsElement>(null);
    const [post, setPost] = useState<BlogPostRecord | null>(null);
    const [error, setError] = useState<'missing' | 'failed' | null>(null);
    const [attempt, retry] = useState(0);
    const heading = useRef<HTMLHeadingElement>(null);
    const [imageFailed, setImageFailed] = useState(false);
    const canonicalUrl = post?.canonical_url || window.location.origin + '/blog/' + slug;
    const imageUrl = new URL(post?.cover_image_url || '/images/ogp/default.jpg', window.location.origin).href;
    const description = post?.meta_description || post?.excerpt || post?.title || 'すぐタチのブログ記事を探せます。';
    useSeoMeta({
        title: post?.meta_title || post?.title || (error === 'missing' ? '記事が見つかりません' : 'すぐタチブログ'),
        description,
        canonicalUrl,
        ogImageUrl: imageUrl,
        ogTitle: post?.og_title,
        ogDescription: post?.og_description,
        type: 'article',
        noindex: post ? post.noindex || !post.is_public : error === 'missing',
        jsonLd: post
            ? {
                  '@context': 'https://schema.org',
                  '@type': 'BlogPosting',
                  headline: post.title,
                  description,
                  image: [imageUrl],
                  datePublished: post.published_at ?? undefined,
                  dateModified: post.editorial_date ?? post.updated_at,
                  mainEntityOfPage: canonicalUrl,
                  publisher: { '@type': 'Organization', name: 'すぐタチ' },
              }
            : null,
    });

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setError(null);
        setPost(null);
        setSections(null);
        void fetchBlogPost(slug, token, signal)
            .then((data) => {
                if (signal.aborted) return;
                if (!data?.public_id || typeof data.body_html !== 'string') throw new Error('Invalid article');
                setPost(data);
            })
            .catch((e) => {
                if (signal.aborted) return;
                if (e instanceof ApiError && e.status === 301) {
                    const target = (e.payload as { data?: { redirect_to?: unknown } } | undefined)?.data?.redirect_to;
                    if (
                        typeof target === 'string' &&
                        /^\/blog\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(target) &&
                        target !== '/blog/' + slug
                    ) {
                        navigate({ pathname: target, search, hash }, { replace: true, state });
                        return;
                    }
                }
                setError(e instanceof ApiError && [403, 404].includes(e.status) ? 'missing' : 'failed');
            });
        return () => controller.abort();
    }, [slug, token, attempt, navigate, state, search, hash]);

    useLayoutEffect(() => {
        if (!post || !content.current) return;
        const headings = Array.from(content.current.querySelectorAll<HTMLElement>('.blog-reader :is(h2,h3)')).filter(
            (h) => h.textContent?.trim(),
        );
        const primary = headings.filter((h) => h.tagName === 'H2');
        const items = primary.length >= 2 ? primary : headings;
        for (const item of items) item.tabIndex = -1;
        setSections(items);
        for (const table of content.current.querySelectorAll('table')) {
            if (table.scrollWidth > table.clientWidth) table.tabIndex = 0;
        }
    }, [post, content]);

    const publicPost = post?.is_public && !hasRole('admin') ? post.public_id : undefined;
    useEffect(() => {
        if (publicPost) recordBlogVisit(publicPost, key !== 'default');
    }, [publicPost, key]);

    return (
        <div ref={content} className="mx-auto max-w-[720px]">
            <div className="blog-actions flex flex-wrap items-center justify-between gap-x-2 bg-[#f5f6f7] py-1">
                <BackToList />
                {sections && sections.length >= 2 && (
                    <button
                        type="button"
                        aria-controls="blog-outline"
                        className="flex min-h-11 items-center gap-1.5 px-2 font-semibold text-slate-700 hover:underline"
                        onClick={() => {
                            const panel = outline.current;
                            if (!panel) return;
                            panel.open = true;
                            panel.querySelector('summary')?.focus({ preventScroll: true });
                            panel.scrollIntoView();
                        }}
                    >
                        <svg
                            aria-hidden="true"
                            viewBox="0 0 20 20"
                            className="size-[18px]"
                            stroke="currentColor"
                            strokeLinecap="round"
                            strokeWidth="1.8"
                        >
                            <path d="M3 5h.5M7 5h10M3 10h.5M7 10h10M3 15h.5M7 15h10" />
                        </svg>
                        目次へ
                    </button>
                )}
            </div>
            {error === 'missing' ? (
                <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center" role="alert">
                    <h1 className="text-xl font-bold">記事が見つかりません</h1>
                    <p className="mt-2 text-slate-600">記事が移動したか、公開が終了した可能性があります。</p>
                    <Link
                        className="mt-5 inline-flex min-h-12 items-center gap-2 rounded-xl bg-[#17202b] px-5 font-bold text-white"
                        to="/blog"
                    >
                        公開中の記事を見る
                        <BookingIcon name="arrow" className="size-4" />
                    </Link>
                </section>
            ) : error ? (
                <ListLoadError retry={() => retry((n) => n + 1)} />
            ) : !post ? (
                <p role="status" className="py-16 text-center text-slate-600">
                    記事を読み込んでいます…
                </p>
            ) : (
                <article className="mt-1 rounded-2xl border border-slate-200 bg-white px-4 py-5 shadow-sm sm:px-9 sm:py-8">
                    <header>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-slate-600">
                            {post.category && (
                                <Link
                                    to={'/blog?category=' + encodeURIComponent(post.category.slug)}
                                    className="inline-flex min-h-11 items-center hover:underline"
                                >
                                    <span className={categoryStyle}>{post.category.name}</span>
                                </Link>
                            )}
                            {post.published_at && (
                                <time dateTime={post.published_at}>{formatJstDate(post.published_at)}</time>
                            )}
                            {!post.is_public && (
                                <span className="rounded-md bg-purple-50 px-2 py-1 font-bold text-purple-900">
                                    運営プレビュー
                                </span>
                            )}
                        </div>
                        <h1
                            ref={heading}
                            tabIndex={-1}
                            className="mt-2 text-[1.375rem] font-bold leading-[1.55] sm:text-[1.875rem]"
                        >
                            {post.title}
                        </h1>
                        {post.cover_image_url && !imageFailed && (
                            <img
                                className="mt-5 aspect-video w-full rounded-xl bg-slate-50 object-contain"
                                src={post.cover_image_url}
                                alt={post.cover_image_alt ?? ''}
                                onError={() => setImageFailed(true)}
                            />
                        )}
                    </header>
                    {sections && sections.length >= 2 && <BlogOutline sections={sections} outline={outline} />}
                    <ArticleMarkup html={post.body_html ?? ''} post={publicPost} internal={key !== 'default'} />
                    {post.tags.length > 0 && (
                        <nav
                            aria-label="記事のタグ"
                            className="mt-7 flex flex-wrap gap-x-2 gap-y-1 border-t border-slate-200 pt-3"
                        >
                            {post.tags.map((tag) => (
                                <Link
                                    key={tag.slug}
                                    to={'/blog?tag=' + encodeURIComponent(tag.slug)}
                                    className="inline-flex min-h-11 items-center text-[13px] font-semibold text-[#79521c] hover:underline"
                                >
                                    <span className="rounded-full bg-[#fbf4e8] px-3 py-1.5">#{tag.name}</span>
                                </Link>
                            ))}
                        </nav>
                    )}
                </article>
            )}
            {post && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <BackToList />
                    <button
                        className="flex min-h-11 items-center gap-1 px-1 font-semibold text-slate-600 hover:underline"
                        onClick={() => {
                            heading.current?.focus({ preventScroll: true });
                            window.scrollTo(0, 0);
                        }}
                    >
                        記事の先頭へ
                        <BookingIcon name="arrow" className="size-4 -rotate-90" />
                    </button>
                </div>
            )}
        </div>
    );
}

// Leave the editor's sanitized markup intact. Build the outline from the rendered headings.
const ArticleMarkup = memo(function ArticleMarkup({ html, post, internal }: { html: string; post?: string; internal: boolean }) {
    const navigate = useNavigate();
    const { activeRole } = useAuth();
    return (
        <div
            className="blog-reader mt-5 text-base leading-8"
            dangerouslySetInnerHTML={{ __html: html }}
            onClick={(event) => {
                if (event.button !== 0 || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
                const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
                if (!link) return;
                const destination = blogDestination(link);
                if (!destination) return;
                if (post) recordBlogVisit(post, internal, link);
                if (link.target && link.target !== '_self') return;
                event.preventDefault();
                // Existing members can add or select the other mode before continuing.
                if ((activeRole === 'user' && destination === 'register_therapist') ||
                    (activeRole === 'therapist' && destination === 'register_user')) {
                    const params = new URLSearchParams(link.search);
                    params.set('add_role', activeRole === 'user' ? 'therapist' : 'user');
                    navigate('/role-select?' + params.toString());
                    return;
                }
                navigate(link.pathname + link.search + link.hash);
            }}
        />
    );
});

function BlogOutline({
    sections,
    outline,
}: {
    sections: HTMLElement[];
    outline: React.RefObject<HTMLDetailsElement | null>;
}) {
    return (
        <details
            ref={outline}
            id="blog-outline"
            open={sections.length <= 4}
            className="group mt-5 rounded-xl bg-[#f6f7f8] px-4 py-1.5"
        >
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-bold [&::-webkit-details-marker]:hidden">
                目次<span className="text-xs font-medium text-slate-600">{sections.length}項目</span>
                <BookingIcon name="arrow" className="ml-auto size-4 rotate-90 text-slate-600 group-open:-rotate-90" />
            </summary>
            <nav aria-label="目次">
                <ol className="divide-y divide-slate-200">
                    {sections.map((heading, index) => (
                        <li key={index}>
                            <button
                                type="button"
                                className="flex min-h-11 w-full items-center gap-3 py-2 text-left font-medium leading-6 hover:underline"
                                onClick={() => {
                                    heading.focus({ preventScroll: true });
                                    heading.scrollIntoView();
                                }}
                            >
                                <span className="text-xs font-bold tabular-nums text-[#815721]">
                                    {String(index + 1).padStart(2, '0')}
                                </span>
                                <span className="flex-1">{heading.textContent}</span>
                                <BookingIcon name="arrow" className="size-4 text-slate-500" />
                            </button>
                        </li>
                    ))}
                </ol>
            </nav>
        </details>
    );
}
