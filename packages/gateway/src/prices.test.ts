import { describe, expect, it } from 'vitest';
import { priceKey, registryPrice, registryRate } from './prices';
import { MODELS, findModel } from './registry';
import type { GatewayInput, ImageToVideoInput, Resolution } from './types';

const model = (id: string) => {
  const found = findModel(MODELS, id);
  if (!found) throw new Error(id);
  return found;
};
const shot = (resolution: Resolution, withAudio: boolean, durationS = 5): ImageToVideoInput => ({
  prompt: 'x',
  imageUrl: 'https://media.example/a.png',
  durationS,
  resolution,
  withAudio,
});

describe('our price list, by resolution and audio', () => {
  it.each<[string, Resolution, boolean, number | undefined]>([
    // Higgsfield's own rate texts (Staging price check, 14 December 2026)
    ['hf-seedance-2.5-i2v', '480p', true, 0.1177],
    ['hf-seedance-2.5-i2v', '720p', true, 0.2647],
    ['hf-seedance-2.5-i2v', '720p', false, 0.2647],
    ['hf-seedance-2.5-i2v', '1080p', true, 0.6518],
    ['hf-kling-3.0-std-i2v', '720p', true, 0.1071],
    ['hf-kling-3.0-std-i2v', '720p', false, 0.0714],
    ['hf-kling-3.0-std-i2v', '480p', true, undefined],
    ['hf-kling-3.0-std-i2v', '1080p', false, undefined],
    ['hf-wan-3.0-i2v', '480p', true, 0.0375],
    ['hf-wan-3.0-i2v', '720p', true, 0.075],
    ['hf-wan-3.0-i2v', '1080p', false, 0.15],
    // fal's pages
    ['fal-seedance-2.5-i2v', '480p', true, 0.2205],
    ['fal-seedance-2.5-i2v', '720p', true, 0.473],
    ['fal-seedance-2.5-i2v', '1080p', true, undefined],
    ['fal-wan-3.0-i2v', '720p', true, 0.15],
    ['fal-wan-3.0-i2v', '480p', true, undefined],
  ])('%s at %s, audio %s: %s USD a second', (id, resolution, audio, rate) => {
    expect(registryRate(model(id), shot(resolution, audio))).toBe(rate);
  });

  it('prices a whole request: rate × seconds, to a millionth of a dollar', () => {
    expect(registryPrice(model('hf-seedance-2.5-i2v'), shot('720p', true, 15))).toBe(3.9705);
    expect(registryPrice(model('hf-kling-3.0-std-i2v'), shot('720p', false, 4))).toBe(0.2856);
    expect(registryPrice(model('hf-kling-3.0-std-i2v'), shot('480p', true, 4))).toBeUndefined();
  });

  it('prices an image by its resolution, and an upscale by its target', () => {
    const soul = model('hf-soul-2');
    expect(registryPrice(soul, { prompt: 'x', resolution: '720p' })).toBe(0.0032);
    expect(registryPrice(soul, { prompt: 'x', resolution: '1080p' })).toBeUndefined();
    const upscale: GatewayInput = {
      videoUrl: 'https://v',
      durationS: 15,
      targetResolution: '720p',
    };
    expect(priceKey(upscale)).toEqual({ resolution: '720p' });
    expect(registryPrice(model('fal-topaz-upscale'), upscale)).toBe(0.15);
  });

  it('never has two rows for the same input, in any model', () => {
    const inputs: GatewayInput[] = [];
    for (const resolution of ['480p', '720p', '1080p'] as const) {
      for (const withAudio of [true, false]) inputs.push(shot(resolution, withAudio));
      inputs.push({ prompt: 'x', resolution });
    }
    inputs.push({ prompt: 'x' });
    for (const m of MODELS) {
      for (const input of inputs) {
        const key = priceKey(input);
        const matching = m.prices.filter(
          (row) =>
            (row.resolution === undefined || row.resolution === key.resolution) &&
            (row.audio === undefined || row.audio === key.audio),
        );
        expect(matching.length, `${m.id} ${JSON.stringify(key)}`).toBeLessThanOrEqual(1);
      }
      expect(m.pricesFrom.length, m.id).toBeGreaterThan(5);
    }
  });
});
