import { useSyncExternalStore } from "react";

/** Below this the menu is a panel that slides in, and the main places are at the bottom of the screen. */
const NARROW = "(max-width: 1023.98px)";
const watch = (changed: () => void) => {
  const screen = window.matchMedia(NARROW);
  screen.addEventListener("change", changed);
  return () => screen.removeEventListener("change", changed);
};
export const useIsMobile = () =>
  useSyncExternalStore(
    watch,
    () => window.matchMedia(NARROW).matches,
    () => false,
  );
