import { AppState } from 'react-native';

import { useSettingsStore } from '@/state/settingsStore';

interface FakeSource {
  buffer: unknown;
  connect: jest.Mock;
  start: jest.Mock;
}

interface FakeContext {
  state: string;
  destination: object;
  decodeAudioData: jest.Mock;
  createBufferSource: jest.Mock;
  resume: jest.Mock;
  suspend: jest.Mock;
  close: jest.Mock;
  sources: FakeSource[];
}

const contexts: FakeContext[] = [];

jest.mock('react-native-audio-api', () => ({
  AudioContext: jest.fn(() => {
    const ctx: FakeContext = {
      state: 'suspended',
      destination: {},
      sources: [],
      // Each decoded buffer records the asset it came from.
      decodeAudioData: jest.fn((asset: unknown) => Promise.resolve({ asset })),
      createBufferSource: jest.fn(() => {
        const source: FakeSource = { buffer: null, connect: jest.fn(), start: jest.fn() };
        ctx.sources.push(source);
        return source;
      }),
      resume: jest.fn(() => {
        ctx.state = 'running';
        return Promise.resolve();
      }),
      suspend: jest.fn(() => {
        ctx.state = 'suspended';
        return Promise.resolve();
      }),
      close: jest.fn(() => {
        ctx.state = 'closed';
        return Promise.resolve();
      }),
    };
    contexts.push(ctx);
    return ctx;
  }),
}));

// eslint-disable-next-line import/first
import { initAudio, pauseAll, play, resumeAll, shutdownAudio, SOUND_NAMES } from '@/services/audio';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const current = (): FakeContext => contexts.at(-1)!;
const appStateListener = (): ((state: string) => void) =>
  (AppState.addEventListener as jest.Mock).mock.calls.at(-1)?.[1] as (state: string) => void;

beforeEach(async () => {
  shutdownAudio();
  contexts.length = 0;
  jest.spyOn(AppState, 'addEventListener');
  (AppState as { currentState: string }).currentState = 'active';
  useSettingsStore.setState({ sound: true });
  await initAudio();
  await flush();
});

afterAll(() => shutdownAudio());

describe('audio', () => {
  it('creates one media context and decodes all 8 effects once, then starts the output', () => {
    expect(contexts).toHaveLength(1);
    const ctx = current();
    expect(ctx.decodeAudioData).toHaveBeenCalledTimes(SOUND_NAMES.length);
    expect(SOUND_NAMES).toHaveLength(8);
    expect(ctx.resume).toHaveBeenCalled();
    expect(ctx.state).toBe('running');
  });

  it('is idempotent: a second init reuses the context and buffers', async () => {
    await initAudio();
    expect(contexts).toHaveLength(1);
    expect(current().decodeAudioData).toHaveBeenCalledTimes(SOUND_NAMES.length);
  });

  it('plays an effect on a new buffer source with that effect’s buffer', () => {
    const ctx = current();
    const pourAsset = ctx.decodeAudioData.mock.calls[SOUND_NAMES.indexOf('pour')]![0] as unknown;
    play('pour');
    play('pour');
    expect(ctx.sources).toHaveLength(2);
    const source = ctx.sources[0]!;
    expect(source.buffer).toEqual({ asset: pourAsset });
    expect(source.connect).toHaveBeenCalledWith(ctx.destination);
    expect(source.start).toHaveBeenCalledTimes(1);
  });

  it('plays nothing when sound is off', () => {
    useSettingsStore.setState({ sound: false });
    play('tap');
    expect(current().sources).toHaveLength(0);
  });

  it('plays nothing before the effects are decoded', () => {
    shutdownAudio();
    contexts.length = 0;
    void initAudio();
    play('tap');
    expect(current().sources).toHaveLength(0);
  });

  it('never throws when a play fails', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    current().createBufferSource.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    expect(() => play('win')).not.toThrow();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('suspends and mutes around a full-screen ad, and sounds at once after it', async () => {
    const ctx = current();
    pauseAll();
    await flush();
    expect(ctx.suspend).toHaveBeenCalledTimes(1);
    expect(ctx.state).toBe('suspended');
    play('pour');
    expect(ctx.sources).toHaveLength(0);
    resumeAll();
    play('pour');
    expect(ctx.sources).toHaveLength(1);
    await flush();
    expect(ctx.state).toBe('running');
    expect(contexts).toHaveLength(1);
  });

  it('suspends in the background and resumes on active', async () => {
    const ctx = current();
    appStateListener()('background');
    await flush();
    expect(ctx.state).toBe('suspended');
    play('tap');
    expect(ctx.sources).toHaveLength(0);
    appStateListener()('active');
    await flush();
    expect(ctx.state).toBe('running');
    play('tap');
    expect(ctx.sources).toHaveLength(1);
  });

  it('does not resume on active while an ad is up; resumeAll does', async () => {
    const ctx = current();
    pauseAll();
    appStateListener()('background');
    appStateListener()('active');
    await flush();
    expect(ctx.state).toBe('suspended');
    play('pour');
    expect(ctx.sources).toHaveLength(0);
    resumeAll();
    await flush();
    expect(ctx.state).toBe('running');
    play('pour');
    expect(ctx.sources).toHaveLength(1);
  });

  it('resumeAll waits for active when the app is still reported as background', async () => {
    const ctx = current();
    pauseAll();
    appStateListener()('background');
    (AppState as { currentState: string }).currentState = 'background';
    resumeAll();
    await flush();
    expect(ctx.state).toBe('suspended');
    (AppState as { currentState: string }).currentState = 'active';
    appStateListener()('active');
    await flush();
    expect(ctx.state).toBe('running');
  });

  it('closes the context on shutdown and plays nothing after', () => {
    const ctx = current();
    shutdownAudio();
    expect(ctx.close).toHaveBeenCalledTimes(1);
    play('win');
    expect(ctx.sources).toHaveLength(0);
  });
});
