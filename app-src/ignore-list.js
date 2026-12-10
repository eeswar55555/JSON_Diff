// Ignored-fields editor: one chip per field with an active/inactive toggle
// and remove button, plus an add form.
// Purely presentational: `onChange(nextFields, opts)` receives the full
// updated list of `{ name, active }` entries and the caller re-renders.

import { addIgnoreFields, toggleIgnoreField, removeIgnoreField } from './settings-store.js';

export function renderIgnoreList(container, fields, onChange, { focusInput = false, focusToggleName = null } = {}) {
  container.replaceChildren();

  const chipRow = document.createElement('div');
  chipRow.className = 'jd-chip-row';
  chipRow.setAttribute('role', 'list');
  if (fields.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'jd-chip-empty';
    empty.textContent = 'No fields are ignored. Every field is compared.';
    chipRow.appendChild(empty);
  }

  let toggleToFocus = null;

  fields.forEach((field) => {
    const { name, active } = field;
    const chip = document.createElement('span');
    chip.className = active ? 'jd-chip' : 'jd-chip is-inactive';
    chip.setAttribute('role', 'listitem');
    chip.dataset.field = name;

    const label = document.createElement('label');
    label.className = 'jd-chip-toggle';
    label.title = active ? `Disable ignoring "${name}"` : `Enable ignoring "${name}"`;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = active;
    checkbox.setAttribute('aria-label', `Ignore "${name}"`);
    checkbox.addEventListener('change', () => {
      onChange(toggleIgnoreField(fields, name), { focusToggleName: name });
    });
    if (focusToggleName === name) toggleToFocus = checkbox;

    const track = document.createElement('span');
    track.className = 'jd-chip-switch';
    track.setAttribute('aria-hidden', 'true');

    const text = document.createElement('span');
    text.className = 'jd-chip-name';
    text.textContent = name;

    label.append(checkbox, track, text);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'jd-chip-remove';
    remove.title = `Remove "${name}" from list`;
    remove.setAttribute('aria-label', `Remove ${name}`);
    remove.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-clear"/></svg>';
    remove.addEventListener('click', () => {
      onChange(removeIgnoreField(fields, name), { focusInput: true });
    });

    chip.append(label, remove);
    chipRow.appendChild(chip);
  });
  container.appendChild(chipRow);

  const form = document.createElement('form');
  form.className = 'jd-chip-form';

  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'Field name, e.g. width';
  input.setAttribute('aria-label', 'Field name to ignore');
  input.autocomplete = 'off';
  input.spellcheck = false;

  const addBtn = document.createElement('button');
  addBtn.type = 'submit';
  addBtn.className = 'btn';
  addBtn.textContent = 'Add';

  form.append(input, addBtn);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const next = addIgnoreFields(fields, input.value);
    input.value = '';
    if (next.length !== fields.length) onChange(next, { focusInput: true });
  });
  container.appendChild(form);

  if (toggleToFocus) toggleToFocus.focus();
  else if (focusInput) input.focus();
}
