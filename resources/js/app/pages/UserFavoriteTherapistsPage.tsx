import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookingIcon } from '../components/booking/BookingIcon';
import { FavoriteIcon } from '../components/discovery/FavoriteIcon';
import { FavoriteNotifications } from '../components/discovery/FavoriteNotifications';
import { ListLoadError, DashboardListLayout } from '../components/discovery/DashboardListLayout';
import { useAuth } from '../hooks/useAuth';
import { useFavoritesData } from '../hooks/useFavoritesData';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToast } from '../hooks/useToast';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import type { ApiEnvelope, FavoriteTherapistRecord } from '../lib/types';

type Favorite = FavoriteTherapistRecord & { removalId?: number };
type Result = { is_favorited: boolean; favorite_count: number; removal_id?: number | null };

function FavoriteCard({ favorite, onChange }: { favorite: Favorite; onChange: (next: Favorite | null) => void }) {
    const { token } = useAuth();
    const { showError } = useToast();
    const [pending, setPending] = useState(false);
    const [photoFailed, setPhotoFailed] = useState(false);
    const { therapist, removalId } = favorite;
    const { public_name: name, public_id: id, is_online: online, photo } = therapist;

    async function toggle() {
        if (!token || pending) return;
        setPending(true);
        try {
            const response = await apiRequest<ApiEnvelope<Result>>('/therapists/' + id + '/favorite', {
                token,
                method: removalId ? 'POST' : 'DELETE',
                body: removalId ? { undo_removal_id: removalId } : undefined,
            });
            const result = unwrapData(response);
            if (result.is_favorited) {
                onChange({
                    ...favorite,
                    removalId: undefined,
                    therapist: { ...therapist, favorite_count: result.favorite_count },
                });
            } else {
                onChange(result.removal_id ? { ...favorite, removalId: result.removal_id } : null);
            }
        } catch (error) {
            showError(error instanceof ApiError ? error.message : 'お気に入りの更新に失敗しました。');
        } finally {
            setPending(false);
        }
    }

    return (
        <li
            aria-busy={pending}
            className="relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#e9e4db] bg-white shadow-[0_3px_10px_#17202b08]"
        >
            {removalId ? (
                <div className="flex flex-1 flex-col items-center justify-center px-2 pt-5 pb-2 text-center">
                    <p role="status" className="text-xs leading-5 text-slate-600">
                        <strong className="block text-sm text-[#17202b]">{name}</strong>お気に入りから外しました
                    </p>
                    <button
                        type="button"
                        disabled={pending}
                        onClick={toggle}
                        className="mt-3 min-h-11 rounded-full bg-[#17202b] px-4 text-[13px] font-bold text-white disabled:opacity-50"
                    >
                        {pending ? '処理中…' : '元に戻す'}
                    </button>
                    <button
                        type="button"
                        disabled={pending}
                        onClick={() => onChange(null)}
                        className="min-h-11 px-3 text-xs font-semibold text-slate-600"
                    >
                        閉じる
                    </button>
                </div>
            ) : (
                <>
                    <Link
                        to={'/therapists/' + id}
                        className="group flex-1 focus-visible:outline-2 focus-visible:-outline-offset-2"
                    >
                        <div className="relative flex aspect-square items-center justify-center overflow-hidden bg-linear-to-br from-[#f5e9d2] to-[#dbc49e]">
                            {photo?.url && !photoFailed ? (
                                <img
                                    src={photo.url}
                                    loading="lazy"
                                    alt=""
                                    onError={() => setPhotoFailed(true)}
                                    className="size-full object-cover transition group-hover:scale-105"
                                />
                            ) : (
                                <span aria-hidden="true" className="text-4xl font-bold text-[#735935]">
                                    {Array.from(name)[0]}
                                </span>
                            )}
                            <span
                                className={
                                    'absolute bottom-2 left-2 flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold text-white ' +
                                    (online ? 'bg-[#126048]/95' : 'bg-[#344052]/90')
                                }
                            >
                                <span
                                    className={'size-1.5 rounded-full ' + (online ? 'bg-emerald-300' : 'bg-slate-300')}
                                />
                                {online ? 'オンライン' : 'オフライン'}
                            </span>
                        </div>
                        <div className="space-y-1.5 p-2.5 min-[360px]:p-3">
                            <h3 className="truncate text-base font-bold">{name}</h3>
                            <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-[11px] text-slate-600 min-[360px]:gap-x-2 min-[360px]:text-xs">
                                {therapist.review_count ? (
                                    <span>
                                        <span className="mr-1 text-[#ac721a]">★</span>
                                        <strong className="text-[#17202b]">
                                            {therapist.rating_average.toFixed(1)}
                                        </strong>
                                        （{therapist.review_count}件）
                                    </span>
                                ) : (
                                    <span>レビューなし</span>
                                )}
                                <span
                                    className="inline-flex items-center gap-1"
                                    aria-label={'お気に入り' + therapist.favorite_count + '件'}
                                >
                                    <FavoriteIcon saved className="size-3.5" />
                                    {therapist.favorite_count}
                                </span>
                            </div>
                            <p className="line-clamp-2 text-[13px] leading-5 text-slate-600">
                                {therapist.bio_excerpt || 'プロフィールを見る'}
                            </p>
                        </div>
                    </Link>
                    <button
                        type="button"
                        aria-label={name + 'をお気に入りから外す'}
                        disabled={pending}
                        onClick={toggle}
                        className="absolute top-1 right-1 flex size-12 items-center justify-center rounded-full disabled:opacity-60"
                    >
                        <span className="flex size-9 items-center justify-center rounded-full bg-white/95 shadow-sm">
                            <FavoriteIcon saved className="size-5" />
                        </span>
                    </button>
                </>
            )}
        </li>
    );
}

function FavoriteList() {
    const { data, setData, failed, retry } = useFavoritesData<Favorite[]>('/me/favorite-therapists');
    if (failed) return <ListLoadError retry={retry} />;
    if (!data)
        return (
            <p role="status" className="py-10 text-center text-slate-600">
                読み込み中…
            </p>
        );
    const active = data.filter((item) => !item.removalId);
    const online = active.filter((item) => item.therapist.is_online).length;

    function change(id: number, next: Favorite | null) {
        setData((current) =>
            next ? current?.map((item) => (item.id === id ? next : item)) : current?.filter((item) => item.id !== id),
        );
    }

    return (
        <section aria-label="お気に入りタチキャスト">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
                <h2 aria-live="polite" className="text-base font-bold">
                    タチキャスト <span className="ml-1">{active.length}人</span>
                </h2>
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[#126048]">
                    <span className="size-2 rounded-full bg-emerald-600" />
                    オンライン {online}人
                </span>
            </div>
            {data.length > 0 && (
                <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4">
                    {data.map((item) => (
                        <FavoriteCard key={item.id} favorite={item} onChange={(next) => change(item.id, next)} />
                    ))}
                </ul>
            )}
            {!active.length && (
                <div className="mt-3 rounded-2xl border border-slate-200 bg-white px-4 py-9 text-center">
                    <FavoriteIcon className="mx-auto mb-3 size-8 text-[#a56610]" />
                    <p className="font-bold">お気に入りはまだありません</p>
                    <p className="mt-2 text-[13px] leading-5 text-slate-600">
                        気になるタチキャストの詳細画面で、しおりを押すとここに追加されます。
                    </p>
                    <Link
                        to="/therapists"
                        className="mt-5 inline-flex min-h-11 items-center rounded-full bg-[#17202b] px-6 font-semibold text-white"
                    >
                        タチキャストを探す
                    </Link>
                </div>
            )}
        </section>
    );
}

export function UserFavoriteTherapistsPage() {
    usePageTitle('お気に入りタチキャスト');
    const [params, setParams] = useSearchParams();
    const open = params.get('settings') === 'notifications';

    function toggleSettings() {
        const next = new URLSearchParams(params);
        if (open) next.delete('settings');
        else next.set('settings', 'notifications');
        setParams(next, { replace: true });
        if (!open) window.scrollTo({ top: 0, behavior: 'instant' });
    }

    return (
        <DashboardListLayout
            title="お気に入り"
            role="user"
            action={
                <button
                    type="button"
                    onClick={toggleSettings}
                    aria-expanded={open}
                    aria-controls="favorite-settings"
                    className="flex min-h-11 items-center gap-1 justify-self-end rounded-lg px-1 text-[#815721] hover:underline aria-expanded:bg-[#f5ead6]"
                >
                    <BookingIcon name="bell" className="size-4" />
                    通知設定
                </button>
            }
        >
            <div id="favorite-settings" hidden={!open}>
                <FavoriteNotifications />
            </div>
            <FavoriteList />
        </DashboardListLayout>
    );
}
