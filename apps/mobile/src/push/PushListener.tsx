import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { onTap, showWhileOpen } from './device';
import { enablePush, pushHref, pushTarget } from './register';

/**
 * While signed in: keeps this phone's token fresh with the server (without asking again), and
 * opens what a tapped notification is about: the project of a finished video, or the screen a
 * notification from the team names.
 */
export function PushListener() {
  const router = useRouter();

  useEffect(() => {
    showWhileOpen();
    void enablePush(false);
    return onTap((data) => {
      const target = pushTarget(data);
      if (target) router.push(pushHref(target));
    });
  }, [router]);

  return null;
}
