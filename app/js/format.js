// The parts of Standlight's data that other programs depend on: the .standlight backup file and the
// records inside it. docs/DATA_FORMAT.md describes each name listed here; scripts/check_data_format.py
// fails CI if one is missing from the document, and the browser tests check real backups against these lists.
// Change a list only together with the document (and bump BACKUP_VERSION if old readers would misread it).

export const BACKUP_FORMAT = 'standlight-backup';
export const MANIFEST = 'standlight.json';
// Files made before the app was renamed use these names; they are still read, never written.
export const LEGACY = { format: 'freescore-backup', manifest: 'freescore.json', ext: 'freescore' };
export const BACKUP_VERSION = 1;

// Top-level keys of standlight.json
export const BACKUP_KEYS = ['format', 'version', 'created', 'title', 'tombstones', 'scores', 'bookmarks', 'setlists',
  'folders', 'hubs', 'goals', 'journal', 'sessions', 'annotations', 'settings'];

// Kinds of item a setlist can hold
export const SETLIST_ITEM_TYPES = ['score', 'bookmark', 'placeholder', 'folder'];

// Kinds of marking stored in annotations[].items[].t
export const ITEM_TYPES = ['ink', 'hl', 'white', 'line', 'arrow', 'rect', 'fillrect', 'ellipse', 'cresc', 'decresc',
  'bracket', 'slur', 'text', 'stamp'];
