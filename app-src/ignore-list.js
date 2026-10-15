// Ignore-list editor UI: a chip per ignored key name, plus an add form.
// Purely presentational -- `onChange(nextKeys)` is called with the full
// updated list, and the caller re-renders by calling this again.

export function renderIgnoreList(container, keys, onChange) {
  container.innerHTML = '';

  const chipRow = document.createElement('div');
  chipRow.className = 'jd-chip-row';
  keys.forEach((key, idx) => {
    const chip = document.createElement('span');
    chip.className = 'jd-chip';
    chip.textContent = key;

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'jd-chip-remove';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Remove ${key}`);
    remove.addEventListener('click', () => {
      onChange(keys.slice(0, idx).concat(keys.slice(idx + 1)));
    });

    chip.appendChild(remove);
    chipRow.appendChild(chip);
  });
  container.appendChild(chipRow);

  const form = document.createElement('form');
  form.className = 'jd-chip-form';

  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'Add field name to ignore…';

  const addBtn = document.createElement('button');
  addBtn.type = 'submit';
  addBtn.textContent = 'Add';

  form.appendChild(input);
  form.appendChild(addBtn);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = input.value.trim();
    if (val && !keys.includes(val)) onChange([...keys, val]);
    input.value = '';
  });
  container.appendChild(form);
}
