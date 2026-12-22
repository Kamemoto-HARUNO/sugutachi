import { useEffect, useRef, useState } from 'react';
import type { DmMessage, DmThread, MessageRole } from '../../lib/directMessages';
import { formatJstDateTime } from '../../lib/datetime';
import { ReportForm } from './ReportForm';
import { ReportParty } from './ReportUi';

export function DmReportDialog({
    role,
    thread,
    message,
    onClose,
}: {
    role: MessageRole;
    thread: DmThread;
    message: DmMessage | 'thread';
    onClose: () => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        const node = dialog.current!;
        node.showModal();
        return () => node.close();
    }, []);
    return (
        <dialog
            ref={dialog}
            aria-label="DMの通報"
            onCancel={(e) => {
                e.preventDefault();
                if (!busy) onClose();
            }}
            className="m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-md overflow-auto overscroll-contain rounded-2xl bg-white p-4 text-sm text-slate-900 backdrop:bg-black/50 sm:p-5"
        >
            <div className="mb-4 border-b border-slate-200 pb-3">
                <ReportParty person={thread.counterparty} blocked={thread.blocked_by_me}>
                    {message === 'thread'
                        ? 'DMのやり取り'
                        : formatJstDateTime(message.sent_at) +
                          (message.message_type === 'image' ? ' の画像' : ' のメッセージ')}
                </ReportParty>
            </div>
            <ReportForm
                role={role}
                target={{
                    kind: 'dm',
                    threadId: thread.public_id,
                    messageId: message === 'thread' ? undefined : message.public_id,
                }}
                onBusy={setBusy}
            />
            <button
                type="button"
                className="mt-2 min-h-11 w-full font-semibold text-slate-600"
                disabled={busy}
                onClick={onClose}
            >
                DMに戻る
            </button>
        </dialog>
    );
}
