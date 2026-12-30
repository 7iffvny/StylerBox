import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraCapture } from './CameraCapture';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
const drawImage = vi.fn();
const settle = () => act(async () => new Promise((r) => setTimeout(r, 60)));

beforeEach(() => {
  drawImage.mockClear();
  const stop = vi.fn();
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) } });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4);
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(960);
  vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(1280);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as null);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('CameraCapture', () => {
  it('draws the upright picture itself, whole, so Safari turning the video never shows', async () => {
    await act(async () => root.render(createElement(CameraCapture, { onCapture: () => {}, onCancel: () => {} })));
    await settle();
    const preview = host.querySelector('canvas')!;
    expect([preview.width, preview.height]).toEqual([960, 1280]);
    expect(drawImage).toHaveBeenCalledWith(host.querySelector('video'), 0, 0, 960, 1280);
  });
});
