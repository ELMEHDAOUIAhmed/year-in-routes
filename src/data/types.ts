/** Raw GPS points as [lat, lon] in degrees. */
export type LatLon = [number, number];

/** What a single GPX, TCX or FIT file tells us. Any part may be missing. */
export interface Track {
  points: LatLon[];
  start: Date | null;
  sport: string | null;
  distance: number; // metres
  movingTime: number; // seconds
  elevation: number; // metres climbed
}

export interface Activity {
  id: string;
  name: string;
  type: string;
  date: Date;
  distance: number;
  movingTime: number;
  elevation: number;
  /** Reads the GPS file on demand; null when the activity has none (treadmill, manual). */
  loadTrack: (() => Promise<Track>) | null;
}
