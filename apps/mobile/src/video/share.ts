import { t } from '@nasaq/i18n';
import * as Sharing from 'expo-sharing';
import { fetchVideo } from './local';

/** Opens the phone's share sheet with the video, where they can keep it or send it on. */
export async function shareVideo(id: string, url: string): Promise<void> {
  const uri = await fetchVideo(id, url);
  await Sharing.shareAsync(uri, {
    mimeType: 'video/mp4',
    UTI: 'public.mpeg-4',
    dialogTitle: t('generation.share'),
  });
}
