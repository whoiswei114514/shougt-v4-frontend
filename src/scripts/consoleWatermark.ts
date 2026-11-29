import { installAdminWatermark } from './adminWatermark';
import { createSegmentedSvgNode, type SegmentedSvgOptions, type TwoLayerPayload } from './segmentedWatermarkSvg';
import type { WatermarkController } from './adminWatermark';

let controller: WatermarkController | undefined;
const readCookie = (name: string) =>
  document.cookie.split('; ').find(part => part.startsWith(name + '='))?.split('=')[1] || '';

(window as any).ShouConsoleWatermark = {
  start(marker: string, actor: string) {
    controller?.();
    controller = installAdminWatermark(marker, actor, document.body, {
      async loadFrame() {
        const response = await fetch('/api/watermark/frame', {credentials: 'same-origin', cache: 'no-store'});
        if (!response.ok) throw new Error('管理水印刷新失败');
        return response.json();
      },
      onTamper(detail) {
        const page = document.querySelector<HTMLElement>('#workspace nav button.selected')?.dataset.page || '';
        void fetch('/api/watermark/tamper', {
          method: 'POST',
          credentials: 'same-origin',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            'X-Shou-CSRF': readCookie('__Host-shou_csrf'),
          },
          body: JSON.stringify({reasons: detail.reasons, page}),
        }).catch(() => {});
      },
    });
  },
  stop: () => controller?.(),
  refresh: () => controller?.refresh(),
  capture: () => controller?.capture(),
  createFieldSvg(layerPayload: TwoLayerPayload | null | undefined, fallbackText: string | number | null | undefined, options?: SegmentedSvgOptions) {
    return createSegmentedSvgNode(layerPayload, fallbackText, options);
  },
};
