/********************************************************************
 * BUILDING BLOCKS of the panels and dialogs. Their looks are in css/editor.css.
 ********************************************************************/

/** Shows a button as on or off, to the eye and to screen readers. */
function setOn(el, on) {
  el.classList.toggle('active', !!on);
  el.setAttribute(el.getAttribute('role') === 'switch' ? 'aria-checked' : 'aria-pressed', String(!!on));
  return el;
}

/** The same for a button written as HTML: gives its class and state. */
function onAttrs(className, on) {
  return `class="${className}${on ? ' active' : ''}" aria-pressed="${!!on}"`;
}

function makeButton(className, html, onClick) {
  const b = document.createElement('button');
  b.className = className;
  b.innerHTML = html;
  b.addEventListener('click', onClick);
  return b;
}

/** A row over the whole width that switches something on or off. */
function makeSwitch(iconName, label, on, onClick) {
  const b = makeButton('switch-row', `${icon(iconName)}<span>${label}</span><span class="switch"></span>`, onClick);
  b.setAttribute('role', 'switch');
  return setOn(b, on);
}

/** A field with its label. Returns the input. */
function addField(parent, id, label, value) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  wrap.innerHTML = `<label for="${id}">${label}</label><input id="${id}" type="text" class="input" />`;
  const input = wrap.querySelector('input');
  input.value = value;
  parent.appendChild(wrap);
  return input;
}

/** Builds a panel again and leaves the keyboard focus on the button at the same place in it. */
function keepFocus(root, draw) {
  const buttons = () => [...root.querySelectorAll('button')];
  const at = buttons().indexOf(document.activeElement);
  draw();
  const same = at >= 0 && buttons()[at];
  if (same) same.focus({ preventScroll: true });
}

/** A name over a group of controls in a dialog. */
function addGroup(parent, label) {
  const g = document.createElement('div');
  g.className = 'group';
  g.setAttribute('role', 'group');
  g.setAttribute('aria-label', label);
  g.innerHTML = `<div class="group-label">${label}</div>`;
  parent.appendChild(g);
  return g;
}
