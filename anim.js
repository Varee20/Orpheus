// Animation speed, shared by the desktop app, the widget and the phone app.
const ANIM_SPEEDS = { off: 0, slow: 1.8, normal: 1, fast: 0.5 };
function getAnimSpeed() {
  try { const v = localStorage.getItem('orpheus-anim'); if (v in ANIM_SPEEDS) return v; } catch (e) {}
  return 'normal';
}
function applyAnim(v = getAnimSpeed()) { document.documentElement.style.setProperty('--anim', ANIM_SPEEDS[v]); }
function setAnimSpeed(v) {
  try { localStorage.setItem('orpheus-anim', v); } catch (e) {}
  applyAnim(v);
}
// replay the "enter" animation on a list whenever the page title above it changes
function animateOnChange(head, target) {
  let last = '';
  new MutationObserver(() => {
    const now = (head.querySelector('h2') || head).textContent;
    if (now === last) return;
    last = now;
    target.classList.remove('enter');
    void target.offsetWidth;
    target.classList.add('enter');
  }).observe(head, { childList: true, subtree: true, characterData: true });
}
applyAnim();
const applyModeAttr = () => { try { document.documentElement.dataset.mode = localStorage.getItem('orpheus-mode') === 'light' ? 'light' : 'dark'; } catch (e) {} };
applyModeAttr();
addEventListener('storage', () => { applyAnim(); applyModeAttr(); }); // the widget follows the main window
