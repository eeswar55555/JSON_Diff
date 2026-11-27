// Ignored-fields editor: one chip per field name, plus an add form.
// Purely presentational: `onChange(nextKeys)` receives the full updated list
// and the caller re-renders by calling this again.

export function renderIgnoreList(container, keys, onChange, { focusInput = false } = {}) {
  container.replaceChildren();

  const chipRow = document.createElement('div');
  chipRow.className = 'jd-chip-row';
  chipRow.setAttribute('role', 'list');
  if (keys.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'jd-chip-empty';
    empty.textContent = 'No fields are ignored. Every field is compared.';
    chipRow.appendChild(empty);
  }
  keys.forEach((key, idx) => {
    const chip = document.createElement('span');
    chip.className = 'jd-chip';
    chip.setAttribute('role', 'listitem');
    chip.append(key);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'jd-chip-remove';
    remove.title = `Stop ignoring "${key}"`;
    remove.setAttribute('aria-label', `Stop ignoring ${key}`);
    remove.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-clear"/></svg>';
    remove.addEventListener('click', () => {
      onChange(keys.slice(0, idx).concat(keys.slice(idx + 1)), { focusInput: true });
    });

    chip.appendChild(remove);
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
    // Allow pasting several names at once: "x, y, width".
    const names = input.value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const next = [...keys];
    for (const name of names) if (!next.includes(name)) next.push(name);
    input.value = '';
    if (next.length !== keys.length) onChange(next, { focusInput: true });
  });
  container.appendChild(form);
  if (focusInput) input.focus();
}
