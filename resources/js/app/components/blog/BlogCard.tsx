import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatJstDate } from '../../lib/datetime';
import type { BlogPostRecord } from '../../lib/types';
import { BookingIcon } from '../booking/BookingIcon';

export const categoryStyle = 'rounded-md bg-[#f8efdf] px-2 py-1 text-xs font-bold text-[#79521c]';

export function BlogCard({
    post,
    single,
    from,
}: {
    post: BlogPostRecord;
    single: boolean;
    from?: { key: string; search: string };
}) {
    const [failed, setFailed] = useState(false);
    const Heading = from ? 'h2' : 'h3';
    const image = !failed && post.cover_image_url;
    return (
        <article className={'min-w-0 ' + (single ? 'col-span-full' : '')}>
            <Link
                to={'/blog/' + post.slug}
                aria-label={post.title}
                state={from ? { blogList: from } : undefined}
                className={
                    'group flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-[#17202b] shadow-sm transition hover:border-[#b79257] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#815721] [overflow-wrap:anywhere] ' +
                    (single && image ? 'md:flex-row md:items-center' : '')
                }
            >
                {image && (
                    <img
                        className={
                            'aspect-video w-full shrink-0 bg-slate-50 object-contain ' + (single ? 'md:w-[46%]' : '')
                        }
                        src={image}
                        alt={post.cover_image_alt ?? ''}
                        loading={single ? 'eager' : 'lazy'}
                        onError={() => setFailed(true)}
                    />
                )}
                <div className={'flex min-w-0 flex-1 flex-col gap-2.5 p-4 ' + (single ? 'md:p-6' : '')}>
                    {(post.category || post.published_at) && (
                        <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-600">
                            {post.category && <span className={categoryStyle}>{post.category.name}</span>}
                            {post.published_at && (
                                <time dateTime={post.published_at}>{formatJstDate(post.published_at)}</time>
                            )}
                        </div>
                    )}
                    <Heading
                        className={
                            'text-[1.0625rem] font-bold leading-relaxed group-hover:text-[#815721] ' +
                            (single ? 'md:text-xl' : '')
                        }
                    >
                        {post.title}
                    </Heading>
                    {post.excerpt && (
                        <p className={'text-sm leading-6 text-slate-600 ' + (single ? 'line-clamp-5' : 'line-clamp-3')}>
                            {post.excerpt}
                        </p>
                    )}
                    <span className="mt-auto flex items-center gap-1 pt-1 text-[13px] font-bold text-[#815721]">
                        記事を読む
                        <BookingIcon name="arrow" className="size-4" />
                    </span>
                </div>
            </Link>
        </article>
    );
}
