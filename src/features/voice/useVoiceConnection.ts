import { useVoiceRuntime, type VoiceRuntimeValue } from '../../app/AppRuntimeProvider';

/**
 * Compatibility facade preserving existing `useVoiceConnection()` consumers
 * while delegating exclusively to the singleton AppRuntimeProvider voice runtime.
 */
export function useVoiceConnection(): VoiceRuntimeValue {
  return useVoiceRuntime();
}
