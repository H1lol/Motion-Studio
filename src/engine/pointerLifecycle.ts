export type PointerEndEvent = 'pointerup' | 'pointercancel' | 'lostpointercapture';
export type PointerEndAction = 'commit' | 'rollback';

/** Only a normal pointerup commits. Browser/OS cancellation and unexpected
 * pointer-capture loss roll the gesture back to its starting snapshot. */
export function resolvePointerEndAction(event: PointerEndEvent): PointerEndAction {
  return event === 'pointerup' ? 'commit' : 'rollback';
}
