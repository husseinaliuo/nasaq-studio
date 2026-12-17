import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

/**
 * A project's finished video on its poster: the first frame, held still, like a film poster.
 * Muted and never playing, so a grid of cards stays quiet and light; it shows once the frame is
 * drawn, so the card never flashes black, and tells its poster when that is.
 */
export function ProjectVideo({ url, onFrame }: { url: string; onFrame: (drawn: boolean) => void }) {
  const player = useVideoPlayer(url, (p) => {
    p.muted = true;
  });
  const [ready, setReady] = useState(() => player.status === 'readyToPlay');

  useEffect(() => {
    const sub = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay') setReady(true);
    });
    return () => sub.remove();
  }, [player]);

  useEffect(() => {
    // A paused player does not always draw its first frame on Android; a tiny seek asks for it.
    if (ready && player.currentTime === 0) seekTo(player, 0.05);
  }, [ready, player]);

  useEffect(() => {
    if (ready) onFrame(true);
  }, [ready, onFrame]);

  return (
    <View
      style={[StyleSheet.absoluteFill, !ready && styles.hidden]}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      testID="project-video"
    >
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        nativeControls={false}
        allowsPictureInPicture={false}
        surfaceType="textureView"
      />
    </View>
  );
}

// The player is a native object that is changed by setting its fields, as expo-video documents.
function seekTo(player: { currentTime: number }, seconds: number) {
  player.currentTime = seconds;
}

const styles = StyleSheet.create({
  hidden: { opacity: 0 },
});
