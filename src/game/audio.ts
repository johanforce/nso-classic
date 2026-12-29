// Authentic Ninja School Online audio controller using assets from HyVong007/NinjaSchool

class NsoAudio {
  private muted = false;
  private bgmAudio: HTMLAudioElement | null = null;
  private currentBgm: string | null = null;
  private sfxCache = new Map<string, HTMLAudioElement>();

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.bgmAudio) {
      this.bgmAudio.muted = m;
      if (!m && this.currentBgm) {
        this.bgmAudio.play().catch(() => {});
      }
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  playBgmForMap(mapId: number): void {
    let file = '/assets/sound/2.mp3'; // Làng Tone
    if (mapId === -1) file = '/assets/sound/0.mp3'; // Login screen
    else if (mapId === 1 || mapId === 2 || mapId === 3 || mapId === 4 || mapId === 5) file = '/assets/sound/10.mp3'; // Hirosaki
    else if (mapId === 27 || mapId === 26 || mapId === 25) file = '/assets/sound/9.mp3'; // Haruna
    else if (mapId === 72) file = '/assets/sound/11.mp3'; // Ookaza

    if (this.currentBgm === file) return;
    this.currentBgm = file;

    if (this.bgmAudio) {
      this.bgmAudio.pause();
      this.bgmAudio = null;
    }

    const audio = new Audio(file);
    audio.loop = true;
    audio.volume = 0.24;
    audio.muted = this.muted;
    this.bgmAudio = audio;
    if (!this.muted) {
      audio.play().catch(() => {});
    }
  }

  unlock(): void {
    if (this.bgmAudio && !this.muted) {
      this.bgmAudio.play().catch(() => {});
    }
  }

  playSfx(kind: 'click' | 'potion' | 'attack' | 'levelup', classId = 0): void {
    if (this.muted) return;
    let file = '/assets/sound/1.mp3';
    if (kind === 'potion') file = '/assets/sound/18.mp3';
    else if (kind === 'attack') {
      const map: Record<number, string> = {
        0: '/assets/sound/19.wav',
        1: '/assets/sound/20.wav',
        2: '/assets/sound/21.wav',
        3: '/assets/sound/22.wav',
        4: '/assets/sound/23.wav',
        5: '/assets/sound/24.wav',
        6: '/assets/sound/25.wav',
      };
      file = map[classId] ?? '/assets/sound/19.wav';
    } else if (kind === 'levelup') {
      file = '/assets/sound/18.mp3';
    }

    try {
      let base = this.sfxCache.get(file);
      if (!base) {
        base = new Audio(file);
        this.sfxCache.set(file, base);
      }
      const clone = base.cloneNode(true) as HTMLAudioElement;
      clone.volume = kind === 'click' ? 0.35 : 0.42;
      clone.play().catch(() => {});
    } catch {
      // ignore playback issues
    }
  }
}

export const nsoAudio = new NsoAudio();
