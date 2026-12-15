import { PHOTO_TYPES, type PhotoType } from '@nasaq/api';
import * as ImagePicker from 'expo-image-picker';

export interface PickedPhoto {
  uri: string;
  type: PhotoType;
}

const isPhotoType = (type: string | null | undefined): type is PhotoType =>
  !!type && (PHOTO_TYPES as readonly string[]).includes(type);

/**
 * A photo from the phone's library, cropped and compressed by the picker (a JPEG well under the
 * server's 5 MB). "denied" when the user refused the photos permission, null when they cancelled.
 */
export async function pickPhoto(): Promise<PickedPhoto | 'denied' | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return 'denied';
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [3, 4],
    quality: 0.7,
  });
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  // The picker re-encodes an edited photo as JPEG, whatever it was before.
  return { uri: asset.uri, type: isPhotoType(asset.mimeType) ? asset.mimeType : 'image/jpeg' };
}

/** The picked file's bytes, ready to upload. */
export async function photoBody(uri: string): Promise<Blob> {
  const res = await fetch(uri);
  return res.blob();
}
