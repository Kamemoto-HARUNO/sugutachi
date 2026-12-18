<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class ServiceAreaResource extends JsonResource
{
    // Municipality names from the Digital Agency Address Base Registry, via Geolonia.
    // https://github.com/geolonia/japanese-addresses-v2 (ja.json, names only, without coordinates).
    public function toArray(Request $request): array
    {
        // Both fields are free text. Older forms even suggested "新宿区新宿" for city.
        // Return only known administrative names, never a substring supplied by the user.
        static $areas;
        $areas ??= json_decode(file_get_contents(resource_path('data/jp-municipalities.json')), true, flags: JSON_THROW_ON_ERROR);

        $prefecture = null;
        $city = null;
        $prefectureInput = trim((string) $this->prefecture);
        $cityInput = preg_replace('/[\s　]+/u', '', (string) $this->city);

        foreach ($areas as $name => $area) {
            if (str_starts_with($prefectureInput, $name) || str_starts_with($cityInput, $name)) {
                $prefecture = $name;
                if (str_starts_with($cityInput, $name)) {
                    $cityInput = substr($cityInput, strlen($name));
                }
                break;
            }
            if ($prefectureInput === $area['roman']) {
                $prefecture = $area['roman'];
                break;
            }
        }

        // Match the longest known name so that 福岡市中央区 takes precedence over 福岡市.
        foreach ($areas as $name => $area) {
            if ($cityInput === '') {
                break;
            }
            if ($prefecture !== null && $prefecture !== $name && $prefecture !== $area['roman']) {
                continue;
            }
            foreach ($area['cities'] as $candidate) {
                if ($city !== null && mb_strlen($candidate) <= mb_strlen($city)) {
                    break;
                }
                if ($cityInput === $candidate || (str_starts_with($cityInput, $candidate) && preg_match('/[市区町村]$/u', $candidate))) {
                    $city = $candidate;
                    break;
                }
            }
        }

        return ['prefecture' => $prefecture, 'city' => $city];
    }
}
