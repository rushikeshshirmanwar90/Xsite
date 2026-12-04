import { Colors, themed } from '@/constants/theme';

// Shared colours for moti/skeleton placeholders. Kept in one place so every
// loading screen shimmers with the same faint tone (the library's default
// mid-grey reads too heavy), and so it follows light / dark appearance.
export const SKELETON_COLORS = themed(() => [
  Colors.fill, // base, a step off the card surface
  Colors.fillStrong, // highlight for the shimmer sweep
  Colors.fillStrong,
  Colors.fill,
  Colors.fillStrong,
  Colors.fill,
]);
