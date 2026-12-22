import { FavoriteIcon } from '../components/discovery/FavoriteIcon';
import { FavoritesError, FavoritesLayout } from '../components/discovery/FavoritesLayout';
import { useFavoritesData } from '../hooks/useFavoritesData';
import { usePageTitle } from '../hooks/usePageTitle';
import { formatJstDateTime } from '../lib/datetime';
import type { TherapistFavoriteUserRecord } from '../lib/types';

export function TherapistFavoritesPage() {
    usePageTitle('お気に入り登録者');
    const {
        data: favorites,
        failed,
        retry,
    } = useFavoritesData<TherapistFavoriteUserRecord[]>('/me/therapist/favorites');

    return (
        <FavoritesLayout role="therapist">
            {failed ? (
                <FavoritesError retry={retry} />
            ) : !favorites ? (
                <p role="status" className="py-10 text-center text-slate-600">
                    読み込み中…
                </p>
            ) : (
                <>
                    <section className="flex items-center gap-3 rounded-2xl bg-[#185740] p-5 text-white">
                        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-white/15">
                            <FavoriteIcon className="size-6" />
                        </span>
                        <div>
                            <h2 className="text-[13px] font-medium text-emerald-50">お気に入り登録者数</h2>
                            <p className="mt-1 text-3xl font-bold tabular-nums">
                                {favorites.length.toLocaleString('ja-JP')}
                                <span className="ml-1 text-base">人</span>
                            </p>
                        </div>
                    </section>
                    {favorites.length ? (
                        <section aria-label="登録者一覧">
                            <div className="mb-2 flex items-center justify-between px-1">
                                <h2 className="font-bold">登録者一覧</h2>
                                <span className="text-xs text-slate-600">追加日が新しい順</span>
                            </div>
                            <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4">
                                {favorites.map(({ id, user, created_at, blocked_by_me }) => (
                                    <li key={id} className="flex items-center gap-3 py-4">
                                        <span
                                            aria-hidden="true"
                                            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#e6f2e9] font-bold text-[#21664e]"
                                        >
                                            {Array.from(user.display_name)[0]}
                                        </span>
                                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                                            <span className="text-[15px] font-bold">{user.display_name}</span>
                                            {blocked_by_me && (
                                                <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
                                                    ブロック済み
                                                </span>
                                            )}
                                        </div>
                                        <time
                                            dateTime={created_at}
                                            className="shrink-0 text-[13px] tabular-nums text-slate-600"
                                        >
                                            {formatJstDateTime(created_at, {
                                                year: 'numeric',
                                                month: 'long',
                                                day: 'numeric',
                                            })}
                                        </time>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ) : (
                        <p className="rounded-2xl border border-slate-200 bg-white px-4 py-10 text-center text-slate-600">
                            お気に入りに追加されると、ここに利用者名と追加日が表示されます。
                        </p>
                    )}
                    <p className="px-1 text-xs leading-5 text-slate-600">
                        ブロック済みの利用者も登録者数に含まれます。ブロック中は空き枠やオンライン受付開始の通知は届きません。
                    </p>
                </>
            )}
        </FavoritesLayout>
    );
}
