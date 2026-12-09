// Notes: plain, dated notes on a score or a setlist ("breathe after bar 12", "conductor takes the coda slower").
// Stored on the item itself (noteLog), so they go into backups and syncs with it. They aren't shared in hubs.
// A score's older single "notes" text (from forScore or a spreadsheet import) is shown as an undated note.
import { h, btn, promptDlg, confirmDlg } from './util.js';
import { uid } from './db.js';

export const MAX_NOTE = 4000;
const fmtDate = t => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });

export function addNote(obj, text) {
  const t = String(text || '').trim().slice(0, MAX_NOTE); if (!t) return null;
  const n = { id: uid('n_'), at: Date.now(), text: t };
  obj.noteLog = [...(obj.noteLog || []), n]; return n;
}
export function noteCount(obj) { return (obj.noteLog || []).length + (obj.notes ? 1 : 0); }

// A list of notes (newest first) with Add / Edit / Delete. persist() is called after every change.
export function notesBox(obj, persist, { placeholder = 'Add a note…' } = {}) {
  const box = h('div', { class: 'notes-box' });
  const input = h('textarea', { rows: 2, placeholder, maxlength: MAX_NOTE });
  const draw = () => {
    const items = [...(obj.noteLog || [])].sort((a, b) => b.at - a.at);
    const row = (date, text, onEdit, onDel) => h('div', { class: 'note' },
      h('div', { class: 'row gap' }, h('span', { class: 'tiny muted grow' }, date),
        btn('Edit', onEdit, { class: 'sm ghost' }), btn('Delete', onDel, { class: 'sm ghost' })),
      h('div', { class: 'note-text' }, text));
    box.replaceChildren(
      h('div', { class: 'row gap', style: { alignItems: 'flex-end' } }, input,
        btn('Add', async () => { if (addNote(obj, input.value)) { input.value = ''; await persist(); draw(); } }, { class: 'sm primary' })),
      ...items.map(n => row(fmtDate(n.at), n.text,
        async () => { const t = await promptDlg('Edit note', { value: n.text, multiline: true }); if (t != null && t.trim()) { n.text = t.trim().slice(0, MAX_NOTE); await persist(); draw(); } },
        async () => { if (await confirmDlg('Delete this note?', { danger: true, ok: 'Delete' })) { obj.noteLog = obj.noteLog.filter(x => x.id !== n.id); await persist(); draw(); } })),
      obj.notes ? row('Undated', obj.notes,
        async () => { const t = await promptDlg('Edit note', { value: obj.notes, multiline: true }); if (t != null) { obj.notes = t.trim().slice(0, MAX_NOTE); await persist(); draw(); } },
        async () => { if (await confirmDlg('Delete this note?', { danger: true, ok: 'Delete' })) { obj.notes = ''; await persist(); draw(); } }) : null);
  };
  draw();
  return box;
}
