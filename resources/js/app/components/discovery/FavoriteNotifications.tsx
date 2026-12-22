import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { useFavoritesData } from '../../hooks/useFavoritesData';
import { useToast } from '../../hooks/useToast';
import { ApiError, apiRequest, unwrapData } from '../../lib/api';
import type { ApiEnvelope, UserProfileRecord } from '../../lib/types';
import { ListLoadError } from './DashboardListLayout';

const options = [
    ['favorite_notify_online', 'オンラインになったとき', '受付の開始をアプリでお知らせします。'],
    ['favorite_notify_availability', '空き枠が公開されたとき', '新しい空き枠をアプリでお知らせします。'],
    ['favorite_email_notifications_enabled', 'メールでも受け取る', 'オンにした通知をメールにも送ります。'],
] as const;

type Settings = Pick<UserProfileRecord, (typeof options)[number][0]>;

export function FavoriteNotifications() {
    const { token } = useAuth();
    const { showSuccess, showError } = useToast();
    const { data, setData, failed, retry } = useFavoritesData<Settings | null>('/me/user-profile');
    const [saving, setSaving] = useState(false);

    if (failed) return <ListLoadError retry={retry} />;
    if (data === undefined) return <p role="status">通知設定を読み込み中…</p>;

    const settings: Settings = {
        favorite_notify_online: data?.favorite_notify_online ?? true,
        favorite_notify_availability: data?.favorite_notify_availability ?? true,
        favorite_email_notifications_enabled: data?.favorite_email_notifications_enabled ?? true,
    };

    async function update(next: Settings) {
        if (!token || saving) return;
        setSaving(true);
        try {
            const payload = await apiRequest<ApiEnvelope<Settings>>('/me/user-profile/favorite-notifications', {
                method: 'PATCH',
                token,
                body: next,
            });
            setData(unwrapData(payload));
            showSuccess('通知設定を保存しました。');
        } catch (error) {
            showError(error instanceof ApiError ? error.message : '通知設定の保存に失敗しました。');
        } finally {
            setSaving(false);
        }
    }

    return (
        <section aria-busy={saving} className="rounded-2xl border border-slate-200 bg-white px-4 pt-4 pb-1">
            <h2 className="font-bold">お気に入りの通知設定</h2>
            <div className="divide-y divide-slate-100">
                {options.map(([key, label, description]) => (
                    <label key={key} className="flex cursor-pointer items-center justify-between gap-3 py-3">
                        <span>
                            <span className="block font-semibold">{label}</span>
                            <span className="mt-1 block text-xs leading-5 text-slate-600">{description}</span>
                        </span>
                        <span className="relative inline-flex shrink-0">
                            <input
                                type="checkbox"
                                role="switch"
                                aria-label={label}
                                checked={settings[key]}
                                disabled={saving}
                                onChange={(event) => void update({ ...settings, [key]: event.target.checked })}
                                className="peer sr-only"
                            />
                            <span className="h-7 w-12 rounded-full bg-slate-300 transition peer-checked:bg-[#946015] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-disabled:opacity-60" />
                            <span className="absolute top-1 left-1 size-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
                        </span>
                    </label>
                ))}
            </div>
        </section>
    );
}
