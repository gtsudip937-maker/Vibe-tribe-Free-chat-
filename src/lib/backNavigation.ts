export type BackNavigationAction =
  | 'close_update_modal'
  | 'close_promo_video'
  | 'close_support'
  | 'close_share_sheet'
  | 'close_create_story'
  | 'close_active_story'
  | 'close_auth_modal'
  | 'close_notif_panel'
  | 'close_user_search'
  | 'run_child_back'
  | 'navigate_home'
  | 'confirm_exit';

export interface BackUiSnapshot {
  activeView: string;
  hasPendingUpdate?: boolean;
  hasPromoVideoOpen?: boolean;
  hasSupportOpen?: boolean;
  hasShareSheet?: boolean;
  hasCreateStory?: boolean;
  hasActiveStory?: boolean;
  hasAuthModal?: boolean;
  hasNotifOpen?: boolean;
  hasUserSearch?: boolean;
  hasChildOverlayOpen?: boolean;
}

export function resolveBackNavigationAction(snapshot: BackUiSnapshot): BackNavigationAction {
  if (snapshot.hasPendingUpdate) return 'close_update_modal';
  if (snapshot.hasPromoVideoOpen) return 'close_promo_video';
  if (snapshot.hasSupportOpen) return 'close_support';
  if (snapshot.hasShareSheet) return 'close_share_sheet';
  if (snapshot.hasCreateStory) return 'close_create_story';
  if (snapshot.hasActiveStory) return 'close_active_story';
  if (snapshot.hasAuthModal) return 'close_auth_modal';
  if (snapshot.hasNotifOpen) return 'close_notif_panel';
  if (snapshot.hasUserSearch) return 'close_user_search';
  if (snapshot.hasChildOverlayOpen) return 'run_child_back';
  if (snapshot.activeView !== 'home') return 'navigate_home';
  return 'confirm_exit';
}

export function shouldAllowRootBackExit(
  lastPressMs: number,
  nowMs: number,
  windowMs = 2200
): { allowExit: boolean; nextLastPressMs: number } {
  if (lastPressMs > 0 && nowMs - lastPressMs >= 0 && nowMs - lastPressMs <= windowMs) {
    return { allowExit: true, nextLastPressMs: 0 };
  }
  return { allowExit: false, nextLastPressMs: nowMs };
}

type ChildBackHandler = () => boolean;
const childBackStack: ChildBackHandler[] = [];

export function registerChildBackHandler(handler: ChildBackHandler): () => void {
  childBackStack.push(handler);
  return () => {
    const idx = childBackStack.lastIndexOf(handler);
    if (idx !== -1) {
      childBackStack.splice(idx, 1);
    }
  };
}

export function runRegisteredChildBackHandlers(): boolean {
  for (let i = childBackStack.length - 1; i >= 0; i--) {
    try {
      if (childBackStack[i]()) {
        return true;
      }
    } catch {
      // Ignore faulty handler
    }
  }
  return false;
}
