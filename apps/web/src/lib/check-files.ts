import { LIMITS } from '@memoryfilm/contracts';

export const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';

/** Splits a selection into files we can take and reasons for the rest. Nothing is dropped without saying so. */
export function checkFiles(files: File[], room: number, usedBytes = 0): { good: File[]; problems: string[] } {
  const good: File[] = [];
  const problems: string[] = [];
  let total = usedBytes;
  for (const f of files) {
    if (!/^image\/(jpeg|png|webp|hei[cf])$/.test(f.type) && !/\.(jpe?g|png|webp|hei[cf])$/i.test(f.name)) problems.push(`“${f.name}” is not a JPEG, PNG, WebP or HEIC photo.`);
    else if (f.size > LIMITS.maxFileBytes) problems.push(`“${f.name}” is over 20 MB. Save a smaller copy and add it again.`);
    else if (total + f.size > LIMITS.maxTotalBytes) problems.push(`“${f.name}” would take you over 300 MB in total.`);
    else if (good.length >= room) problems.push(`“${f.name}” did not fit. A film holds up to ${LIMITS.maxPhotos} photos.`);
    else {
      good.push(f);
      total += f.size;
    }
  }
  return { good, problems };
}
