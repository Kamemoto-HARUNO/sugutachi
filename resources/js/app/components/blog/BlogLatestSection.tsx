import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchLatestBlogPosts } from '../../lib/blogs';
import { BlogCard } from './BlogCard';
import { BookingIcon } from '../booking/BookingIcon';
import type { BlogPostRecord } from '../../lib/types';

export function BlogLatestSection({ className = '' }: { className?: string }) {
    const [posts, setPosts] = useState<BlogPostRecord[]>([]);

    useEffect(() => {
        let isMounted = true;

        void fetchLatestBlogPosts(3)
            .then((nextPosts) => {
                if (isMounted) {
                    setPosts(nextPosts);
                }
            })
            .catch(() => {
                if (isMounted) {
                    setPosts([]);
                }
            });

        return () => {
            isMounted = false;
        };
    }, []);

    if (posts.length === 0) {
        return null;
    }

    return (
        <section className={`space-y-3 ${className}`}>
            <div className="flex flex-wrap items-center justify-between gap-x-3">
                <h2 className="text-xl font-bold text-[#17202b] sm:text-2xl">最新記事</h2>
                <Link
                    to="/blog"
                    className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-[#815721] hover:underline"
                >
                    すべての記事を見る
                    <BookingIcon name="arrow" className="size-4" />
                </Link>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {posts.map((post) => (
                    <BlogCard key={post.public_id} post={post} single={posts.length === 1} />
                ))}
            </div>
        </section>
    );
}
