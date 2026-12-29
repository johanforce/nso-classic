import { useCallback, useEffect, useState } from 'react';

export interface MobileGameModeState {
  isMobile: boolean;
  isPortrait: boolean;
  isFullscreen: boolean;
  requestLandscapeFullscreen: () => Promise<boolean>;
}

function detectState(): { isMobile: boolean; isPortrait: boolean; isFullscreen: boolean } {
  if (typeof window === 'undefined') {
    return { isMobile: false, isPortrait: false, isFullscreen: false };
  }
  const w = window.innerWidth;
  const h = window.innerHeight;
  const isCoarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const minDim = Math.min(w, h);
  // Activates cleanly on phones in BOTH portrait & landscape (e.g., 390x844 or 844x390),
  // while preserving the full desktop HUD on laptops/desktops (e.g., 1280x800, 1440x900).
  const isMobile = (isCoarse && minDim <= 760) || minDim <= 540 || w < 768;
  const isPortrait = h > w;
  const isFullscreen = Boolean(document.fullscreenElement);
  return { isMobile, isPortrait, isFullscreen };
}

export function useMobileGameMode(): MobileGameModeState {
  const [state, setState] = useState(detectState);

  useEffect(() => {
    const update = () => setState(detectState());
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    document.addEventListener('fullscreenchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      document.removeEventListener('fullscreenchange', update);
    };
  }, []);

  const requestLandscapeFullscreen = useCallback(async (): Promise<boolean> => {
    let ok = false;
    try {
      const rootEl = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void>;
      };
      if (!document.fullscreenElement) {
        if (rootEl.requestFullscreen) {
          await rootEl.requestFullscreen();
          ok = true;
        } else if (rootEl.webkitRequestFullscreen) {
          await rootEl.webkitRequestFullscreen();
          ok = true;
        }
      } else {
        ok = true;
      }
    } catch {
      // Ignore if fullscreen is blocked by embedded iframe/browser policy
    }

    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (type: 'landscape' | 'landscape-primary' | 'portrait') => Promise<void>;
      };
      if (orientation?.lock) {
        await orientation.lock('landscape');
        ok = true;
      }
    } catch {
      // Mobile Safari / some webviews require physical device rotation instead of JS orientation lock
    }

    setState(detectState());
    return ok;
  }, []);

  return {
    ...state,
    requestLandscapeFullscreen,
  };
}
