/********************************************************************
 * 10. THE EDITING BUTTONS: split, duplicate and delete what is selected
 ********************************************************************/
function splitSelectedClip() {
  const p = activeProject();
  if (!p) return;
  let item = ['clip', 'audio'].includes(state.selectedType) ? getSelectedObject() : null;
  if (!item) item = (p.clips || []).find(cl => !cl.pip && state.timeMs > cl.startMs + 200 && state.timeMs < cl.startMs + cl.durationMs - 200);
  if (!item) {
    showToast(t('selectClipToSplit'));
    return;
  }
  const isSound = item === getSelectedObject() && state.selectedType === 'audio';
  const length = item.durationMs;
  if (length < (isSound ? 1000 : 2 * MIN_PART_MS)) {
    showToast(t('cannotSplit'));
    return;
  }
  // At the playhead, or in the middle if the playhead isn't inside it.
  const edge = isSound ? 200 : 300;
  const local = Math.round(state.timeMs - item.startMs);
  const atMs = item.startMs + (local <= edge || local >= length - edge ? Math.round(length / 2) : local);
  if (edit('splitItem', { itemId: item.id, atMs: Math.round(atMs) })) showToast(t('split') + ' ✓');
}

function duplicateSelectedItem() {
  const sel = getSelectedObject();
  if (sel && edit('duplicateItem', { itemId: sel.id })) showToast(t('duplicate') + ' ✓');
}

function deleteSelectedItem() {
  const p = activeProject();
  const sel = getSelectedObject();
  if (!p || !sel) return;
  if (state.selectedType === 'clip' && p.clips.length <= 1) {
    showToast(t('keepOneClip'));
    return;
  }
  // The file itself stays: Undo needs it. collectUnusedMedia() cleans up later.
  if (edit('deleteItems', { itemIds: [sel.id] })) showToast(t('delete') + ' ✓');
}
