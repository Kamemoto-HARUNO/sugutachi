<?php

use Illuminate\Auth\AuthenticationException;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withSchedule(function (Schedule $schedule): void {
        $schedule->command('direct-messages:process')->everyMinute()->withoutOverlapping();
        $schedule->command('direct-messages:process --purge')->dailyAt('03:45')->withoutOverlapping();
        $schedule->command('ledger:release-available')->everyFifteenMinutes();
        $schedule->command('bookings:expire-pending-requests')->everyMinute();
        $schedule->command('bookings:send-start-reminders')->everyMinute();
        $schedule->command('support-steps:send-due')->everyMinute()->withoutOverlapping();
        $schedule->command('bookings:follow-up-completion-confirmations')->everyFifteenMinutes();
        $schedule->command('identity-verifications:purge-files')->dailyAt('03:30');
    })
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->statefulApi();

        // React owns /login. Laravel resolves the guest redirect before rendering the exception.
        $middleware->redirectGuestsTo(fn (Request $request): ?string => $request->is('api/*') ? null : '/login');
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request, Throwable $exception): bool => $request->expectsJson()
                || ($exception instanceof AuthenticationException && $request->is('api/*'))
        );
    })->create();
