import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COMPRESS_MAX_SIDE, COMPRESS_QUALITY, compressImage } from './compressImage';

interface FakeCanvas {
  width: number;
  height: number;
  getContext: ReturnType<typeof vi.fn>;
  toBlob: ReturnType<typeof vi.fn>;
}

const state: {
  sources: string[];
  revoked: string[];
  canvases: FakeCanvas[];
  drawCalls: Array<{ width: number; height: number }>;
  fillCalls: Array<{ fillStyle: unknown; rect: number[] }>;
  blobQuality: Array<number | undefined>;
  imageError: boolean;
  imageWidth: number;
  imageHeight: number;
} = {
  sources: [],
  revoked: [],
  canvases: [],
  drawCalls: [],
  fillCalls: [],
  blobQuality: [],
  imageError: false,
  imageWidth: 2000,
  imageHeight: 1500,
};

class FakeImage {
  naturalWidth = 0;
  naturalHeight = 0;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;

  set src(value: string) {
    state.sources.push(value);
    queueMicrotask(() => {
      if (state.imageError) {
        this.onerror?.();
        return;
      }
      this.naturalWidth = state.imageWidth;
      this.naturalHeight = state.imageHeight;
      this.onload?.();
    });
  }
}

function makeCanvas(): FakeCanvas {
  const context = {
    fillStyle: '' as unknown,
    fillRect: vi.fn((x: number, y: number, width: number, height: number) => {
      state.fillCalls.push({ fillStyle: context.fillStyle, rect: [x, y, width, height] });
    }),
    drawImage: vi.fn((_image: unknown, _x: number, _y: number, width: number, height: number) => {
      state.drawCalls.push({ width, height });
    }),
  };

  const canvas: FakeCanvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => context),
    toBlob: vi.fn((callback: (blob: Blob | null) => void, type?: string, quality?: number) => {
      expect(type).toBe('image/jpeg');
      state.blobQuality.push(quality);
      callback(new Blob(['jpeg-bytes'], { type: 'image/jpeg' }));
    }),
  };

  state.canvases.push(canvas);
  return canvas;
}

beforeEach(() => {
  state.sources = [];
  state.revoked = [];
  state.canvases = [];
  state.drawCalls = [];
  state.fillCalls = [];
  state.blobQuality = [];
  state.imageError = false;
  state.imageWidth = 2000;
  state.imageHeight = 1500;

  vi.stubGlobal('Image', FakeImage);
  vi.stubGlobal('document', { createElement: vi.fn(() => makeCanvas()) });
  vi.stubGlobal('URL', {
    ...URL,
    createObjectURL: vi.fn(() => {
      const url = `blob:test-${state.sources.length + 1}`;
      return url;
    }),
    revokeObjectURL: vi.fn((url: string) => {
      state.revoked.push(url);
    }),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('compressImage (T9.1)', () => {
  it('сжимает 2000×1500 до 1280×960 JPEG q=0.8 на белом фоне и освобождает object URL', async () => {
    const input = new File(['source'], 'photo.png', { type: 'image/png' });
    const result = await compressImage(input);

    expect(COMPRESS_MAX_SIDE).toBe(1280);
    expect(COMPRESS_QUALITY).toBe(0.8);
    expect(state.canvases).toHaveLength(1);
    expect(state.canvases[0]?.width).toBe(1280);
    expect(state.canvases[0]?.height).toBe(960);
    expect(state.fillCalls).toEqual([{ fillStyle: '#ffffff', rect: [0, 0, 1280, 960] }]);
    expect(state.drawCalls).toEqual([{ width: 1280, height: 960 }]);
    expect(state.blobQuality).toEqual([0.8]);
    expect(result.name).toBe('photo.jpg');
    expect(result.type).toBe('image/jpeg');
    expect(await result.text()).toBe('jpeg-bytes');
    expect(state.revoked).toEqual(['blob:test-1']);
  });

  it('не увеличивает маленькое изображение', async () => {
    state.imageWidth = 400;
    state.imageHeight = 300;

    const result = await compressImage(new File(['small'], 'small.webp', { type: 'image/webp' }));

    expect(state.canvases[0]?.width).toBe(400);
    expect(state.canvases[0]?.height).toBe(300);
    expect(result.type).toBe('image/jpeg');
  });

  it('масштабирует портретное изображение по большей стороне', async () => {
    state.imageWidth = 1000;
    state.imageHeight = 2000;

    await compressImage(new File(['tall'], 'tall.jpg', { type: 'image/jpeg' }));

    expect(state.canvases[0]?.width).toBe(640);
    expect(state.canvases[0]?.height).toBe(1280);
  });

  it('поддерживает пользовательские maxSide и quality', async () => {
    await compressImage(new File(['x'], 'x.jpg', { type: 'image/jpeg' }), 640, 0.5);

    expect(state.canvases[0]?.width).toBe(640);
    expect(state.canvases[0]?.height).toBe(480);
    expect(state.blobQuality).toEqual([0.5]);
  });

  it('отклоняет повреждённое изображение и освобождает object URL', async () => {
    state.imageError = true;

    await expect(
      compressImage(new File(['bad'], 'bad.jpg', { type: 'image/jpeg' })),
    ).rejects.toThrow('Не удалось прочитать изображение');
    expect(state.revoked).toEqual(['blob:test-1']);
  });

  it('отклоняет изображение с нулевыми размерами', async () => {
    state.imageWidth = 0;
    state.imageHeight = 0;

    await expect(
      compressImage(new File(['empty'], 'empty.jpg', { type: 'image/jpeg' })),
    ).rejects.toThrow('Некорректный размер изображения');
    expect(state.revoked).toEqual(['blob:test-1']);
  });
});
