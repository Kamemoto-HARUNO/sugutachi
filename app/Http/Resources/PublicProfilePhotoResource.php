<?php

namespace App\Http\Resources;

use App\Models\ProfilePhoto;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class PublicProfilePhotoResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'sort_order' => data_get($this->resource, 'sort_order'),
            'url' => $this->resource instanceof ProfilePhoto
                ? "/api/profile-photos/{$this->resource->id}/file"
                : data_get($this->resource, 'url'),
        ];
    }
}
