<?php

namespace App\Services\Support;

use App\Models\AppNotification;
use App\Models\SupportTicket;
use App\Models\SupportTicketMessage;
use App\Services\Notifications\NotificationInbox;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class SupportReadService
{
    public function __construct(private readonly NotificationInbox $inbox) {}

    public function markVisible(Request $request, SupportTicket $ticket, string $role): void
    {
        $ids = $request->validate([
            'message_ids' => ['required', 'array', 'min:1', 'max:100'],
            'message_ids.*' => ['required', 'integer', 'distinct', 'min:1'],
        ])['message_ids'];
        $admin = $role === 'admin';
        $column = $admin ? 'read_by_admin_at' : 'read_by_user_at';

        DB::transaction(function () use ($request, $ticket, $ids, $role, $admin, $column): void {
            $received = SupportTicketMessage::query()->where('support_ticket_id', $ticket->id)
                ->where('sender_role', $admin ? '!=' : '=', SupportTicketMessage::SENDER_ADMIN)
                ->whereIn('id', $ids);
            abort_unless((clone $received)->count() === count($ids), 404);
            $received->whereNull($column)->update([$column => now()]);

            $this->inbox->scoped($request->user()->id, $role)
                ->whereIn('notification_type', ['support_ticket_created', 'support_ticket_message_received'])
                ->where('data_json->support_ticket_public_id', $ticket->public_id)
                ->whereIn('data_json->support_ticket_message_id', array_map('intval', $ids))
                ->whereNull('read_at')
                ->update(['read_at' => now(), 'status' => AppNotification::STATUS_READ]);
        });
    }
}
