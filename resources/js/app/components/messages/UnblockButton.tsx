import { useRef, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';
import { apiRequest } from '../../lib/api';
import { dmChanged, type MessageRole } from '../../lib/directMessages';

type Target = { scope: 'role'; relationshipId: string } | { scope: 'legacy'; id: number; onRemoved: () => void };

export function UnblockButton({ role, target, label }: { role: MessageRole; target: Target; label: string }) {
    const { token } = useAuth();
    const { showSuccess } = useToast();
    const dialog = useRef<HTMLDialogElement>(null);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const mode = role === 'user' ? '利用者' : 'タチキャスト';
    const legacy = target.scope === 'legacy';

    async function remove() {
        if (!token || busy) return;
        setBusy(true);
        setFailed(false);
        try {
            const path = legacy
                ? '/accounts/blocks/' + target.id
                : '/' + role + '/relationships/' + target.relationshipId + '/block';
            await apiRequest(path, { token, method: 'DELETE' });
            dialog.current?.close();
            if (legacy) {
                target.onRemoved();
                dmChanged();
            } else {
                dmChanged({ role, relationshipId: target.relationshipId, blockedByMe: false });
            }
            showSuccess(legacy ? '両モード共通のブロックを解除しました。' : mode + 'モードのブロックを解除しました。');
        } catch {
            setFailed(true);
        } finally {
            setBusy(false);
        }
    }

    return (
        <>
            <button
                type="button"
                className="min-h-11 shrink-0 rounded-full border border-slate-300 px-4 text-[13px] font-semibold text-slate-700 hover:bg-slate-50"
                aria-label={label + 'のブロックを解除'}
                onClick={() => {
                    setFailed(false);
                    dialog.current?.showModal();
                }}
            >
                解除
            </button>
            <dialog
                ref={dialog}
                aria-label="ブロック解除の確認"
                onCancel={(e) => {
                    if (busy) e.preventDefault();
                }}
                className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl bg-white p-5 text-left text-sm text-slate-900 backdrop:bg-black/50"
            >
                <p className="mb-1 text-xs font-semibold text-slate-600">
                    {legacy ? '両モード共通の設定' : mode + 'モード'}
                </p>
                <h2 className="text-lg font-bold">ブロックを解除しますか？</h2>
                <p className="my-3 rounded-xl bg-slate-50 p-3 font-semibold [overflow-wrap:anywhere]">{label}</p>
                <p className="leading-6">
                    {legacy
                        ? '両モードでこの設定を解除します。モードごとに設定したブロックは残ります。'
                        : mode + 'モードでのみ解除します。両モード共通のブロックは残ります。'}
                </p>
                <p className="mt-2 text-[13px] leading-5 text-slate-600">
                    ほかに制限がなければ、DMや新規予約が可能になり、通知設定に応じて空き枠やオンライン受付開始の通知が再開します。キャンセル済みの予約は元に戻りません。
                </p>
                {failed && (
                    <p role="alert" className="mt-3 text-rose-800">
                        解除できませんでした。一覧を再読み込みしてからお試しください。
                    </p>
                )}
                <div className="mt-5 grid grid-cols-2 gap-2 font-semibold">
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => dialog.current?.close()}
                        className="min-h-11 rounded-full border border-slate-300"
                    >
                        キャンセル
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => void remove()}
                        className={
                            'min-h-11 rounded-full text-white disabled:opacity-60 ' +
                            (role === 'user' ? 'bg-[#815721]' : 'bg-[#21664e]')
                        }
                    >
                        {busy ? '解除中…' : '解除する'}
                    </button>
                </div>
            </dialog>
        </>
    );
}
