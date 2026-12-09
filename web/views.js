import { rooms, students } from '../campus/roster.js';

const htmlCharacters = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = text => String(text).replace(/[&<>"']/g, character => htmlCharacters[character]);

function option(value, label, selected) {
  return `<option value="${escape(value)}"${value === selected ? ' selected' : ''}>${escape(label)}</option>`;
}

function statusOf(slot) {
  if (slot.expired) return '已开始';
  if (slot.stopped) return '停机';
  return slot.free ? '余 ' + slot.free + ' 台' : '已约满';
}

function slotHtml(slot, room, day) {
  const enabled = room.eligible && slot.free > 0;
  return `<li class="slot">
    <span>${escape(slot.start)}–${escape(slot.end)}</span>
    <span class="slot-status">${statusOf(slot)}</span>
    <button type="button" data-book data-room="${escape(room.id)}" data-day="${escape(day)}" data-start="${escape(slot.start)}"
      aria-label="预约${escape(room.name)} ${escape(slot.start)}"${enabled ? '' : ' disabled'}>预约</button>
  </li>`;
}

function roomHtml(room, day) {
  return `<article class="room" data-place="${escape(room.id)}">
    <header><h2>${escape(room.name)}</h2><p>${escape(room.access)} · ${room.machines} 台
    ${room.eligible ? '' : ' · 当前宿舍不可预约'}</p></header>
    <ol class="slots">${room.slots.map(slot => slotHtml(slot, room, day)).join('')}</ol>
  </article>`;
}

export function composeDirectory(data) {
  return data.rooms.map(room => roomHtml(room, data.day)).join('');
}

// 门厅目录只展示设施、时段、停机和一般余位；按钮仅承载进入办理所需的公开定位信息。
function lobbySlotHtml(slot, room, day) {
  const enabled = slot.free > 0;
  return `<li class="slot">
    <span>${escape(slot.start)}–${escape(slot.end)}</span>
    <span class="slot-status">${statusOf(slot)}</span>
    <button type="button" data-enter data-room="${escape(room.id)}" data-day="${escape(day)}" data-start="${escape(slot.start)}"
      aria-label="进入办理 ${escape(room.name)} ${escape(slot.start)}"${enabled ? '' : ' disabled'}>进入办理</button>
  </li>`;
}

function lobbyRoomHtml(room, day) {
  return `<article class="room" data-place="${escape(room.id)}">
    <header><h2>${escape(room.name)}</h2><p>${escape(room.access)} · ${room.machines} 台</p></header>
    <ol class="slots">${room.slots.map(slot => lobbySlotHtml(slot, room, day)).join('')}</ol>
  </article>`;
}

function composeLobby(data) {
  return data.rooms.map(room => lobbyRoomHtml(room, data.day)).join('');
}

function dayForm(mode, dates, day) {
  return `<form method="get" action="/" id="parameters">
    <input name="delivery" type="hidden" value="${escape(mode)}">
    <label>服务日 <select name="day" id="day">${dates.map(item => option(item, item, day)).join('')}</select></label>
    <button type="submit">查看</button>
  </form>`;
}

function head(mode) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>宿舍洗衣预约台</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="/campus.css">
</head>`;
}

function lobbyDocument({ mode, day, dates, data }) {
  // 门厅只给出本地合成身份编号与所在宿舍区，不展示任何个人姓名、票据或记录。
  const gateOptions = students.map(person =>
    `<option value="${escape(person.id)}">身份 ${escape(person.id)}（${escape(person.home)} 宿舍区）</option>`).join('');
  return `${head(mode)}
<body data-mode="${escape(mode)}" data-kind="lobby">
<header class="top">
  <div class="top-inner">
    <a href="/?delivery=${escape(mode)}" class="brand">宿舍洗衣预约台</a>
    <p class="mode-tag">门厅只读模式</p>
  </div>
</header>
<main class="layout">
  ${dayForm(mode, dates, day)}
  <p id="page-message" class="feedback" role="status"></p>
  <section id="directory" aria-labelledby="availability-title">
    <div class="intro">
      <h1 id="availability-title">宿舍大厅 · 可约时段</h1>
      <p>本屏为公开只读信息：可查看设施、开放时段、停机状态和一般余位。选择具体时段并确认学生身份后，才会进入个人办理，余位与设施资格以办理时的核对结果为准。</p>
    </div>
    <div class="room-grid">${composeLobby(data)}</div>
  </section>
  <section id="gate" class="gate" hidden aria-labelledby="gate-title">
    <div class="intro">
      <h2 id="gate-title">进入个人办理</h2>
      <p>请选择本次办理使用的本地演示身份。公开门厅只展示公开时段信息，个人内容需进入后才会取得。</p>
    </div>
    <form id="gate-form" method="get" action="/">
      <input type="hidden" name="delivery" value="${escape(mode)}">
      <input type="hidden" name="day" id="gate-day" value="${escape(day)}">
      <label class="field">学生身份 <select name="person" id="gate-person" required>${gateOptions}</select></label>
      <div class="actions">
        <button type="submit" class="primary" id="gate-confirm">确认并进入办理</button>
        <button type="button" id="gate-cancel">返回门厅</button>
      </div>
    </form>
  </section>
</main>
<script type="module" src="/assets/${escape(mode)}/campus.js"></script>
</body>
</html>`;
}

function deskDocument({ mode, day, dates, data }) {
  const home = new URLSearchParams({ delivery: mode, person: data.student.id, day });
  const makeLink = id => '/?' + home + '#' + id;
  const staffRooms = rooms.map(room => ({ id: room.id, label: room.name }));
  return `${head(mode)}
<body data-person="${escape(data.student.id)}" data-mode="${escape(mode)}" data-kind="desk">
<header class="top">
  <div class="top-inner">
    <a href="/?${escape(home)}" class="brand">宿舍洗衣预约台</a>
    <nav aria-label="服务">
      <a href="${escape(makeLink('availability'))}" data-section="availability" aria-current="page">查余位</a>
      <a href="${escape(makeLink('tickets'))}" data-section="tickets">预约票</a>
      <a href="${escape(makeLink('staff'))}" data-section="staff">运营</a>
      <a href="/?delivery=${escape(mode)}" class="exit-link" data-exit>退出到门厅</a>
    </nav>
  </div>
</header>
<main class="layout">
  <form method="get" action="/" id="parameters">
    <input name="delivery" type="hidden" value="${escape(mode)}">
    <input name="person" type="hidden" value="${escape(data.student.id)}">
    <label>当前身份 <strong id="person-name">${escape(data.student.name)}</strong></label>
    <label>服务日 <select name="day" id="day">${dates.map(item => option(item, item, day)).join('')}</select></label>
    <button type="submit">查看</button>
  </form>
  <p id="page-message" class="feedback" role="status"></p>
  <section id="directory" aria-labelledby="availability-title">
    <div class="intro">
      <h1 id="availability-title">查找可约时段</h1>
      <p>每日可保留一张待使用的预约票。停机后的改约可在预约票内办理。退出到门厅后，本机不会保留本页的票据内容。</p>
    </div>
    <div class="room-grid">${composeDirectory(data)}</div>
  </section>
  <section id="task-panel" data-state="closed" hidden aria-label="办理区"></section>
</main>
<script type="application/json" id="campus-rooms">${JSON.stringify(staffRooms).replaceAll('<', '\\u003c')}</script>
<script type="module" src="/assets/${escape(mode)}/campus.js"></script>
</body>
</html>`;
}

export function document({ data, dates, mode, kind }) {
  return kind === 'lobby'
    ? lobbyDocument({ mode, day: data.day, dates, data })
    : deskDocument({ mode, day: data.day, dates, data });
}
