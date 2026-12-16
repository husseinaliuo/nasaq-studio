import { File, Paths } from 'expo-file-system';

/*
 * A finished video, kept in the phone's cache so saving and sharing open at once. The download
 * starts when the video's screen opens; a tap on share waits for the same download, never a
 * second one. A failed download is forgotten, so the next tap tries again.
 */
const downloads = new Map<string, Promise<string>>();

export function fetchVideo(id: string, url: string): Promise<string> {
  const known = downloads.get(id);
  if (known) return known;
  const target = new File(Paths.cache, `nasaq-${id}.mp4`);
  const kept = target.exists && (target.size ?? 0) > 0;
  const download = (
    kept
      ? Promise.resolve(target.uri)
      : File.downloadFileAsync(url, target, { idempotent: true }).then((file) => file.uri)
  ).catch((err: unknown) => {
    downloads.delete(id);
    throw err;
  });
  downloads.set(id, download);
  return download;
}

/** For tests: forget every download. */
export function forgetVideos() {
  downloads.clear();
}
