<?php

use App\Services\Bookings\BookingAddressSnapshot;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->longText('confirmed_address_encrypted')->nullable();
        });

        $this->backfill();
    }

    public function backfill(): void
    {
        // No prior address history exists. Equal timestamps are ambiguous at second precision.
        DB::table('bookings as b')
            ->join('service_addresses as a', 'a.id', '=', 'b.service_address_id')
            ->select('b.id as booking_id', 'a.*')
            ->whereColumn('a.account_id', 'b.user_account_id')
            ->whereNull('a.deleted_at')
            ->whereNotNull('b.confirmed_at')
            ->whereNull('b.confirmed_address_encrypted')
            ->whereColumn('a.updated_at', '<', 'b.confirmed_at')
            ->chunkById(100, function ($rows) {
                foreach ($rows as $row) {
                    DB::table('bookings')
                        ->where('id', $row->booking_id)
                        ->whereNull('confirmed_address_encrypted')
                        ->update(['confirmed_address_encrypted' => BookingAddressSnapshot::encrypt((array) $row)]);
                }
            }, 'b.id', 'booking_id');
    }

    public function down(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->dropColumn('confirmed_address_encrypted');
        });
    }
};
