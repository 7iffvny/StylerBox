// What the wardrobe says while a closet is still coming down from the cloud, so a new device
// never tells someone their closet is empty when it just hasn't arrived yet.
import type { CloudSync } from '../hooks/useCloudSync';

export interface ClosetArrival {
  state: 'getting' | 'stuck';
  title: string;
  text: string;
}

/** Downloads smaller than this finish too quickly to be worth a banner over a closet with pieces. */
const BANNER_MIN = 10;

export function closetArrival(
  cloud: Pick<CloudSync, 'status' | 'builtIn' | 'lastSyncAt' | 'lastError' | 'progress'>,
  itemCount: number
): ClosetArrival | null {
  const { status, progress } = cloud;
  if (status === 'off') return null;
  const incoming = status === 'syncing' && progress && progress.pulled > 0 ? progress : undefined;
  if (itemCount > 0) {
    if (!incoming || incoming.total < BANNER_MIN) return null;
  } else if (cloud.lastError && status !== 'syncing') {
    return { state: 'stuck', title: "Your closet hasn't loaded", text: cloud.lastError };
  } else if (!incoming && !(cloud.builtIn && !cloud.lastSyncAt)) {
    // Synced before and nothing is coming down: it really is empty.
    return null;
  }
  return {
    state: 'getting',
    title: 'Getting your closet…',
    text: incoming
      ? `${incoming.done} of ${incoming.total} here so far. Keep StylerBox open until it finishes.`
      : 'Looking for your pieces.',
  };
}
