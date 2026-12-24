<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('blog_daily_metrics', function (Blueprint $table): void {
            $table->foreignId('blog_post_id')->constrained()->cascadeOnDelete();
            $table->date('visit_date');
            $table->string('source', 12);
            $table->string('event', 24);
            $table->string('destination', 20)->default('');
            $table->string('placement', 12)->default('');
            $table->unsignedBigInteger('hits')->default(0);
            $table->primary(['blog_post_id', 'visit_date', 'source', 'event', 'destination', 'placement'], 'blog_metrics_key');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('blog_daily_metrics');
    }
};
