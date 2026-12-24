/**
 * Synthesised GPWS voice using the browser's speech engine. Falls back to a
 * tone (via `onUnavailable`) when no voice is installed.
 */
export class GpwsVoice {
  private voice: SpeechSynthesisVoice | null = null;
  private readonly synth: SpeechSynthesis | null;
  muted = false;

  constructor(private readonly onUnavailable: (urgent: boolean) => void) {
    this.synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
    if (this.synth) {
      const pick = () => {
        const voices = this.synth!.getVoices();
        const english = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
        // Prefer a male, US voice: closest to the classic GPWS sound.
        this.voice =
          english.find((v) => /male|david|alex|daniel|fred/i.test(v.name) && !/female/i.test(v.name)) ??
          english.find((v) => v.lang === 'en-US') ??
          english[0] ??
          null;
      };
      pick();
      this.synth.addEventListener?.('voiceschanged', pick);
    }
  }

  speak(text: string, urgent: boolean): void {
    if (this.muted) return;
    if (!this.synth || !this.voice) {
      this.onUnavailable(urgent);
      return;
    }
    // Callouts must be on time: drop anything still queued.
    if (urgent || this.synth.pending || this.synth.speaking) this.synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = this.voice;
    u.rate = 1.15;
    u.pitch = 0.85;
    u.volume = 1;
    this.synth.speak(u);
  }

  cancel(): void {
    this.synth?.cancel();
  }
}
