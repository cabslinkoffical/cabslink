/**
 * Permanent CDN copies of the vehicle photos admins uploaded to private
 * storage. Signed storage links expire, so public pages swap a known photo for
 * its permanent copy; an unknown (newly uploaded) photo keeps its original link.
 */
const PERMANENT_VEHICLE_IMAGES: Record<string, string> = {
  "media/fleet/cab-1789118607362-ts3m.webp": "/__l5e/assets-v1/78d3de18-ae00-40ce-b7ed-8c70fe2a0c5f/vehicle-cab-1789118607362-ts3m.webp",
  "media/fleet/cabs-1789118569733-5ziq.webp": "/__l5e/assets-v1/5521e3a8-be5f-489d-96bf-1bda08f51c38/vehicle-cabs-1789118569733-5ziq.webp",
  "media/fleet/cabs-1791352478307-8zvq.webp": "/__l5e/assets-v1/7d4495bb-25f5-4ef9-9328-ed608bbf79e0/vehicle-cabs-1791352478307-8zvq.webp",
  "media/optimized/119e601a-14a1-4a46-86bc-55827cab9e1e/estate-car-1786793556638.webp": "/__l5e/assets-v1/bd9e5526-ffe7-4bfd-bdfd-a01d6d0b203a/vehicle-estate-car-1786793556638.webp",
  "media/optimized/5453a5d7-8b08-4039-8461-42ecbc0f14d8/standard-saloon-1786793345411.webp": "/__l5e/assets-v1/3a0e48ee-c3c9-4608-bf9d-f7c71b777aea/vehicle-standard-saloon-1786793345411.webp",
  "media/optimized/5bbe5792-af2d-4fdc-82c6-be07930ad21e/standard-mpv-1786798644229.webp": "/__l5e/assets-v1/8c4f20af-77b5-4c01-97e6-46e7be75da0d/vehicle-standard-mpv-1786798644229.webp",
  "media/optimized/b588d8f1-e52b-41b1-b3b3-e7966c2475ea/wheelchair-accessible-1786794757784.webp": "/__l5e/assets-v1/74d07184-e700-4230-8b0f-516153a97662/vehicle-wheelchair-accessible-1786794757784.webp",
  "media/optimized/ce122c8f-b6d7-448a-9188-4785158c9aec/electric-saloon-1786795148295.webp": "/__l5e/assets-v1/57e8f73d-cbcb-460e-93a0-732f0aa33e70/vehicle-electric-saloon-1786795148295.webp",
  "media/optimized/d044e379-c9dc-4437-aca5-e7cf91aa2a78/electric-mpv-1786795471894.webp": "/__l5e/assets-v1/44b31384-f90c-49f9-9d3f-2a902f3ac3b5/vehicle-electric-mpv-1786795471894.webp",
  "vehicle-images/5e46dfe9-ec6a-4cd5-b1e7-5f9f870704ea.webp": "/__l5e/assets-v1/136f52cd-3727-408d-ac19-3b9738c70eec/vehicle-5e46dfe9-ec6a-4cd5-b1e7-5f9f870704ea.webp",
  "vehicle-images/bb153b9a-e33d-4513-b716-80b97a120299.webp": "/__l5e/assets-v1/577db1b7-4daa-49eb-97f7-d65aab3f4c72/vehicle-bb153b9a-e33d-4513-b716-80b97a120299.webp",
};

export function permanentVehicleImage(url: string | null | undefined): string | null {
  if (!url) return url ?? null;
  const m = /\/storage\/v1\/object\/(?:sign|public)\/([^?#]+)/.exec(url);
  const key = m?.[1] ? decodeURIComponent(m[1]) : null;
  return (key && PERMANENT_VEHICLE_IMAGES[key]) || url;
}
