<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        foreach (['direct_messages', 'booking_messages'] as $name) {
            Schema::table($name, function (Blueprint $table) {
                $table->json('reactions')->nullable();
            });
        }
    }

    public function down(): void
    {
        foreach (['direct_messages', 'booking_messages'] as $name) {
            Schema::table($name, function (Blueprint $table) {
                $table->dropColumn('reactions');
            });
        }
    }
};
