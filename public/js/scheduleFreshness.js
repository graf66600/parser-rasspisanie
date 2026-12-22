// Более старое облачное расписание не должно перекрывать опубликованный импорт.
import { safeFetchJson, PWA_VERSION } from './cacheHelper.js';

let publishedMetadata;

export function isRemoteScheduleCurrent(remoteUpdatedAt, publishedUpdatedAt) {
  const publishedTime = Date.parse(publishedUpdatedAt);
  if (!Number.isFinite(publishedTime)) return true;
  const remoteTime = Date.parse(remoteUpdatedAt);
  return Number.isFinite(remoteTime) && remoteTime >= publishedTime;
}

export async function loadPublishedScheduleMetadata() {
  if (!publishedMetadata) {
    publishedMetadata = safeFetchJson(`./data/schedule-source.json?v=${PWA_VERSION}`, 2000).then((data) => {
      if (!data) publishedMetadata = undefined;
      return data;
    });
  }
  return publishedMetadata;
}

export async function canUseRemoteSchedule(remoteUpdatedAt) {
  const metadata = await loadPublishedScheduleMetadata();
  return isRemoteScheduleCurrent(remoteUpdatedAt, metadata?.updatedAt);
}
