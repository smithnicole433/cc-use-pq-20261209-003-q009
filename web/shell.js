// 入口只负责模式路由：门厅保持公开只读，个人逻辑按需加载，冷开门厅不传输个人代码。
const kind = document.body.dataset.kind;
if (kind === 'lobby') {
  const gate = document.querySelector('#gate');
  const form = document.querySelector('#gate-form');
  const dayInput = document.querySelector('#gate-day');
  let target = null;
  document.querySelector('#directory').addEventListener('click', event => {
    const control = event.target.closest('[data-enter]');
    if (!control || control.disabled) return;
    target = { room: control.dataset.room, day: control.dataset.day, start: control.dataset.start };
    dayInput.value = target.day;
    gate.hidden = false;
    gate.scrollIntoView({ block: 'nearest' });
    document.querySelector('#gate-person').focus();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!target) return;
    const params = new URLSearchParams(new FormData(form));
    params.set('day', target.day);
    location.assign('/?' + params.toString() +
      '#book/' + encodeURIComponent(target.room) + '/' + encodeURIComponent(target.day) + '/' + encodeURIComponent(target.start));
  });
  document.querySelector('#gate-cancel').addEventListener('click', () => {
    target = null;
    gate.hidden = true;
  });
  performance.mark('campus:lobby:ready');
} else if (kind === 'desk') {
  import('./desk.js').then(module => module.mountDesk());
} else {
  throw new Error('页面模式缺失');
}
