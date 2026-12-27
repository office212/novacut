/********************************************************************
 * 10. CORE EDITING ACTIONS (SPLIT, DUPLICATE, DELETE, SNAPSHOT)
 ********************************************************************/
function splitSelectedClip() {
  const p = activeProject();
  if (!p) return;
  if (state.selectedType === 'audio' && getSelectedObject()) {
    splitSound(p, getSelectedObject());
    return;
  }
  let c = state.selectedType === 'clip' ? getSelectedObject() : null;
  if (!c) {
    c = (p.clips || []).find(cl => !cl.pip && state.timeMs > cl.startMs + 200 && state.timeMs < cl.startMs + cl.durationMs - 200);
  }
  if (!c) {
    showToast(t('selectClipToSplit'));
    return;
  }
  let local = Math.round(state.timeMs - c.startMs);
  if (local <= 300 || local >= c.durationMs - 300) {
    local = Math.round(c.durationMs / 2);
  }
  pushUndo();
  const full = c.durationMs;
  const second = JSON.parse(JSON.stringify(c));
  second.id = uid();
  second.name = (c.name || 'Clip') + ' (2)';
  // Each part keeps its own piece of the file, and the cut itself is seamless.
  sliceKeyframes(second, local, full);
  sliceKeyframes(c, 0, local);
  trimSource(second, 'start', local);
  second.startMs = c.startMs + local;
  second.durationMs = full - local;
  second.transitionIn = 'none';
  trimSource(c, 'end', full - local);
  c.durationMs = local;
  const idx = p.clips.findIndex(x => x.id === c.id);
  p.clips.splice(idx + 1, 0, second);
  relayoutMainClips(p);
  state.selectedType = 'clip';
  state.selectedId = second.id;
  saveProjects();
  refreshEditorUI();
  showToast(t('split') + ' ✓');
}

/** Cuts a sound at the playhead, or in the middle if the playhead isn't inside it. Each part keeps its own piece of the file. */
function splitSound(p, a) {
  const length = a.durationMs || 5000;
  if (length < 1000) {
    showToast(t('cannotSplit'));
    return;
  }
  const local = Math.round(state.timeMs - a.startMs);
  const cut = local <= 200 || local >= length - 200 ? Math.round(length / 2) : local;
  const second = Object.assign(JSON.parse(JSON.stringify(a)), {
    id: uid(), startMs: a.startMs + cut, durationMs: length - cut, srcStartMs: (a.srcStartMs || 0) + cut, fadeInMs: 0
  });
  commitEdit(() => {
    a.durationMs = cut;
    a.fadeOutMs = 0;
    p.audioTracks.splice(p.audioTracks.indexOf(a) + 1, 0, second);
    state.selectedId = second.id;
  });
  showToast(t('split') + ' ✓');
}

function duplicateSelectedItem() {
  const p = activeProject();
  const sel = getSelectedObject();
  if (!p || !sel) return;
  pushUndo();
  const copy = JSON.parse(JSON.stringify(sel));
  copy.id = uid();
  if (state.selectedType === 'clip') {
    const idx = p.clips.findIndex(x => x.id === sel.id);
    if (copy.pip) copy.startMs = sel.startMs + sel.durationMs;
    p.clips.splice(idx + 1, 0, copy);
    relayoutMainClips(p);
  } else if (state.selectedType === 'text') {
    copy.startMs += 500;
    p.textLayers.push(copy);
  } else if (state.selectedType === 'shape') {
    copy.startMs += 500;
    p.shapes.push(copy);
  } else if (state.selectedType === 'audio') {
    copy.startMs += (sel.durationMs || 3000);
    p.audioTracks.push(copy);
  }
  state.selectedId = copy.id;
  saveProjects();
  refreshEditorUI();
  showToast(t('duplicate') + ' ✓');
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
  pushUndo();
  if (state.selectedType === 'clip') {
    p.clips = p.clips.filter(x => x.id !== sel.id);
    relayoutMainClips(p);
  } else if (state.selectedType === 'text') {
    p.textLayers = p.textLayers.filter(x => x.id !== sel.id);
  } else if (state.selectedType === 'shape') {
    p.shapes = p.shapes.filter(x => x.id !== sel.id);
  } else if (state.selectedType === 'audio') {
    p.audioTracks = p.audioTracks.filter(x => x.id !== sel.id);
  }
  state.selectedId = null;
  saveProjects();
  refreshEditorUI();
  showToast(t('delete') + ' ✓');
}
