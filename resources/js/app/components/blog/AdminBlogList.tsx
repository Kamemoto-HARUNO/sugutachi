import { Link, useSearchParams } from 'react-router-dom';
import { BLOG_STATUS_OPTIONS, type BlogPostListMeta } from '../../lib/blogs';
import { formatJstDateTime } from '../../lib/datetime';
import type { BlogCategoryRecord, BlogPostRecord, BlogTagRecord } from '../../lib/types';
import { BookingIcon } from '../booking/BookingIcon';

const tones = {
    published: 'bg-[#e8f4ea] text-[#24553a]',
    scheduled: 'bg-[#edf4ff] text-[#34557f]',
    hidden: 'bg-[#f1efe8] text-[#48505a]',
    draft: 'bg-[#f4e9ff] text-[#6f4688]',
};
const destinations: Record<string, string> = {
    register_user: '利用者登録',
    register_therapist: 'タチキャスト登録',
    modes: 'モード選択・追加',
    directory: 'タチキャスト一覧',
    area: 'エリア検索',
    guide: 'はじめての方へ',
};
const field = 'w-full min-w-0 min-h-11 rounded-lg border border-[#d9c9ae] bg-white pl-3 text-base md:text-sm';
const action = 'inline-flex min-h-11 items-center justify-center rounded-full border border-[#d9c9ae] px-4 text-sm font-bold text-[#79501e] hover:bg-[#fcf4e6]';
const number = (n: number) => n.toLocaleString('ja-JP');

function Performance({ post }: { post: BlogPostRecord }) {
    const m = post.blog_metrics;
    if (!m) return <p className="mt-3 text-sm text-[#9a4b35]">集計を取得できませんでした。再読み込みしてください。</p>;
    if (!m.visits) return (
        <p className="mt-3 text-sm text-slate-600">
            {post.is_public ? '直近28日間の訪問記録はありません。' : '公開中の記事への訪問が集計されます。'}
        </p>
    );

    const indicators = [
        ['訪問', m.visits, m.search_visits],
        ['リンク利用', m.clicks, m.search_clicks],
        ['新規登録', m.user_signups + m.therapist_signups, m.search_signups],
        ['予約依頼', m.requests, m.search_requests],
    ] as const;
    return (
        <details className="group mt-4 rounded-lg border border-[#d9e6de] bg-[#f4f9f6] text-sm">
            <summary className="block cursor-pointer list-none p-3 focus-visible:outline-offset-2 sm:px-5 [&::-webkit-details-marker]:hidden">
                <span className="flex items-center justify-between font-bold text-[#21664e]">
                    直近28日間
                    <span className="inline-flex items-center gap-1">
                        内訳<BookingIcon name="arrow" className="size-4 rotate-90 group-open:rotate-[-90deg]" />
                    </span>
                </span>
                <span className="mt-2 grid grid-cols-2 gap-y-3 sm:grid-cols-4">
                    {indicators.map(([label, total]) => (
                        <span key={label} className="even:border-l even:border-[#d9e6de] even:pl-3 sm:[&:not(:first-child)]:border-l sm:[&:not(:first-child)]:border-[#d9e6de] sm:[&:not(:first-child)]:pl-5">
                            <span className="block text-xs font-medium text-slate-600">{label}</span>
                            <span className="text-xl font-bold tabular-nums">{number(total)}</span>
                            {label === 'リンク利用' && <span className="ml-1 inline-block text-xs font-bold text-[#21664e]">{(m.clicks * 100 / m.visits).toFixed(1)}%</span>}
                        </span>
                    ))}
                </span>
            </summary>
            <div className="grid gap-4 rounded-b-lg border-t border-[#d9e6de] bg-white p-4 sm:grid-cols-2 sm:gap-6 sm:p-5 lg:grid-cols-3">
                <div>
                    <h4 className="font-bold">新規登録の内訳</h4>
                    <dl className="mt-2 grid grid-cols-[1fr_auto] gap-y-1 text-slate-700">
                        <dt>利用者</dt><dd>{number(m.user_signups)}件</dd>
                        <dt>タチキャスト</dt><dd>{number(m.therapist_signups)}件</dd>
                    </dl>
                </div>
                <div>
                    <h4 className="font-bold">最初に利用したリンク</h4>
                    {m.clicks === 0 ? <p className="mt-2 text-slate-600">利用なし</p> :
                        <dl className="mt-2 space-y-1 text-slate-700">
                            {Object.entries(m.first_clicks ?? {}).map(([key, count]) => (
                                <div key={key} className="flex justify-between gap-2"><dt>{destinations[key] ?? 'その他'}</dt><dd>{number(count)}件</dd></div>
                            ))}
                        </dl>}
                </div>
                <div>
                    <h4 className="font-bold">検索経由の推定値</h4>
                    <dl className="mt-2 space-y-1 text-slate-700">
                        {indicators.map(([label, , count]) => (
                            <div key={label} className="flex justify-between gap-2"><dt>{label}</dt><dd>{number(count)}件</dd></div>
                        ))}
                    </dl>
                </div>
                <p className="col-span-full border-t border-slate-100 pt-3 text-xs leading-5 text-slate-600">
                    同じタブで記事を開いてから30分間を1訪問とします。リンク利用率は、登録・モード選択・一覧・エリア・初回ガイドへ進んだ訪問の割合です。
                    新規登録と予約依頼は最後にリンクを使った記事に集計します。モード追加と決済待ちは除きます。
                    検索経由は参照元からの推定です。計測開始前の訪問は含みません。
                </p>
            </div>
        </details>
    );
}

type ListProps = {
    posts: BlogPostRecord[];
    categories: BlogCategoryRecord[];
    tags: BlogTagRecord[];
    meta: BlogPostListMeta;
    error: string | null;
    retry: () => void;
};

export function AdminBlogList({ posts, categories, tags, meta, error, retry }: ListProps) {
    const [params, setParams] = useSearchParams();
    const page = meta.current_page ?? 1;
    const last = meta.last_page ?? 1;
    const filtered = ['status', 'category', 'tag', 'q', 'published_from', 'published_to'].some(key => params.has(key));
    const pageUrl = (target: number) => {
        const next = new URLSearchParams(params);
        if (target === 1) next.delete('page');
        else next.set('page', String(target));
        return '/admin/blog-posts' + (next.size ? '?' + next.toString() : '');
    };
    const listState = { listSearch: params.toString() };
    const filters = [
        { name: 'status', label: '公開状態', options: BLOG_STATUS_OPTIONS },
        { name: 'category', label: 'カテゴリー', options: categories.map(c => ({ value: c.slug, label: c.name })) },
        { name: 'tag', label: 'タグ', options: tags.map(t => ({ value: t.slug, label: t.name })) },
    ];
    return (
        <div className="space-y-4 text-[#17202b]">
            <section className="rounded-lg bg-[#fffaf2] p-4 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h1 className="text-2xl font-bold">ブログ管理</h1>
                    <Link to="/admin/blog-posts/new" state={listState} className="inline-flex min-h-11 items-center rounded-full bg-[#17202b] px-5 text-sm font-bold text-white">新規作成</Link>
                </div>
                <form key={params.toString()} role="search" aria-label="記事を絞り込む" className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-[1.5fr_1fr_1fr_1fr_auto]" onSubmit={event => {
                    event.preventDefault();
                    const next = new URLSearchParams(params);
                    next.delete('page');
                    new FormData(event.currentTarget).forEach((raw, key) => {
                        const value = String(raw).trim();
                        if (value) next.set(key, value);
                        else next.delete(key);
                    });
                    setParams(next);
                }}>
                    <input type="search" name="q" maxLength={120} aria-label="タイトルまたはスラッグ" defaultValue={params.get('q') ?? ''} placeholder="タイトル・スラッグで検索" className={field + ' col-span-2 pr-2 lg:col-span-1'} />
                    {filters.map(({ name, label, options }) => (
                        <label key={name} className="relative min-w-0">
                            <select name={name} aria-label={label} defaultValue={params.get(name) ?? ''} className={field + ' appearance-none truncate pr-7'}>
                                <option value="">{label}</option>
                                {options.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                            </select>
                            <BookingIcon name="arrow" className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 rotate-90 text-slate-500" />
                        </label>
                    ))}
                    <button className={action + ' gap-1 bg-white'}><BookingIcon name="search" className="size-4" />検索</button>
                </form>
            </section>
            <section className="rounded-lg bg-[#fffcf7]">
                <div className="flex flex-wrap items-center justify-between gap-x-4 border-b border-[#eadfce] px-4 py-3 sm:px-6">
                    <h2 className="font-bold">{filtered ? '検索結果' : '記事一覧'}{!error && <span className="ml-2 text-sm font-medium">{number(meta.total ?? posts.length)}件</span>}</h2>
                    {filtered && <Link to="/admin/blog-posts" className="inline-flex min-h-11 items-center text-sm font-bold text-[#79501e] underline">条件をクリア</Link>}
                    {!error && posts.length > 0 && <p className="w-full text-xs leading-5 text-slate-600">本日を含む28日間の訪問を集計（日本時間）</p>}
                </div>
                {error ? (
                    <div role="alert" className="p-5 text-sm"><p>{error}</p><button onClick={retry} className={action + ' mt-3'}>再試行</button></div>
                ) : posts.length === 0 ? (
                    <p className="p-5 text-sm">{page > last ? 'このページには記事がありません。' : filtered ? '条件に一致する記事がありません。' : 'まだ記事がありません。'}</p>
                ) : posts.map(post => {
                    const status = post.publication_state ?? post.status;
                    const label = BLOG_STATUS_OPTIONS.find(item => item.value === status)?.label ?? post.status_label;
                    const published = status === 'scheduled' || post.is_public;
                    return (
                        <article key={post.public_id} className="border-b border-[#eadfce] p-4 last:border-0 sm:p-6 [overflow-wrap:anywhere]">
                            <div className="flex items-start justify-between gap-3">
                                <div>
                                    <div className="flex flex-wrap items-center gap-2 text-xs">
                                        <span className={'rounded-full px-2.5 py-1 font-bold ' + tones[status]}>{label}</span>
                                        {post.noindex && <span className="font-semibold text-[#974314]">検索対象外（noindex）</span>}
                                        {post.category?.name}
                                    </div>
                                    <h3 className="mt-2 font-bold leading-6 sm:text-lg">{post.title}</h3>
                                    <p className="text-xs leading-5 text-slate-600">/blog/{post.slug}</p>
                                </div>
                                <Link to={`/admin/blog-posts/${post.public_id}/edit`} state={listState} aria-label={post.title + 'を編集'} className={action + ' shrink-0'}>編集</Link>
                            </div>
                            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs leading-5 text-slate-600">
                                {published && <p>{post.is_public ? '公開' : '公開予定'}　{formatJstDateTime(post.published_at) ?? '未設定'}</p>}
                                <p>最終更新　{formatJstDateTime(post.updated_at) ?? '未記録'}　{post.updated_by_account?.display_name ?? post.updated_by_account?.email}</p>
                            </div>
                            <Performance post={post} />
                            <p className="mt-3 flex flex-wrap gap-x-3 text-xs leading-5 text-slate-600">
                                <strong>累計閲覧 {number(post.view_count)}</strong>
                                <span>検索 {number(post.search_view_count)}</span><span>回遊 {number(post.internal_view_count)}</span>
                                <span>外部 {number(post.external_view_count)}</span><span>直接 {number(post.direct_view_count)}</span>
                            </p>
                        </article>
                    );
                })}
                {!error && (last > 1 || page > last) && (
                    <nav aria-label="記事一覧のページ" className="flex items-center justify-center gap-4 p-4">
                        {page > 1 && <Link className={action} to={pageUrl(Math.min(page - 1, last))}>前へ</Link>}
                        {page <= last && <span className="text-sm tabular-nums">{page} / {last}</span>}
                        {page < last && <Link className={action} to={pageUrl(page + 1)}>次へ</Link>}
                    </nav>
                )}
            </section>
        </div>
    );
}
