/**
 * Higgsfield's real answers to POST /estimate/<model-path>, copied exactly from the Staging
 * price check (run 49288059694, 14 December 2026). The answer was the same for 480p and 720p
 * requests, so it does not depend on the request. Tests use these so the price reader keeps
 * working on what Higgsfield actually sends. Test data only: nothing here runs in the app.
 */
export const HIGGSFIELD_ESTIMATE_ANSWERS = {
  'bytedance/seedance-2.5/image-to-video': {
    type: 'description',
    pricing_description:
      'Standard self-serve rates in USD per video second: 480p: $0.1177; 720p: $0.2647; 1080p: $0.6518, 4K: $1.1052. Total price = selected rate × output duration in seconds.',
  },
  'alibaba/wan-3.0/image-to-video': {
    type: 'description',
    pricing_description:
      'Standard self-serve rates in USD per video second: 480p: $0.0375; 720p: $0.0750; 1080p: $0.1500. Total price = selected rate × output duration in seconds.',
  },
  'kling-video/v3.0/std/image-to-video': {
    type: 'description',
    pricing_description:
      'Standard self-serve rates in USD per second of output video at 720p: audio off (sound=off): $0.0714; audio on (sound=on): $0.1071. Total price = selected rate × output duration in seconds. For explicit multi-shot requests, output duration is the sum of the shot durations. Applicable customer discounts are reflected in the pricing API.',
  },
} as const;
