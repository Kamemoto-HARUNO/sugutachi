<?php

namespace App\Services\Bookings;

use App\Models\ServiceAddress;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Crypt;
use JsonException;

final class BookingAddressSnapshot
{
    // Preserve the address resource's original values, including encrypted fields.
    // Encrypt the entire snapshot so labels and precise coordinates are protected too.
    public static function encrypt(array $attributes): string
    {
        $fields = Arr::only($attributes, [
            'public_id', 'label', 'place_type', 'postal_code_encrypted', 'prefecture', 'city',
            'address_line_encrypted', 'building_encrypted', 'access_notes_encrypted',
            'lat', 'lng', 'is_default', 'created_at', 'updated_at',
        ]);

        return Crypt::encryptString(json_encode($fields, JSON_THROW_ON_ERROR));
    }

    public static function restore(?string $snapshot): ?ServiceAddress
    {
        if ($snapshot === null) {
            return null;
        }

        try {
            $fields = json_decode(Crypt::decryptString($snapshot), true, flags: JSON_THROW_ON_ERROR);
        } catch (DecryptException|JsonException) {
            return null;
        }

        return isset($fields['public_id']) ? (new ServiceAddress)->setRawAttributes($fields, true) : null;
    }
}
