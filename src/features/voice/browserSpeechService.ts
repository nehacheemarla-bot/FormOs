export type SpeechDeliveryLifecycleState =
  | 'queued'
  | 'playing'
  | 'completed'
  | 'interrupted'
  | 'failed'
  | 'disabled';

export interface SpeechSynthResult {
  supported: boolean;
  started: boolean;
  initialState: SpeechDeliveryLifecycleState;
}

/**
 * Browser Web Speech API wrapper used both as a deterministic spoken coaching fallback when
 * Gemini Live is disconnected and for manual feedback history replay without duplicating logs.
 */
export function isBrowserSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

export function stopBrowserSpeech(): void {
  if (!isBrowserSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore browser speech cancel edge errors.
  }
}

export function speakBrowserUtterance(
  text: string,
  callbacks: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: () => void;
  } = {},
): SpeechSynthResult {
  if (!isBrowserSpeechSupported() || !text.trim()) {
    return { supported: false, started: false, initialState: 'disabled' };
  }

  try {
    // Prevent overlapping cues cleanly
    window.speechSynthesis.cancel();
    const utterance = new window.SpeechSynthesisUtterance(text.trim());
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    utterance.onstart = () => callbacks.onStart?.();
    utterance.onend = () => callbacks.onEnd?.();
    utterance.onerror = () => callbacks.onError?.();
    window.speechSynthesis.speak(utterance);
    return { supported: true, started: true, initialState: 'playing' };
  } catch {
    callbacks.onError?.();
    return { supported: true, started: false, initialState: 'failed' };
  }
}
