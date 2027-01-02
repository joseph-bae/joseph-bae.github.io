// ============================================================================
// 2027 Bingo — Joseph & Eileen
// Connected to Supabase (Postgres + Auth + Realtime)
// ============================================================================
const SUPABASE_URL = 'https://dtepfocisikgqzqqudeo.supabase.co';
const SUPABASE_KEY = 'sb_publishable_2m5AIBlvP_o4RkrxmqdZBg_txRBvoJs';

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const CARDS = [
  { id: 'joseph', label: 'Joseph', subtitle: '2027 goals', sticker: './Cats/stickers/Picture2_sticker.png' },
  { id: 'eileen', label: 'Eileen', subtitle: '2027 goals', sticker: './Cats/stickers/Picture17_sticker.png' },
];

const BINGO_LETTERS = ['B', 'I', 'N', 'G', 'O'];
const GRID_SIZE = 25;
const PHOTO_BUCKET = 'bingo-photos';

// All 12 possible winning 5-in-a-row lines (5 rows, 5 cols, 2 diagonals)
const WINNING_LINES = [
  // Rows
  [0, 1, 2, 3, 4],
  [5, 6, 7, 8, 9],
  [10, 11, 12, 13, 14],
  [15, 16, 17, 18, 19],
  [20, 21, 22, 23, 24],
  // Columns
  [0, 5, 10, 15, 20],
  [1, 6, 11, 16, 21],
  [2, 7, 12, 17, 22],
  [3, 8, 13, 18, 23],
  [4, 9, 14, 19, 24],
  // Diagonals
  [0, 6, 12, 18, 24],
  [4, 8, 12, 16, 20],
];

// DOM references
const authView = document.getElementById('auth-view');
const appView = document.getElementById('app-view');
const loginForm = document.getElementById('login-form');
const authStatus = document.getElementById('auth-status');
const appStatus = document.getElementById('app-status');
const logoutBtn = document.getElementById('logout-btn');
const boardsContainer = document.getElementById('boards-container');
const arrangeBtn = document.getElementById('arrange-btn');
const syncBadge = document.getElementById('sync-badge');
const syncLabel = document.getElementById('sync-label');
const switchTabs = Array.from(document.querySelectorAll('.switch-tab'));

// Modal references
const modalBackdrop = document.getElementById('modal-backdrop');
const modalForm = document.getElementById('modal-form');
const modalCardBadge = document.getElementById('modal-card-badge');
const modalHeading = document.getElementById('modal-heading');
const modalTitleInput = document.getElementById('modal-title');
const modalNotesInput = document.getElementById('modal-notes');
const modalCompletedInput = document.getElementById('modal-completed');
const modalCompletedDate = document.getElementById('modal-completed-date');
const modalDateWrap = document.getElementById('modal-date-wrap');
const modalError = document.getElementById('modal-error');
const modalCloseBtn = document.getElementById('modal-close');
const modalCancelBtn = document.getElementById('modal-cancel');
const modalSaveBtn = document.getElementById('modal-save');
const modalPhotoFrame = document.getElementById('modal-photo-frame');
const modalPhotoImg = document.getElementById('modal-photo-img');
const modalPhotoInput = document.getElementById('modal-photo-input');
const modalPhotoBtnLabel = document.getElementById('modal-photo-btn-label');
const modalPhotoRemoveBtn = document.getElementById('modal-photo-remove');

// App state
let itemsByCard = { joseph: new Map(), eileen: new Map() };
let bingoCountByCard = { joseph: 0, eileen: 0 };
let activeCard = 'joseph';
let viewMode = window.innerWidth > 960 ? 'split' : 'single';
let isArrangeMode = false;
let dragSource = null; // { cardId, pos }
let selectedForSwap = null; // { cardId, pos } for tap-to-swap on mobile/desktop
let lastToggledKey = null;
let editingContext = null; // { cardName, position, item }
let pendingPhotoFile = null;
let pendingPhotoAction = 'keep'; // 'keep' | 'upload' | 'remove'
let previewObjectUrl = null;
let realtimeChannel = null;

// ----------------------------------------------------------------------------
// 1. Initialization & Auth
// ----------------------------------------------------------------------------
async function init() {
  bindUIEvents();
  updateViewToggleUI();

  const { data: { session } } = await supabaseClient.auth.getSession();
  if (session) {
    showApp();
  } else {
    showAuth();
  }
}

function showAuth() {
  authView.classList.remove('hidden');
  appView.classList.add('hidden');
  logoutBtn.classList.add('hidden');

  if (realtimeChannel) {
    supabaseClient.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
}

async function showApp() {
  authView.classList.add('hidden');
  appView.classList.remove('hidden');
  logoutBtn.classList.remove('hidden');

  await loadItems();
  subscribeToUpdates();
}

function bindUIEvents() {
  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    authStatus.textContent = 'Signing in...';
    authStatus.classList.remove('error');

    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) {
      authStatus.textContent = error.message;
      authStatus.classList.add('error');
      return;
    }

    authStatus.textContent = '';
    showApp();
  });

  logoutBtn.addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    itemsByCard = { joseph: new Map(), eileen: new Map() };
    boardsContainer.innerHTML = '';
    showAuth();
  });

  // Switch between Joseph, Eileen, or re-click the active name to show both cards
  for (const tab of switchTabs) {
    tab.addEventListener('click', () => {
      const selected = tab.dataset.card;

      if (viewMode === 'single' && activeCard === selected) {
        viewMode = 'split';
      } else {
        activeCard = selected;
        viewMode = 'single';
      }
      updateViewToggleUI();
      renderBoards();
    });
  }

  // Toggle Arrange (drag or tap-to-swap) mode
  arrangeBtn.addEventListener('click', () => {
    isArrangeMode = !isArrangeMode;
    dragSource = null;
    selectedForSwap = null;
    arrangeBtn.classList.toggle('active', isArrangeMode);
    arrangeBtn.setAttribute('aria-pressed', String(isArrangeMode));
    arrangeBtn.textContent = isArrangeMode ? 'Done arranging' : 'Arrange';
    boardsContainer.classList.toggle('arrange-mode', isArrangeMode);

    if (isArrangeMode) {
      appStatus.textContent = 'Tap one square then another (or drag on desktop) to swap them.';
      appStatus.classList.remove('error');
    } else {
      appStatus.textContent = '';
    }

    renderBoards();
  });

  // Modal controls
  modalCloseBtn.addEventListener('click', closeModal);
  modalCancelBtn.addEventListener('click', closeModal);
  modalBackdrop.addEventListener('click', (event) => {
    if (event.target === modalBackdrop) closeModal();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !modalBackdrop.classList.contains('hidden')) {
      closeModal();
    }
  });
  modalForm.addEventListener('submit', handleModalSave);

  // Show/hide completion date picker when toggling "Marked completed" in modal
  modalCompletedInput.addEventListener('change', () => {
    if (modalCompletedInput.checked) {
      if (!modalCompletedDate.value) {
        modalCompletedDate.value = toLocalDateInputValue(editingContext?.item?.completed_at || new Date());
      }
      modalDateWrap.classList.remove('hidden');
    } else {
      modalDateWrap.classList.add('hidden');
    }
  });

  // Photo picker inside modal
  modalPhotoInput.addEventListener('change', () => {
    const file = modalPhotoInput.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      modalError.textContent = 'Please choose an image file.';
      modalPhotoInput.value = '';
      return;
    }

    modalError.textContent = '';
    clearPreviewObjectUrl();
    previewObjectUrl = URL.createObjectURL(file);
    modalPhotoImg.src = previewObjectUrl;
    modalPhotoFrame.classList.remove('hidden');
    modalPhotoBtnLabel.textContent = 'Change photo';
    modalPhotoRemoveBtn.classList.remove('hidden');

    pendingPhotoFile = file;
    pendingPhotoAction = 'upload';
  });

  modalPhotoRemoveBtn.addEventListener('click', () => {
    clearPreviewObjectUrl();
    modalPhotoInput.value = '';
    modalPhotoImg.removeAttribute('src');
    modalPhotoFrame.classList.add('hidden');
    modalPhotoBtnLabel.textContent = 'Add photo';
    modalPhotoRemoveBtn.classList.add('hidden');

    pendingPhotoFile = null;
    pendingPhotoAction = editingContext?.item?.photo_path ? 'remove' : 'keep';
  });
}

function updateViewToggleUI() {
  const isSplit = viewMode === 'split';
  boardsContainer.classList.toggle('split-view', isSplit);
  boardsContainer.classList.toggle('single-view', !isSplit);

  for (const t of switchTabs) {
    const isActive = !isSplit && t.dataset.card === activeCard;
    t.classList.toggle('active', isActive);
    t.setAttribute('aria-selected', String(isActive));
  }
}

function setSyncState(state, message) {
  syncBadge.classList.remove('saving', 'error');
  if (state === 'saving') syncBadge.classList.add('saving');
  if (state === 'error') syncBadge.classList.add('error');
  syncLabel.textContent = message;
}

// ----------------------------------------------------------------------------
// 2. Database Reads & Writes (Supabase / Postgres)
// ----------------------------------------------------------------------------
async function loadItems() {
  setSyncState('saving', 'Syncing...');
  appStatus.textContent = '';
  appStatus.classList.remove('error');

  const { data, error } = await supabaseClient
    .from('bingo_items')
    .select('*')
    .in('card_name', ['joseph', 'eileen'])
    .order('position', { ascending: true });

  if (error) {
    setSyncState('error', 'Error');
    appStatus.textContent = `Could not load boards: ${error.message}`;
    appStatus.classList.add('error');
    return;
  }

  const next = { joseph: new Map(), eileen: new Map() };
  for (const row of data) {
    if (next[row.card_name]) {
      next[row.card_name].set(row.position, row);
    }
  }
  itemsByCard = next;

  // Store baseline bingo counts so we only burst confetti on NEW bingos
  for (const card of CARDS) {
    bingoCountByCard[card.id] = getBingoInfo(itemsByCard[card.id]).lines.length;
  }

  updateTabCounts();
  renderBoards();
  setSyncState('ok', 'Synced');
}

async function toggleItem(item) {
  const nextCompleted = !item.is_completed;
  setSyncState('saving', 'Saving...');
  appStatus.textContent = '';
  appStatus.classList.remove('error');

  const prevBingoCount = bingoCountByCard[item.card_name] ?? 0;

  const { data, error } = await supabaseClient
    .from('bingo_items')
    .update({
      is_completed: nextCompleted,
      completed_at: nextCompleted ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', item.id)
    .select()
    .single();

  if (error) {
    setSyncState('error', 'Save failed');
    appStatus.textContent = `Save failed: ${error.message}`;
    appStatus.classList.add('error');
    return;
  }

  itemsByCard[data.card_name].set(data.position, data);
  lastToggledKey = `${data.card_name}:${data.position}`;

  const nextBingoCount = getBingoInfo(itemsByCard[data.card_name]).lines.length;
  bingoCountByCard[data.card_name] = nextBingoCount;

  updateTabCounts();
  renderBoards();
  setSyncState('ok', 'Synced');

  if (nextBingoCount > prevBingoCount) {
    const label = data.card_name === 'joseph' ? 'Joseph' : 'Eileen';
    appStatus.textContent = `BINGO for ${label}!`;
    launchConfetti();
  }
}

async function swapPositions(cardId, posA, posB) {
  if (posA === posB) return;

  const cardMap = itemsByCard[cardId];
  const itemA = cardMap.get(posA);
  const itemB = cardMap.get(posB);
  if (!itemA && !itemB) return;

  setSyncState('saving', 'Swapping...');
  appStatus.classList.remove('error');

  const now = new Date().toISOString();

  try {
    if (itemA && itemB) {
      // Unique constraint on (card_name, position): park itemA at -1 briefly
      const step1 = await supabaseClient
        .from('bingo_items')
        .update({ position: -1, updated_at: now })
        .eq('id', itemA.id);
      if (step1.error) throw step1.error;

      const step2 = await supabaseClient
        .from('bingo_items')
        .update({ position: posA, updated_at: now })
        .eq('id', itemB.id);
      if (step2.error) throw step2.error;

      const step3 = await supabaseClient
        .from('bingo_items')
        .update({ position: posB, updated_at: now })
        .eq('id', itemA.id);
      if (step3.error) throw step3.error;

      itemA.position = posB;
      itemB.position = posA;
      cardMap.set(posB, itemA);
      cardMap.set(posA, itemB);
    } else {
      // Moving into an empty slot
      const moving = itemA || itemB;
      const targetPos = itemA ? posB : posA;
      const fromPos = itemA ? posA : posB;

      const step = await supabaseClient
        .from('bingo_items')
        .update({ position: targetPos, updated_at: now })
        .eq('id', moving.id);
      if (step.error) throw step.error;

      moving.position = targetPos;
      cardMap.delete(fromPos);
      cardMap.set(targetPos, moving);
    }

    // Recompute bingo lines since positions changed
    const prevBingoCount = bingoCountByCard[cardId] ?? 0;
    const nextBingoCount = getBingoInfo(cardMap).lines.length;
    bingoCountByCard[cardId] = nextBingoCount;

    renderBoards();
    setSyncState('ok', 'Synced');
    appStatus.textContent = 'Squares swapped!';

    if (nextBingoCount > prevBingoCount) {
      launchConfetti();
    }
  } catch (err) {
    setSyncState('error', 'Swap failed');
    appStatus.textContent = `Could not swap squares: ${err.message}`;
    appStatus.classList.add('error');
    await loadItems();
  }
}

async function handleModalSave(event) {
  event.preventDefault();
  if (!editingContext) return;

  const title = modalTitleInput.value.trim();
  const notes = modalNotesInput.value.trim() || null;
  const isCompleted = modalCompletedInput.checked;
  const pickedDate = modalCompletedDate.value;
  // Store noon local time as ISO so UTC conversion doesn't shift the calendar day
  const completedAtIso = isCompleted
    ? (pickedDate ? new Date(`${pickedDate}T12:00:00`).toISOString() : new Date().toISOString())
    : null;

  if (!title) {
    modalError.textContent = 'Please enter a goal.';
    return;
  }

  modalError.textContent = '';
  modalSaveBtn.disabled = true;
  modalSaveBtn.textContent = pendingPhotoAction === 'upload' ? 'Uploading...' : 'Saving...';
  setSyncState('saving', 'Saving...');

  const { cardName, position, item } = editingContext;
  const prevBingoCount = bingoCountByCard[cardName] ?? 0;

  let nextPhotoPath = item?.photo_path ?? null;
  let oldPhotoToDelete = null;

  try {
    if (pendingPhotoAction === 'upload' && pendingPhotoFile) {
      const resizedBlob = await resizeImageToBlob(pendingPhotoFile, 1200, 0.82);
      const newPath = `${cardName}/${position}-${Date.now()}.jpg`;
      const { error: uploadError } = await supabaseClient.storage
        .from(PHOTO_BUCKET)
        .upload(newPath, resizedBlob, { contentType: 'image/jpeg', upsert: false });

      if (uploadError) throw uploadError;
      oldPhotoToDelete = item?.photo_path ?? null;
      nextPhotoPath = newPath;
    } else if (pendingPhotoAction === 'remove' && item?.photo_path) {
      oldPhotoToDelete = item.photo_path;
      nextPhotoPath = null;
    }

    let result;
    if (item) {
      // Update existing row
      result = await supabaseClient
        .from('bingo_items')
        .update({
          title,
          notes,
          photo_path: nextPhotoPath,
          is_completed: isCompleted,
          completed_at: completedAtIso,
          updated_at: new Date().toISOString(),
        })
        .eq('id', item.id)
        .select()
        .single();
    } else {
      // Insert a brand-new square (requires INSERT grant & policy in Supabase)
      result = await supabaseClient
        .from('bingo_items')
        .insert({
          card_name: cardName,
          position,
          title,
          notes,
          photo_path: nextPhotoPath,
          is_completed: isCompleted,
          completed_at: completedAtIso,
          updated_at: new Date().toISOString(),
        })
        .select()
        .single();
    }

    if (result.error) throw result.error;

    // Best-effort cleanup of replaced/removed file in Storage
    if (oldPhotoToDelete) {
      await supabaseClient.storage.from(PHOTO_BUCKET).remove([oldPhotoToDelete]);
    }

    const saved = result.data;
    itemsByCard[saved.card_name].set(saved.position, saved);
    const nextBingoCount = getBingoInfo(itemsByCard[saved.card_name]).lines.length;
    bingoCountByCard[saved.card_name] = nextBingoCount;

    closeModal();
    updateTabCounts();
    renderBoards();
    setSyncState('ok', 'Synced');

    if (nextBingoCount > prevBingoCount) {
      launchConfetti();
    }
  } catch (err) {
    setSyncState('error', 'Save failed');
    modalError.textContent = err.message || 'Could not save changes.';
  } finally {
    modalSaveBtn.disabled = false;
    modalSaveBtn.textContent = 'Save';
  }
}

function subscribeToUpdates() {
  if (realtimeChannel) return;
  realtimeChannel = supabaseClient
    .channel('bingo_items_changes')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'bingo_items' },
      () => loadItems()
    )
    .subscribe();
}

// ----------------------------------------------------------------------------
// 3. Bingo Detection & UI Rendering
// ----------------------------------------------------------------------------
function createPawSvg(className) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);

  const toes = [
    { cx: '16', cy: '24', rx: '5.5', ry: '7.2', transform: 'rotate(-24 16 24)' },
    { cx: '26.5', cy: '14.5', rx: '5.4', ry: '7.4', transform: 'rotate(-7 26.5 14.5)' },
    { cx: '38.5', cy: '14.5', rx: '5.4', ry: '7.4', transform: 'rotate(7 38.5 14.5)' },
    { cx: '48.5', cy: '24', rx: '5.5', ry: '7.2', transform: 'rotate(24 48.5 24)' },
  ];

  for (const attrs of toes) {
    const ellipse = document.createElementNS(ns, 'ellipse');
    for (const [k, v] of Object.entries(attrs)) {
      ellipse.setAttribute(k, v);
    }
    svg.appendChild(ellipse);
  }

  const pad = document.createElementNS(ns, 'path');
  pad.setAttribute(
    'd',
    'M32 28c-8.8 0-15.5 6.8-15.5 13 0 5.2 3.8 8.8 8.2 8.8 3.2 0 5.2-1.8 7.3-1.8s4.1 1.8 7.3 1.8c4.4 0 8.2-3.6 8.2-8.8C47.5 34.8 40.8 28 32 28z'
  );
  svg.appendChild(pad);

  return svg;
}

function getBingoInfo(cardMap) {
  const lines = [];
  const winningPositions = new Set();

  for (const line of WINNING_LINES) {
    const complete = line.every((pos) => cardMap.get(pos)?.is_completed);
    if (complete) {
      lines.push(line);
      for (const pos of line) winningPositions.add(pos);
    }
  }

  return { lines, winningPositions };
}

function countCompleted(cardMap) {
  let count = 0;
  for (const item of cardMap.values()) {
    if (item.is_completed) count += 1;
  }
  return count;
}

function updateTabCounts() {
  for (const card of CARDS) {
    const el = document.getElementById(`tab-count-${card.id}`);
    if (el) el.textContent = `${countCompleted(itemsByCard[card.id])}/${GRID_SIZE}`;
  }
}

function renderBoards() {
  boardsContainer.innerHTML = '';

  const cardsToShow =
    viewMode === 'split'
      ? CARDS
      : CARDS.filter((c) => c.id === activeCard);

  for (const card of cardsToShow) {
    boardsContainer.appendChild(createBoardElement(card));
  }

  lastToggledKey = null;
}

function createBoardElement(card) {
  const cardMap = itemsByCard[card.id];
  const completedCount = countCompleted(cardMap);
  const { lines, winningPositions } = getBingoInfo(cardMap);
  const percent = Math.round((completedCount / GRID_SIZE) * 100);

  const section = document.createElement('section');
  section.className = 'bingo-card';
  section.dataset.owner = card.id;

  // Header
  const header = document.createElement('div');
  header.className = 'card-header';

  const titleRow = document.createElement('div');
  titleRow.className = 'card-title-row';

  const mascot = document.createElement('img');
  mascot.src = card.sticker;
  mascot.alt = '';
  mascot.className = 'sticker card-mascot';
  mascot.setAttribute('aria-hidden', 'true');

  const titleGroup = document.createElement('div');
  titleGroup.className = 'card-title-group';
  const h2 = document.createElement('h2');
  h2.textContent = `${card.label}'s Card`;
  const sub = document.createElement('p');
  sub.textContent = cardMap.size === 0
    ? 'Tap any square to add your first goal'
    : `${card.subtitle} · ${percent}% done`;
  titleGroup.append(h2, sub);
  titleRow.append(mascot, titleGroup);

  const stats = document.createElement('div');
  stats.className = 'card-stats';
  if (lines.length > 0) {
    const bingoPill = document.createElement('span');
    bingoPill.className = 'stat-pill bingo-pill';
    bingoPill.textContent = lines.length === 1 ? '1 Bingo' : `${lines.length} Bingos`;
    stats.appendChild(bingoPill);
  }
  const countPill = document.createElement('span');
  countPill.className = 'stat-pill';
  countPill.textContent = `${completedCount}/${GRID_SIZE}`;
  stats.appendChild(countPill);

  header.append(titleRow, stats);

  // Progress bar
  const track = document.createElement('div');
  track.className = 'progress-track';
  const fill = document.createElement('div');
  fill.className = 'progress-fill';
  fill.style.width = `${percent}%`;
  track.appendChild(fill);

  // B-I-N-G-O letters
  const letters = document.createElement('div');
  letters.className = 'bingo-letters';
  letters.setAttribute('aria-hidden', 'true');
  for (const letter of BINGO_LETTERS) {
    const span = document.createElement('span');
    span.textContent = letter;
    letters.appendChild(span);
  }

  // 5x5 grid
  const grid = document.createElement('div');
  grid.className = 'grid-5x5';

  for (let pos = 0; pos < GRID_SIZE; pos += 1) {
    const item = cardMap.get(pos);
    const wrap = document.createElement('div');
    wrap.className = 'tile-wrap';

    const tile = document.createElement('button');
    tile.type = 'button';

    if (item) {
      const classes = ['tile'];
      if (item.is_completed) classes.push('done');
      if (winningPositions.has(pos)) classes.push('bingo-line');
      if (lastToggledKey === `${card.id}:${pos}`) classes.push('just-toggled');
      if (isArrangeMode && selectedForSwap?.cardId === card.id && selectedForSwap?.pos === pos) {
        classes.push('swap-selected');
      }
      tile.className = classes.join(' ');
      tile.setAttribute('aria-pressed', String(item.is_completed));
      tile.title = item.is_completed && item.completed_at
        ? `${item.title} — Done ${new Date(item.completed_at).toLocaleDateString()} (Click to view/edit)`
        : `${item.title} — Click to mark complete`;

      if (item.is_completed) {
        const watermark = createPawSvg('tile-paw-watermark');
        const seal = document.createElement('span');
        seal.className = 'tile-paw-seal';
        seal.setAttribute('aria-hidden', 'true');
        const sealInner = document.createElement('span');
        sealInner.className = 'tile-paw-seal-inner';
        sealInner.appendChild(createPawSvg('tile-paw-seal-icon'));
        seal.appendChild(sealInner);
        tile.append(watermark, seal);
      }

      const text = document.createElement('span');
      text.className = 'tile-text';
      text.textContent = item.title;
      tile.appendChild(text);

      tile.addEventListener('click', () => {
        if (isArrangeMode) {
          handleArrangeTap(card.id, pos, item);
          return;
        }
        if (item.is_completed) {
          openModal(card.id, pos, item);
        } else {
          toggleItem(item);
        }
      });

      // Edit / note / photo corner button
      const noteBtn = document.createElement('button');
      noteBtn.type = 'button';
      if (item.photo_path) {
        noteBtn.className = 'tile-note-btn has-photo';
        noteBtn.title = 'View photo memory & note';
        noteBtn.setAttribute('aria-label', `View photo memory for ${item.title}`);
        noteBtn.textContent = '📷';
      } else if (item.notes) {
        noteBtn.className = 'tile-note-btn has-note';
        noteBtn.title = 'View / edit note';
        noteBtn.setAttribute('aria-label', `Edit note for ${item.title}`);
        noteBtn.textContent = '★';
      } else {
        noteBtn.className = 'tile-note-btn';
        noteBtn.title = 'Add note, photo, or edit goal';
        noteBtn.setAttribute('aria-label', `Edit ${item.title}`);
        noteBtn.textContent = '✎';
      }
      noteBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        openModal(card.id, pos, item);
      });

      wrap.append(tile, noteBtn);
    } else {
      tile.className = 'tile empty';
      tile.title = `Add goal to square #${pos + 1}`;

      const plus = document.createElement('span');
      plus.className = 'empty-plus';
      plus.setAttribute('aria-hidden', 'true');
      plus.textContent = '+';

      const label = document.createElement('span');
      label.className = 'empty-label';
      label.textContent = pos === 12 ? 'Center' : `#${pos + 1}`;

      tile.append(plus, label);
      tile.addEventListener('click', () => {
        if (isArrangeMode) {
          handleArrangeTap(card.id, pos, null);
        } else {
          openModal(card.id, pos, null);
        }
      });
      wrap.appendChild(tile);
    }

    // Wire HTML5 drag-and-drop when Arrange mode is active
    if (isArrangeMode) {
      tile.draggable = Boolean(item);

      tile.addEventListener('dragstart', (event) => {
        if (!item) {
          event.preventDefault();
          return;
        }
        dragSource = { cardId: card.id, pos };
        tile.classList.add('dragging');
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', `${card.id}:${pos}`);
      });

      tile.addEventListener('dragend', () => {
        dragSource = null;
        tile.classList.remove('dragging');
        for (const el of grid.querySelectorAll('.drag-over')) {
          el.classList.remove('drag-over');
        }
      });

      tile.addEventListener('dragover', (event) => {
        if (!dragSource || dragSource.cardId !== card.id || dragSource.pos === pos) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        tile.classList.add('drag-over');
      });

      tile.addEventListener('dragleave', () => {
        tile.classList.remove('drag-over');
      });

      tile.addEventListener('drop', (event) => {
        event.preventDefault();
        tile.classList.remove('drag-over');
        if (!dragSource || dragSource.cardId !== card.id || dragSource.pos === pos) return;
        const fromPos = dragSource.pos;
        dragSource = null;
        swapPositions(card.id, fromPos, pos);
      });
    }

    grid.appendChild(wrap);
  }

  section.append(header, track, letters, grid);
  return section;
}

function handleArrangeTap(cardId, pos, item) {
  if (!selectedForSwap) {
    if (!item) {
      appStatus.textContent = 'Pick a filled square first, then tap where to move it.';
      return;
    }
    selectedForSwap = { cardId, pos };
    appStatus.textContent = 'Now tap another square on the same card to swap (or tap again to cancel).';
    renderBoards();
    return;
  }

  // Tapping the same square cancels selection
  if (selectedForSwap.cardId === cardId && selectedForSwap.pos === pos) {
    selectedForSwap = null;
    appStatus.textContent = 'Tap one square then another (or drag on desktop) to swap them.';
    renderBoards();
    return;
  }

  // Tapping on the other card switches selection to that square
  if (selectedForSwap.cardId !== cardId) {
    selectedForSwap = item ? { cardId, pos } : null;
    appStatus.textContent = item
      ? 'Now tap another square on the same card to swap.'
      : 'Pick a filled square first, then tap where to move it.';
    renderBoards();
    return;
  }

  const fromPos = selectedForSwap.pos;
  selectedForSwap = null;
  swapPositions(cardId, fromPos, pos);
}

// ----------------------------------------------------------------------------
// 4. Modal (edit goal / add note / private photo memory / fill empty square)
// ----------------------------------------------------------------------------
function clearPreviewObjectUrl() {
  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }
}

function toLocalDateInputValue(dateLike) {
  const d = new Date(dateLike);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function openModal(cardName, position, item) {
  editingContext = { cardName, position, item };
  pendingPhotoFile = null;
  pendingPhotoAction = 'keep';
  clearPreviewObjectUrl();
  modalPhotoInput.value = '';
  modalPhotoImg.removeAttribute('src');
  modalPhotoFrame.classList.add('hidden');
  modalPhotoRemoveBtn.classList.add('hidden');
  modalPhotoBtnLabel.textContent = 'Add photo';

  modalCardBadge.textContent = cardName === 'joseph' ? 'Joseph' : 'Eileen';
  modalCardBadge.classList.toggle('eileen', cardName === 'eileen');
  modalHeading.textContent = item ? `Square #${position + 1}` : `Add square #${position + 1}`;
  modalTitleInput.value = item?.title ?? '';
  modalNotesInput.value = item?.notes ?? '';
  modalCompletedInput.checked = Boolean(item?.is_completed);
  if (item?.is_completed) {
    modalCompletedDate.value = toLocalDateInputValue(item.completed_at || new Date());
    modalDateWrap.classList.remove('hidden');
  } else {
    modalCompletedDate.value = '';
    modalDateWrap.classList.add('hidden');
  }
  modalError.textContent = '';

  modalBackdrop.classList.remove('hidden');
  setTimeout(() => modalTitleInput.focus(), 20);

  // If this square has a photo stored in Supabase Storage, fetch a temporary signed URL
  if (item?.photo_path) {
    const requestedPath = item.photo_path;
    const { data, error } = await supabaseClient.storage
      .from(PHOTO_BUCKET)
      .createSignedUrl(requestedPath, 3600);

    if (!error && data?.signedUrl && editingContext?.item?.photo_path === requestedPath && pendingPhotoAction === 'keep') {
      modalPhotoImg.src = data.signedUrl;
      modalPhotoFrame.classList.remove('hidden');
      modalPhotoBtnLabel.textContent = 'Change photo';
      modalPhotoRemoveBtn.classList.remove('hidden');
    }
  }
}

function closeModal() {
  clearPreviewObjectUrl();
  editingContext = null;
  pendingPhotoFile = null;
  pendingPhotoAction = 'keep';
  modalPhotoInput.value = '';
  modalBackdrop.classList.add('hidden');
}

// Resize & compress images client-side before uploading (keeps free tier tiny & fast!)
function resizeImageToBlob(file, maxSize = 1200, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const srcUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(srcUrl);
      let { width, height } = img;
      if (width > maxSize || height > maxSize) {
        if (width >= height) {
          height = Math.round((height * maxSize) / width);
          width = maxSize;
        } else {
          width = Math.round((width * maxSize) / height);
          height = maxSize;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Could not process image.'));
        },
        'image/jpeg',
        quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(srcUrl);
      reject(new Error('Could not read image file.'));
    };

    img.src = srcUrl;
  });
}

// ----------------------------------------------------------------------------
// 5. Lightweight Confetti Celebration (pure canvas, zero dependencies)
// ----------------------------------------------------------------------------
function launchConfetti() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const canvas = document.getElementById('confetti-canvas');
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  ctx.scale(dpr, dpr);

  const colors = ['#2d5d51', '#b35847', '#c9963b', '#e8c474', '#5b9082', '#d98878'];
  const particles = Array.from({ length: 110 }, () => ({
    x: window.innerWidth * (0.2 + Math.random() * 0.6),
    y: window.innerHeight * 0.25,
    vx: (Math.random() - 0.5) * 11,
    vy: -Math.random() * 9 - 4,
    size: 5 + Math.random() * 5,
    color: colors[Math.floor(Math.random() * colors.length)],
    rotation: Math.random() * Math.PI * 2,
    vRot: (Math.random() - 0.5) * 0.22,
    alpha: 1,
  }));

  let frame = 0;
  function tick() {
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    let alive = false;

    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.24;
      p.rotation += p.vRot;
      if (frame > 55) p.alpha = Math.max(0, p.alpha - 0.02);

      if (p.alpha > 0 && p.y < window.innerHeight + 30) {
        alive = true;
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
        ctx.restore();
      }
    }

    frame += 1;
    if (alive && frame < 150) {
      requestAnimationFrame(tick);
    } else {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    }
  }

  requestAnimationFrame(tick);
}

init();
