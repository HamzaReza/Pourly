/**
 * Sound effects (spec §15) through `react-native-audio-api` (a Web Audio API on Oboe). One
 * `AudioContext` is created at startup and kept for the whole session; every effect is decoded
 * once into an `AudioBuffer`, and `play` starts a fresh buffer source on the shared output, so
 * effects overlap freely and nothing is pooled.
 *
 * Why not `expo-audio` (DECISIONS P12.14): it gives each effect its own ExoPlayer. On a Xiaomi
 * (Android 15) test phone a rewound, paused player reported PLAYING without ever starting its
 * AudioTrack, so the first play of every player was silent and only a play from ENDED rebuilt the
 * track (~200 ms late); released players also leaked their tracks. A single mixed output fed from
 * decoded buffers has none of that.
 *
 * Lifecycle: the context is suspended (never closed) while the app is in the background and while
 * a full-screen ad is up (`pauseAll`/`resumeAll`). An ad is its own Activity, so React Native
 * reports `background`/`active` around it too: an `active` during an ad does not resume, only
 * `resumeAll` does. Only `shutdownAudio` closes the context.
 *
 * The context uses the media output profile and never requests audio focus (no
 * `observeAudioInterruptions`), so effects mix with other apps, follow media volume and ignore
 * the ring/silent switch: only the in-game Sound toggle mutes them (DECISIONS P12.5).
 */
import { AppState, type NativeEventSubscription } from 'react-native';
import { AudioContext, type AudioBuffer } from 'react-native-audio-api';

import { useSettingsStore } from '@/state/settingsStore';
import { logger } from '@/utils/logger';

export type SoundName = 'select' | 'pour' | 'drop' | 'complete' | 'win' | 'error' | 'tap' | 'coin';

export const SOUND_NAMES: readonly SoundName[] = [
  'select',
  'pour',
  'drop',
  'complete',
  'win',
  'error',
  'tap',
  'coin',
];

const SOURCES: Readonly<Record<SoundName, number>> = {
  select: require('../../assets/sounds/select.wav'),
  pour: require('../../assets/sounds/pour.wav'),
  drop: require('../../assets/sounds/drop.wav'),
  complete: require('../../assets/sounds/complete.wav'),
  win: require('../../assets/sounds/win.wav'),
  error: require('../../assets/sounds/error.wav'),
  tap: require('../../assets/sounds/tap.wav'),
  coin: require('../../assets/sounds/coin.wav'),
};

let context: AudioContext | null = null;
let buffers: Partial<Record<SoundName, AudioBuffer>> = {};
let initPromise: Promise<void> | null = null;
let appStateSubscription: NativeEventSubscription | null = null;
/** Set by `pauseAll` while a full-screen ad is up. */
let paused = false;
/** The app is in the background (or an ad Activity covers it). */
let inBackground = false;

/** Transitions run one at a time, so a quick suspend + resume cannot land out of order. */
let transitions: Promise<void> = Promise.resolve();

/** Runs the output while the game is in front and no ad is up; suspends it otherwise. */
const syncOutput = (): void => {
  const ctx = context;
  if (ctx === null) return;
  transitions = transitions.then(async () => {
    // Read the wanted state when the transition runs: earlier queued calls may be stale.
    if (context !== ctx) return;
    // Not skipped when it looks like a no-op: a source's `start()` can resume the context on its
    // own, and repeating a transition is harmless.
    const wanted = paused || inBackground ? 'suspended' : 'running';
    try {
      await (wanted === 'running' ? ctx.resume() : ctx.suspend());
    } catch (error: unknown) {
      logger.warn(`Audio ${wanted} transition failed`, error);
    }
  });
};

const decodeAll = async (ctx: AudioContext): Promise<void> => {
  const results = await Promise.allSettled(
    SOUND_NAMES.map(async (name) => {
      // A `require`d asset: decoded from the Metro URL in dev, and from the APK's raw resource
      // in release builds.
      const buffer = await ctx.decodeAudioData(SOURCES[name]);
      if (context === ctx) buffers[name] = buffer;
    }),
  );
  results.forEach((result, i) => {
    if (result.status === 'rejected') {
      logger.warn(`Sound ${SOUND_NAMES[i]} could not be decoded`, result.reason);
    }
  });
};

/**
 * Creates the audio context, follows the app state and decodes every effect once. Safe to call
 * more than once (later calls return the first call's promise).
 */
export const initAudio = (): Promise<void> => {
  if (initPromise !== null) return initPromise;
  inBackground = AppState.currentState === 'background';
  appStateSubscription = AppState.addEventListener('change', (state) => {
    if (state === 'background') inBackground = true;
    else if (state === 'active') inBackground = false;
    else return;
    syncOutput();
  });
  try {
    context = new AudioContext({ androidOutputProfile: 'media' });
  } catch (error: unknown) {
    logger.warn('Audio context could not be created', error);
    context = null;
  }
  const ctx = context;
  // Start the output now so the first effect is not delayed by opening the stream.
  syncOutput();
  initPromise = ctx === null ? Promise.resolve() : decodeAll(ctx);
  return initPromise;
};

/** Stops following the app state, closes the context and drops the buffers. */
export const shutdownAudio = (): void => {
  appStateSubscription?.remove();
  appStateSubscription = null;
  initPromise = null;
  buffers = {};
  const ctx = context;
  context = null;
  if (ctx !== null && ctx.state !== 'closed') {
    ctx.close().catch((error: unknown) => logger.warn('Audio context close failed', error));
  }
};

/**
 * Plays an effect on a new buffer source. No-op when sound is off, audio is paused or in the
 * background, or the effect is not decoded (yet). Never throws.
 */
export const play = (name: SoundName): void => {
  const ctx = context;
  if (ctx === null || paused || inBackground || !useSettingsStore.getState().sound) return;
  const buffer = buffers[name];
  if (buffer === undefined) return;
  try {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start();
  } catch (error: unknown) {
    logger.warn(`Sound ${name} failed`, error);
  }
};

/** Suspends the output and mutes `play` until `resumeAll` (used around full-screen ads). */
export const pauseAll = (): void => {
  paused = true;
  syncOutput();
};

/**
 * Undoes `pauseAll`. The context and buffers were kept, so the next pour sounds at once (effects
 * cut by the ad are not replayed). The ad's Activity has closed, so the app is in front again even
 * if no `active` event has arrived yet.
 */
export const resumeAll = (): void => {
  paused = false;
  if (AppState.currentState !== 'background') inBackground = false;
  syncOutput();
};
