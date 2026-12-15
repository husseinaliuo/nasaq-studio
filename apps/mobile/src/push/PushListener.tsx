import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { onTap, showWhileOpen } from './device';
import { enablePush, pushTarget } from './register';

/**
 * While signed in: keeps this phone's token fresh with the server (without asking again), and
 * opens the project of a tapped "your video is ready" notification.
 */
export function PushListener() {
  const router = useRouter();

  useEffect(() => {
    showWhileOpen();
    void enablePush(false);
    return onTap((data) => {
      const target = pushTarget(data);
      if (target) router.push(`/project/${target.projectId}`);
    });
  }, [router]);

  return null;
}
