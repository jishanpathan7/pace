import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { saveSubtitlesEnabled } from '@/lib/subtitles/enabled';
import type { SubsResponse } from '@/lib/subtitles/messages';
import { registerSubtitlesRelay } from '@/lib/subtitles/relay';

/** The background relay with a fake offscreen API; `ask` sends a tab's warm-up request. */
function setup() {
  fakeBrowser.reset();
  let open = false;
  const offscreen = {
    hasDocument: vi.fn(async () => open),
    createDocument: vi.fn(async () => {
      open = true;
    }),
    closeDocument: vi.fn(async () => {
      open = false;
    }),
  };
  Object.assign(fakeBrowser.offscreen, offscreen);
  // The offscreen document's answer (typed as void by the browser API; it is any message).
  const ready: SubsResponse = { ok: true, ready: true, device: 'wasm' };
  const forward = vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue(ready as never);
  // A tab's sender; the relay only reads tab.id.
  const sender = { tab: { id: 7 } } as never;
  registerSubtitlesRelay();
  const ask = () =>
    new Promise<SubsResponse>((resolve) => {
      void fakeBrowser.runtime.onMessage.trigger({ type: 'subs:warmup', model: 'base' }, sender, resolve);
    });
  return { offscreen, forward, ask, isOpen: () => open };
}

afterEach(() => vi.restoreAllMocks());

describe('subtitles relay (background)', () => {
  it('refuses requests while subtitles are off, and never loads the model', async () => {
    const { offscreen, forward, ask } = setup();
    const res = await ask();
    expect(res).toEqual({ ok: false, error: 'Error: Subtitles are off' });
    expect(offscreen.createDocument).not.toHaveBeenCalled();
    expect(forward).not.toHaveBeenCalled();
  });

  it('when on, opens one offscreen document and forwards requests to it', async () => {
    const { offscreen, forward, ask } = setup();
    await saveSubtitlesEnabled(true);
    expect(await ask()).toEqual({ ok: true, ready: true, device: 'wasm' });
    expect(await ask()).toEqual({ ok: true, ready: true, device: 'wasm' });
    expect(offscreen.createDocument).toHaveBeenCalledTimes(1);
    expect(forward).toHaveBeenCalledWith({ type: 'subs:warmup', model: 'base', target: 'offscreen' });
  });

  it('turning subtitles off closes the document (frees the model memory)', async () => {
    const { offscreen, ask, isOpen } = setup();
    await saveSubtitlesEnabled(true);
    await ask();
    expect(isOpen()).toBe(true);
    await saveSubtitlesEnabled(false);
    await vi.waitFor(() => expect(offscreen.closeDocument).toHaveBeenCalledTimes(1));
    expect(isOpen()).toBe(false);
    // A request that was already on its way is refused and does not reopen it.
    expect((await ask()).ok).toBe(false);
    expect(offscreen.createDocument).toHaveBeenCalledTimes(1);
  });
});
